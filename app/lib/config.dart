import 'package:flutter/foundation.dart';

/// Where the app finds the MyDoc gateway.
///
/// - Release and profile builds use the deployed gateway (Supabase Edge Function `api`).
/// - Debug builds use the local gateway (`npm run dev` in /gateway).
/// - `--dart-define=GATEWAY_URL=...` overrides both, for example to point a debug build at the cloud.
class AppConfig {
  static const cloudGatewayUrl = 'https://gxaucmtgdtmsrueyeqyx.supabase.co/functions/v1/api';

  static const _fromEnv = String.fromEnvironment('GATEWAY_URL');

  static String get gatewayUrl {
    if (_fromEnv.isNotEmpty) return _fromEnv.replaceAll(RegExp(r'/+$'), '');
    if (!kDebugMode) return cloudGatewayUrl;
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
      return 'http://10.0.2.2:8787'; // the host machine, seen from the Android emulator
    }
    return 'http://localhost:8787';
  }
}
