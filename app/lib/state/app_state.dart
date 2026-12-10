import 'dart:convert';

import 'package:flutter/widgets.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../api/api.dart';
import '../api/models.dart';

/// Who is signed in. The session token is kept in Keychain (iOS) / Keystore (Android).
class AppState extends ChangeNotifier {
  AppState(this.api) {
    api.onSessionExpired = () => _clear(notice: 'Сессия истекла. Войдите снова.');
  }

  final Api api;
  static const _storage = FlutterSecureStorage();
  static const _key = 'mydoc_session';
  static const _themeKey = 'mydoc_theme';

  Session? session;
  Meta? meta;
  bool ready = false;

  /// One-off message for the login screen (for example, "session expired").
  String? notice;

  /// 'system' follows the phone's setting; 'light' and 'dark' are the user's choice in the profile.
  String themeMode = 'system';

  Future<void> setThemeMode(String mode) async {
    themeMode = mode;
    notifyListeners();
    await _storage.write(key: _themeKey, value: mode);
  }

  Future<void> init() async {
    try {
      themeMode = await _storage.read(key: _themeKey) ?? 'system';
      notifyListeners();
    } catch (_) {
      themeMode = 'system';
    }
    await loadMeta();
    try {
      final raw = await _storage.read(key: _key);
      if (raw != null) {
        final s = Session.fromJson(Json.from(jsonDecode(raw) as Map));
        if (s.expiresAt.isAfter(DateTime.now().add(const Duration(minutes: 5)))) {
          api.token = s.token;
          session = s;
        } else {
          await _storage.delete(key: _key);
        }
      }
    } catch (_) {
      await _storage.delete(key: _key);
    }
    ready = true;
    notifyListeners();
  }

  Future<void> loadMeta() async {
    try {
      // Short timeout: the splash screen must not hang if the gateway is slow to wake up.
      meta = Meta.fromJson(Json.from(await api.get('/meta').timeout(const Duration(seconds: 8)) as Map));
      notifyListeners();
    } catch (_) {
      // The login screen shows the network error on the first real request.
    }
  }

  Future<void> _apply(dynamic json) async {
    final s = Session.fromJson(Json.from(json as Map));
    api.token = s.token;
    session = s;
    notice = null;
    await _storage.write(key: _key, value: jsonEncode(s.toJson()));
    notifyListeners();
  }

  /// One sign-in for every role: a phone (or a staff e-mail) and a password. The answer says who it is.
  Future<void> login(String login, String password) async => _apply(await api.post('/auth/login', {'login': login, 'password': password}));

  /// A one-time code in WhatsApp. Returns the code in demo mode, otherwise null (it went to WhatsApp).
  Future<String?> requestCode(String login) async {
    final r = Json.from(await api.post('/auth/code', {'login': login}) as Map);
    return r['demoCode'] as String?;
  }

  Future<void> verifyCode(String login, String code) async =>
      _apply(await api.post('/auth/code/verify', {'login': login, 'code': code}));

  Future<void> switchToPatient() async => _apply(await api.post('/auth/switch-to-patient'));

  /// After booking in a new clinic the gateway returns a session that includes it.
  Future<void> replaceSession(dynamic json) async => _apply(json);

  Future<void> logout() => _clear();

  Future<void> _clear({String? notice}) async {
    api.token = null;
    session = null;
    this.notice = notice;
    await _storage.delete(key: _key);
    notifyListeners();
  }
}

class AppScope extends InheritedNotifier<AppState> {
  const AppScope({super.key, required AppState state, required super.child}) : super(notifier: state);

  static AppState of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<AppScope>()!.notifier!;

  static AppState read(BuildContext context) => context.getInheritedWidgetOfExactType<AppScope>()!.notifier!;
}
