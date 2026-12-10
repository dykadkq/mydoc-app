import 'dart:async';

import 'package:flutter/foundation.dart' show LicenseEntryWithLineBreaks, LicenseRegistry;
import 'package:flutter/services.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'api/api.dart';
import 'config.dart';
import 'l10n/l10n.dart';
import 'state/app_state.dart';
import 'ui/doctor/doctor_shell.dart';
import 'ui/manager/manager_shell.dart';
import 'ui/patient/patient_shell.dart';
import 'ui/theme.dart';
import 'ui/welcome_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await initializeDateFormatting('ru');
  await initializeDateFormatting('kk');
  // The bundled fonts' licences, in the system licence page.
  LicenseRegistry.addLicense(() async* {
    for (final name in ['Manrope', 'Montserrat']) {
      yield LicenseEntryWithLineBreaks([name], await rootBundle.loadString('assets/fonts/OFL-$name.txt'));
    }
  });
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

class _MyDocAppState extends State<MyDocApp> with WidgetsBindingObserver {
  final _navigator = GlobalKey<NavigatorState>();
  String? _lastIdentity;
  bool? _dark;

  @override
  void initState() {
    super.initState();
    widget.state.addListener(_onSession);
    widget.state.addListener(_applyTheme);
    WidgetsBinding.instance.addObserver(this);
    _applyTheme();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.state.removeListener(_applyTheme);
    widget.state.removeListener(_onSession);
    super.dispose();
  }

  @override
  void didChangePlatformBrightness() => _applyTheme();

  /// Light or dark, from the profile choice or the phone's setting. Most widgets read Brand colors
  /// directly, so a change redraws every element; screens and their state stay where they were.
  void _applyTheme() {
    final mode = widget.state.themeMode;
    final systemDark = WidgetsBinding.instance.platformDispatcher.platformBrightness == Brightness.dark;
    final dark = mode == 'dark' || (mode == 'system' && systemDark);
    // The language works the same way: texts are looked up while building, so every element redraws.
    final lang = widget.state.lang;
    if (dark == _dark && lang == L.lang) return;
    _dark = dark;
    Brand.useDark(dark);
    L.use(lang);
    Intl.defaultLocale = lang;
    if (!mounted) return;
    void redraw(Element e) {
      e.markNeedsBuild();
      e.visitChildren(redraw);
    }

    (context as Element).visitChildren(redraw);
    setState(() {});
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
        // Material's own words (Back, text field counters, date pickers) follow the chosen language.
        locale: Locale(L.lang),
        supportedLocales: const [Locale('ru'), Locale('kk')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        // Light status-bar icons on the dark theme, dark ones on the light theme. The system text size is
        // honoured up to 130%: beyond that, cards on small phones would break into unreadable columns.
        builder: (context, child) {
          final mq = MediaQuery.of(context);
          return MediaQuery(
            data: mq.copyWith(textScaler: mq.textScaler.clamp(minScaleFactor: 0.9, maxScaleFactor: 1.3)),
            child: AnnotatedRegion<SystemUiOverlayStyle>(
              value: Brand.isDark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
              child: child ?? const SizedBox.shrink(),
            ),
          );
        },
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
        backgroundColor: Brand.primary,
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
