import 'package:material_ui/material_ui.dart';
import 'package:mydoc_app/l10n/l10n.dart';

/// Design tokens: lavender-grey and white surfaces, a soft violet primary,
/// coral and emerald accents, dark violet-graphite text, Manrope.
/// Colors of the app. Surfaces, text and tints follow the light or dark theme; the brand violet,
/// coral and emerald stay the same in both.
class Brand {
  static bool _dark = false;
  static bool get isDark => _dark;

  /// Set by the app root right before every screen rebuilds (system setting or the user's choice).
  static void useDark(bool dark) => _dark = dark;

  static Color _pick(int light, int dark) => Color(_dark ? dark : light);

  // Surfaces
  static Color get bg => _pick(0xFFF4F4F9, 0xFF110F1A);
  static Color get surface => _pick(0xFFFFFFFF, 0xFF1A1826);
  static Color get surfaceAlt => _pick(0xFFEEEEF5, 0xFF242233);
  static Color get line => _pick(0xFFE4E3EE, 0xFF2F2C42);

  // Text
  static Color get graphite => _pick(0xFF1E1C2D, 0xFFECEAF6);
  static Color get slate => _pick(0xFF5F5C75, 0xFFA5A2BD);
  static Color get mist => _pick(0xFF9895AD, 0xFF76738E);

  /// Dark in both themes: text on white pills and badges.
  static const ink = Color(0xFF1E1C2D);

  /// Dark fill in both themes: snack bars.
  static Color get night => _pick(0xFF1E1C2D, 0xFF2C2A40);

  /// The bottom navigation bar: white in the light theme, a lifted dark surface in the dark one.
  static Color get bar => _pick(0xFFFFFFFF, 0xFF242233);

  /// Soft violet-tinted shadow under floating bars.
  static Color get shadow => _pick(0x1F2B2660, 0x66000000);

  // Primary
  static const primary = Color(0xFF6B5FD3);
  static Color get primaryInk => _pick(0xFF5144C0, 0xFFAEA6FF);
  static Color get primaryTint => _pick(0xFFEEECFC, 0xFF29244A);

  /// Deep violet in both themes: text on white buttons.
  static const primaryDeep = Color(0xFF4E42B8);

  // Accents
  static const coral = Color(0xFFFF8A73);
  static Color get coralInk => _pick(0xFFC24E39, 0xFFFF9C88);
  static Color get coralTint => _pick(0xFFFFECE7, 0xFF3B2420);
  static const emerald = Color(0xFF13A06B);
  static Color get emeraldInk => _pick(0xFF0D7A51, 0xFF52D19C);
  static Color get emeraldTint => _pick(0xFFE3F5EC, 0xFF11301F);
  static Color get amberInk => _pick(0xFF94650A, 0xFFF0C35C);
  static Color get amberTint => _pick(0xFFFFF3D9, 0xFF35290F);
  static const red = Color(0xFFD64545);
}

/// Manrope for Russian; Montserrat for Kazakh, whose letters Ә, Ғ, Қ, Ң, Ұ Manrope lacks. In Russian, Kazakh
/// names still render: Montserrat is the fallback.
String get _font => L.isKk ? 'Montserrat' : 'Manrope';
const _fallback = ['Montserrat'];

TextStyle _t(double size, FontWeight w, {Color? color, double? height, double? spacing}) =>
    TextStyle(fontFamily: _font, fontFamilyFallback: _fallback, fontSize: size, fontWeight: w, color: color ?? Brand.graphite, height: height, letterSpacing: spacing);

/// Shared text styles.
class T {
  static TextStyle get display => _t(32, FontWeight.w800, height: 1.12, spacing: -0.6);
  static TextStyle get title => _t(24, FontWeight.w800, height: 1.2, spacing: -0.3);
  static TextStyle get heading => _t(18, FontWeight.w800, spacing: -0.2);
  static TextStyle get body => _t(15, FontWeight.w500, height: 1.4);
  static TextStyle get bodyStrong => _t(15.5, FontWeight.w700);
  static TextStyle get caption => _t(13, FontWeight.w500, color: Brand.slate);
  static TextStyle get small => _t(12, FontWeight.w600, color: Brand.slate);
}

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: Brand.primary,
    brightness: Brand.isDark ? Brightness.dark : Brightness.light,
    primary: Brand.primary,
    onPrimary: Colors.white,
    secondary: Brand.coral,
    surface: Brand.surface,
    onSurface: Brand.graphite,
    error: Brand.red,
  );
  // One look on both platforms: iPhone-style page transitions, back arrows and scrolling on Android too.
  final base = ThemeData(useMaterial3: true, colorScheme: scheme, fontFamily: _font, fontFamilyFallback: _fallback, platform: TargetPlatform.iOS);
  final pill = const StadiumBorder();
  return base.copyWith(
    scaffoldBackgroundColor: Brand.bg,
    textTheme: base.textTheme.apply(bodyColor: Brand.graphite, displayColor: Brand.graphite, fontFamily: _font),
    appBarTheme: AppBarTheme(
      backgroundColor: Brand.bg,
      foregroundColor: Brand.graphite,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: _t(20, FontWeight.w800),
    ),
    cardTheme: CardThemeData(
      color: Brand.surface,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Brand.surfaceAlt,
      contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 17),
      labelStyle: _t(15, FontWeight.w500, color: Brand.slate),
      floatingLabelStyle: _t(14, FontWeight.w700, color: Brand.primaryInk),
      hintStyle: _t(15, FontWeight.w500, color: Brand.mist),
      prefixStyle: _t(16, FontWeight.w700),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: BorderSide.none),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: BorderSide.none),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: const BorderSide(color: Brand.primary, width: 1.6)),
      errorBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: const BorderSide(color: Brand.red)),
      focusedErrorBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: const BorderSide(color: Brand.red, width: 1.6)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: Brand.primary,
        foregroundColor: Colors.white,
        disabledBackgroundColor: Brand.primary.withValues(alpha: 0.45),
        disabledForegroundColor: Colors.white,
        minimumSize: const Size.fromHeight(56),
        shape: pill,
        textStyle: _t(16.5, FontWeight.w700),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: Brand.graphite,
        minimumSize: const Size.fromHeight(52),
        shape: pill,
        side: BorderSide(color: Brand.line, width: 1.2),
        textStyle: _t(15.5, FontWeight.w700),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(foregroundColor: Brand.primaryInk, textStyle: _t(15, FontWeight.w700)),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: Brand.surface,
      selectedColor: Brand.primary,
      disabledColor: Brand.surfaceAlt,
      labelStyle: _t(14, FontWeight.w700),
      secondaryLabelStyle: _t(14, FontWeight.w700, color: Colors.white),
      side: BorderSide.none,
      shape: pill,
      showCheckmark: false,
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
    ),
    segmentedButtonTheme: SegmentedButtonThemeData(
      style: SegmentedButton.styleFrom(
        backgroundColor: Brand.surfaceAlt,
        foregroundColor: Brand.slate,
        selectedBackgroundColor: Brand.surface,
        selectedForegroundColor: Brand.graphite,
        side: BorderSide(color: Brand.surfaceAlt, width: 3),
        shape: pill,
        textStyle: _t(14.5, FontWeight.w700),
      ),
    ),
    floatingActionButtonTheme: const FloatingActionButtonThemeData(
      backgroundColor: Brand.primary,
      foregroundColor: Colors.white,
      shape: StadiumBorder(),
      elevation: 2,
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: Brand.night,
      contentTextStyle: _t(14.5, FontWeight.w600, color: Colors.white),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
    ),
    dividerTheme: DividerThemeData(color: Brand.line, space: 1, thickness: 1),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: Brand.surface,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(28))),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: Brand.surface,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(26)),
      titleTextStyle: _t(20, FontWeight.w800),
      contentTextStyle: _t(15, FontWeight.w500, color: Brand.slate, height: 1.45),
    ),
    listTileTheme: ListTileThemeData(
      iconColor: Brand.primaryInk,
      titleTextStyle: _t(15.5, FontWeight.w700),
      subtitleTextStyle: _t(13, FontWeight.w500, color: Brand.slate),
    ),
    switchTheme: SwitchThemeData(
      trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Brand.primary : Brand.line),
      thumbColor: const WidgetStatePropertyAll(Colors.white),
      trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
    ),
    progressIndicatorTheme: const ProgressIndicatorThemeData(color: Brand.primary),
  );
}

/// The MyDoc mark: an "M" with a small cross above its notch.
class BrandMark extends StatelessWidget {
  const BrandMark({super.key, this.size = 48, this.onTile = true});

  final double size;

  /// White letter on a violet tile (app icon look) or violet letter on a light background.
  final bool onTile;

  @override
  Widget build(BuildContext context) {
    final mark = CustomPaint(size: Size.square(size), painter: _MarkPainter(letter: onTile ? Colors.white : Brand.primary));
    if (!onTile) return mark;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: Brand.primary, borderRadius: BorderRadius.circular(size * 0.3)),
      child: mark,
    );
  }
}

class _MarkPainter extends CustomPainter {
  _MarkPainter({required this.letter});

  final Color letter;

  @override
  void paint(Canvas canvas, Size s) {
    final w = s.width;
    final stroke = Paint()
      ..color = letter
      ..style = PaintingStyle.stroke
      ..strokeWidth = w * 0.115
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    final m = Path()
      ..moveTo(w * 0.27, w * 0.76)
      ..lineTo(w * 0.27, w * 0.36)
      ..lineTo(w * 0.5, w * 0.6)
      ..lineTo(w * 0.73, w * 0.36)
      ..lineTo(w * 0.73, w * 0.76);
    canvas.drawPath(m, stroke);
    final cross = Paint()..color = Brand.coral;
    final c = Offset(w * 0.5, w * 0.27);
    final arm = w * 0.085, thick = w * 0.045;
    final r = Radius.circular(thick * 0.6);
    canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromCenter(center: c, width: arm * 2, height: thick * 2), r), cross);
    canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromCenter(center: c, width: thick * 2, height: arm * 2), r), cross);
  }

  @override
  bool shouldRepaint(_MarkPainter old) => old.letter != letter;
}
