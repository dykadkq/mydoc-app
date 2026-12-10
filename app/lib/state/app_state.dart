import 'dart:convert';

import 'package:flutter/widgets.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../api/api.dart';
import '../api/models.dart';
import 'package:mydoc_app/l10n/l10n.dart';

/// Who is signed in. The session token is kept in Keychain (iOS) / Keystore (Android).
class AppState extends ChangeNotifier {
  AppState(this.api) {
    api.onSessionExpired = () => _clear(notice: tr('Сессия истекла. Войдите снова.'));
  }

  final Api api;
  static const _storage = FlutterSecureStorage();
  static const _key = 'mydoc_session';
  static const _themeKey = 'mydoc_theme';
  static const _remindersKey = 'mydoc_reminders';
  static const _langKey = 'mydoc_lang';
  static const _seenKey = 'mydoc_seen_notices';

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

  /// The interface language: 'ru' or 'kk'. Chosen on the welcome screen or in the profile.
  String lang = 'ru';

  Future<void> setLang(String value) async {
    lang = value == 'kk' ? 'kk' : 'ru';
    notifyListeners();
    await _storage.write(key: _langKey, value: lang);
  }

  /// Appointment reminders on this phone (the evening before and 2 hours before). Off until the user turns them on.
  bool remindersOn = false;

  Future<void> setRemindersOn(bool on) async {
    remindersOn = on;
    notifyListeners();
    await _storage.write(key: _remindersKey, value: on ? '1' : '0');
  }

  /// Notices the user has already seen in the notification centre (by id), so the bell counts only new ones.
  Set<String> seenNotices = {};

  Future<void> markNoticesSeen(Iterable<String> ids) async {
    final before = seenNotices.length;
    seenNotices = {...seenNotices, ...ids};
    if (seenNotices.length == before) return;
    // Old ids fall off: a few hundred are plenty for weeks of notices.
    if (seenNotices.length > 300) seenNotices = seenNotices.skip(seenNotices.length - 300).toSet();
    notifyListeners();
    await _storage.write(key: _seenKey, value: jsonEncode(seenNotices.toList()));
  }

  Future<void> init() async {
    try {
      themeMode = await _storage.read(key: _themeKey) ?? 'system';
      remindersOn = await _storage.read(key: _remindersKey) == '1';
      lang = await _storage.read(key: _langKey) == 'kk' ? 'kk' : 'ru';
      final seen = await _storage.read(key: _seenKey);
      if (seen != null) seenNotices = (jsonDecode(seen) as List).map((e) => '$e').toSet();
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
