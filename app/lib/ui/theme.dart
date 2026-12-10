import 'package:material_ui/material_ui.dart';

/// Design tokens: light grey and white surfaces, turquoise primary,
/// soft coral and emerald accents, dark graphite text, Manrope.
class Brand {
  // Surfaces
  static const bg = Color(0xFFF4F6F8);
  static const surface = Colors.white;
  static const surfaceAlt = Color(0xFFEDF1F4);
  static const line = Color(0xFFE4E9ED);

  // Text
  static const graphite = Color(0xFF1F2A33);
  static const slate = Color(0xFF5E6B75);
  static const mist = Color(0xFF97A3AC);

  // Primary
  static const turquoise = Color(0xFF0E9F9A);
  static const turquoiseInk = Color(0xFF0A7E7A);
  static const turquoiseTint = Color(0xFFE2F4F2);

  // Accents
  static const coral = Color(0xFFFF8A73);
  static const coralInk = Color(0xFFC24E39);
  static const coralTint = Color(0xFFFFECE7);
  static const emerald = Color(0xFF13A06B);
  static const emeraldInk = Color(0xFF0D7A51);
  static const emeraldTint = Color(0xFFE3F5EC);
  static const amberInk = Color(0xFF94650A);
  static const amberTint = Color(0xFFFFF3D9);
  static const red = Color(0xFFD64545);

  // Older names still used in a few places.
  static const navy = graphite;
  static const navySoft = turquoiseInk;
  static const rose = coral;
  static const roseSoft = turquoiseTint;
  static const muted = slate;
  static const green = emerald;
  static const amber = amberInk;
}

const _font = 'Manrope';

TextStyle _t(double size, FontWeight w, {Color color = Brand.graphite, double? height, double? spacing}) =>
    TextStyle(fontFamily: _font, fontSize: size, fontWeight: w, color: color, height: height, letterSpacing: spacing);

/// Shared text styles.
class T {
  static final display = _t(32, FontWeight.w800, height: 1.12, spacing: -0.6);
  static final title = _t(24, FontWeight.w800, height: 1.2, spacing: -0.3);
  static final heading = _t(18, FontWeight.w800, spacing: -0.2);
  static final body = _t(15, FontWeight.w500, height: 1.4);
  static final bodyStrong = _t(15.5, FontWeight.w700);
  static final caption = _t(13, FontWeight.w500, color: Brand.slate);
  static final small = _t(12, FontWeight.w600, color: Brand.slate);
}

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: Brand.turquoise,
    primary: Brand.turquoise,
    onPrimary: Colors.white,
    secondary: Brand.coral,
    surface: Colors.white,
    onSurface: Brand.graphite,
    error: Brand.red,
  );
  final base = ThemeData(useMaterial3: true, colorScheme: scheme, fontFamily: _font);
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
      color: Colors.white,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Brand.surfaceAlt,
      contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 17),
      labelStyle: _t(15, FontWeight.w500, color: Brand.slate),
      floatingLabelStyle: _t(14, FontWeight.w700, color: Brand.turquoiseInk),
      hintStyle: _t(15, FontWeight.w500, color: Brand.mist),
      prefixStyle: _t(16, FontWeight.w700),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: BorderSide.none),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: BorderSide.none),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: const BorderSide(color: Brand.turquoise, width: 1.6)),
      errorBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: const BorderSide(color: Brand.red)),
      focusedErrorBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: const BorderSide(color: Brand.red, width: 1.6)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: Brand.turquoise,
        foregroundColor: Colors.white,
        disabledBackgroundColor: Brand.turquoise.withValues(alpha: 0.45),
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
        side: const BorderSide(color: Brand.line, width: 1.2),
        textStyle: _t(15.5, FontWeight.w700),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(foregroundColor: Brand.turquoiseInk, textStyle: _t(15, FontWeight.w700)),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: Colors.white,
      selectedColor: Brand.turquoise,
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
        selectedBackgroundColor: Colors.white,
        selectedForegroundColor: Brand.graphite,
        side: const BorderSide(color: Brand.surfaceAlt, width: 3),
        shape: pill,
        textStyle: _t(14.5, FontWeight.w700),
      ),
    ),
    floatingActionButtonTheme: const FloatingActionButtonThemeData(
      backgroundColor: Brand.turquoise,
      foregroundColor: Colors.white,
      shape: StadiumBorder(),
      elevation: 2,
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: Brand.graphite,
      contentTextStyle: _t(14.5, FontWeight.w600, color: Colors.white),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
    ),
    dividerTheme: const DividerThemeData(color: Brand.line, space: 1, thickness: 1),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(28))),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(26)),
      titleTextStyle: _t(20, FontWeight.w800),
      contentTextStyle: _t(15, FontWeight.w500, color: Brand.slate, height: 1.45),
    ),
    listTileTheme: ListTileThemeData(
      iconColor: Brand.turquoiseInk,
      titleTextStyle: _t(15.5, FontWeight.w700),
      subtitleTextStyle: _t(13, FontWeight.w500, color: Brand.slate),
    ),
    switchTheme: SwitchThemeData(
      trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Brand.turquoise : Brand.line),
      thumbColor: const WidgetStatePropertyAll(Colors.white),
      trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
    ),
    progressIndicatorTheme: const ProgressIndicatorThemeData(color: Brand.turquoise),
  );
}

/// The MyDoc mark: an "M" with a small cross above its notch.
class BrandMark extends StatelessWidget {
  const BrandMark({super.key, this.size = 48, this.onTile = true});

  final double size;

  /// White letter on a turquoise tile (app icon look) or turquoise letter on a light background.
  final bool onTile;

  @override
  Widget build(BuildContext context) {
    final mark = CustomPaint(size: Size.square(size), painter: _MarkPainter(letter: onTile ? Colors.white : Brand.turquoise));
    if (!onTile) return mark;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: Brand.turquoise, borderRadius: BorderRadius.circular(size * 0.3)),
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
