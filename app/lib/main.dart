import 'dart:async';

import 'package:intl/date_symbol_data_local.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'api/api.dart';
import 'config.dart';
import 'state/app_state.dart';
import 'ui/doctor/doctor_shell.dart';
import 'ui/manager/manager_shell.dart';
import 'ui/patient/patient_shell.dart';
import 'ui/theme.dart';
import 'ui/welcome_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await initializeDateFormatting('ru');
  Intl.defaultLocale = 'ru';
  final state = AppState(Api(AppConfig.gatewayUrl));
  unawaited(state.init());
  runApp(MyDocApp(state: state));
}

class MyDocApp extends StatefulWidget {
  const MyDocApp({super.key, required this.state});

  final AppState state;

  @override
  State<MyDocApp> createState() => _MyDocAppState();
}

class _MyDocAppState extends State<MyDocApp> {
  final _navigator = GlobalKey<NavigatorState>();
  String? _lastIdentity;

  @override
  void initState() {
    super.initState();
    widget.state.addListener(_onSession);
  }

  @override
  void dispose() {
    widget.state.removeListener(_onSession);
    super.dispose();
  }

  /// Login, logout or role switch: close every screen opened in the previous session.
  /// A refreshed session of the same person (a card created in one more clinic) keeps the screens open.
  void _onSession() {
    final identity = widget.state.session?.identity;
    if (identity != _lastIdentity) {
      _lastIdentity = identity;
      _navigator.currentState?.popUntil((r) => r.isFirst);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AppScope(
      state: widget.state,
      child: MaterialApp(
        title: 'MyDoc',
        navigatorKey: _navigator,
        debugShowCheckedModeBanner: false,
        theme: buildTheme(),
        home: const _Root(),
      ),
    );
  }
}

class _Root extends StatelessWidget {
  const _Root();

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    if (!app.ready) {
      return const Scaffold(
        backgroundColor: Brand.turquoise,
        body: Center(child: BrandMark(size: 96)),
      );
    }
    final s = app.session;
    if (s == null) return const WelcomeScreen();
    return KeyedSubtree(
      key: ValueKey(s.identity),
      child: switch (s.role) {
        'doctor' => const DoctorShell(),
        'manager' => const ManagerShell(),
        _ => const PatientShell(),
      },
    );
  }
}
