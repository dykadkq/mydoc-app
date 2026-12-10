import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:http/http.dart' as http;
import 'package:mydoc_app/l10n/l10n.dart';

/// Error the user can read: the gateway already sends messages in Russian.
class ApiException implements Exception {
  ApiException(this.status, this.code, this.message);

  final int status;
  final String code;
  final String message;

  bool get isNetwork => status == 0;

  @override
  String toString() => message;
}

/// Thin JSON client for the MyDoc gateway.
class Api {
  Api(this.baseUrl, {http.Client? client}) : _client = client ?? http.Client();

  final String baseUrl;
  final http.Client _client;

  /// Session token; set by [AppState] after login.
  String? token;

  /// Called when the gateway says the session is no longer valid.
  void Function()? onSessionExpired;

  Future<dynamic> get(String path, {Map<String, String?>? query}) => _send('GET', path, query: query);

  Future<dynamic> post(String path, [Object? body, Map<String, String>? headers]) =>
      _send('POST', path, body: body ?? const <String, Object>{}, headers: headers);

  Future<dynamic> patch(String path, Object body) => _send('PATCH', path, body: body);

  Future<dynamic> delete(String path) => _send('DELETE', path);

  Future<dynamic> _send(
    String method,
    String path, {
    Map<String, String?>? query,
    Object? body,
    Map<String, String>? headers,
  }) async {
    final q = <String, String>{
      for (final e in (query ?? const <String, String?>{}).entries)
        if (e.value != null && e.value!.isNotEmpty) e.key: e.value!,
    };
    final uri = Uri.parse('$baseUrl$path').replace(queryParameters: q.isEmpty ? null : q);
    http.Request build() {
      final req = http.Request(method, uri);
      req.headers['Accept'] = 'application/json';
      if (token != null) req.headers['Authorization'] = 'Bearer $token';
      if (headers != null) req.headers.addAll(headers);
      if (body != null) {
        req.headers['Content-Type'] = 'application/json; charset=utf-8';
        req.body = jsonEncode(body);
      }
      return req;
    }

    // MyDoc allows one request per 2 seconds, so a cold screen may take a while.
    Future<http.Response> attempt() async => http.Response.fromStream(await _client.send(build()).timeout(const Duration(seconds: 60)));

    http.Response res;
    try {
      try {
        res = await attempt();
      } on TimeoutException {
        rethrow;
      } catch (_) {
        // A kept-alive connection the server closed a moment ago fails before the request leaves the phone;
        // mobile networks drop a request now and then too. Reads are safe to send once more.
        if (method != 'GET') rethrow;
        await Future<void>.delayed(const Duration(milliseconds: 300));
        res = await attempt();
      }
    } on TimeoutException {
      throw ApiException(0, 'timeout', tr('Сервер долго не отвечает. Проверьте интернет и попробуйте ещё раз.'));
    } catch (_) {
      throw ApiException(0, 'network', tr('Нет связи с сервером. Проверьте интернет.'));
    }

    final text = utf8.decode(res.bodyBytes);
    dynamic data;
    try {
      data = text.isEmpty ? null : jsonDecode(text);
    } catch (_) {
      data = null;
    }
    if (res.statusCode >= 400) {
      final err = data is Map ? data['error'] : null;
      final e = ApiException(
        res.statusCode,
        err is Map ? '${err['code']}' : 'http_${res.statusCode}',
        err is Map ? '${err['message']}' : tr('Ошибка сервера ({0}).', [res.statusCode]),
      );
      if (res.statusCode == 401 && token != null && (e.code == 'session_expired' || e.code == 'unauthorized')) {
        onSessionExpired?.call();
      }
      throw e;
    }
    return data;
  }

  /// One key per booking attempt: a retried request does not create a second visit.
  static String newIdempotencyKey() {
    final r = Random.secure();
    return List.generate(16, (_) => r.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
  }
}
