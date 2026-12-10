import 'package:material_ui/material_ui.dart';

import '../state/app_state.dart';
import 'login_screen.dart';
import 'motion.dart';
import 'theme.dart';
import 'widgets.dart';
import 'package:mydoc_app/l10n/l10n.dart';

/// First screen for a signed-out user. One way in for everyone: the role comes from the account.
class WelcomeScreen extends StatelessWidget {
  const WelcomeScreen({super.key});

  void _open(BuildContext context) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const LoginScreen()));

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    return Scaffold(
      backgroundColor: Brand.surface,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(24, 12, 24, 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(children: [
                    const BrandMark(size: 40),
                    const SizedBox(width: 10),
                    const Text('MyDoc', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, letterSpacing: -0.3)),
                    const Spacer(),
                    // The other language, named in itself: one tap switches the whole app.
                    TextButton.icon(
                      onPressed: () => app.setLang(app.lang == 'kk' ? 'ru' : 'kk'),
                      icon: const Icon(Icons.translate_rounded, size: 18),
                      label: Text(app.lang == 'kk' ? 'Русский' : 'Қазақша'),
                    ),
                  ]),
                  const Expanded(child: _Collage()),
                  if (app.notice != null) ...[
                    InfoBanner(text: app.notice!, icon: Icons.lock_clock_outlined, tint: Brand.coralTint, ink: Brand.coralInk),
                    const SizedBox(height: 14),
                  ],
                  Text(tr('Запись к врачу\nбез очередей'), style: T.display.copyWith(fontSize: 34)),
                  const SizedBox(height: 10),
                  Text(
                    tr('Клиники MyDoc, ваши записи и заключения врачей в одном приложении.'),
                    style: T.caption.copyWith(fontSize: 15, height: 1.45),
                  ),
                  const SizedBox(height: 26),
                  FilledButton(onPressed: () => _open(context), child: Text(tr('Войти'))),
                  const SizedBox(height: 12),
                  Center(
                    child: Text(
                      tr('Один вход для пациентов, врачей и руководителей клиник'),
                      textAlign: TextAlign.center,
                      style: T.small.copyWith(fontWeight: FontWeight.w500),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Circles of different sizes, like a collage of the clinic's world.
/// The one orchestrated moment of the app: the circles gather into the composition on first open.
class _Collage extends StatefulWidget {
  const _Collage();

  @override
  State<_Collage> createState() => _CollageState();
}

class _CollageState extends State<_Collage> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1100));

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (reduceMotion(context)) {
        _c.value = 1;
      } else {
        _c.forward();
      }
    });
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(builder: (context, c) {
      final w = c.maxWidth, h = c.maxHeight;
      final unit = (w < h ? w : h * 1.05).clamp(160.0, 420.0);
      var order = 0;
      Widget circle(double d, Color color, IconData? icon, Color ink, double left, double top) {
        // Each circle starts a little after the previous one and settles with a slight overshoot.
        final start = (order++) * 0.09;
        final scale = CurvedAnimation(parent: _c, curve: Interval(start, (start + 0.55).clamp(0.0, 1.0), curve: Curves.easeOutBack));
        final fade = CurvedAnimation(parent: _c, curve: Interval(start, (start + 0.3).clamp(0.0, 1.0), curve: Curves.easeOut));
        return Positioned(
          left: left,
          top: top,
          child: FadeTransition(
            opacity: fade,
            child: ScaleTransition(
              scale: scale,
              child: Container(
                width: d,
                height: d,
                decoration: BoxDecoration(color: color, shape: BoxShape.circle),
                child: icon == null ? null : Icon(icon, color: ink, size: d * 0.36),
              ),
            ),
          ),
        );
      }
      final big = unit * 0.62;
      // Vertically centre the whole composition (about 0.85 × unit tall) in the free space.
      final top = ((h - unit * 0.85) / 2).clamp(0.0, double.infinity);
      return Stack(
        clipBehavior: Clip.none,
        children: [
          circle(big, Brand.primary, Icons.medical_services_rounded, Colors.white, w - big + unit * 0.06, top),
          circle(unit * 0.36, Brand.coralTint, Icons.favorite_rounded, Brand.coral, w * 0.04, top + unit * 0.1),
          circle(unit * 0.26, Brand.emeraldTint, Icons.event_available_rounded, Brand.emeraldInk, w * 0.16, top + unit * 0.5),
          circle(unit * 0.17, Brand.night, Icons.add_rounded, Colors.white, w - big - unit * 0.02, top + big * 0.78),
          circle(unit * 0.07, Brand.coral, null, Brand.coral, w * 0.5, top - unit * 0.04),
          circle(unit * 0.05, Brand.primary, null, Brand.primary, w * 0.06, top + unit * 0.02),
        ],
      );
    });
  }
}
