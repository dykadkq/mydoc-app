import 'package:material_ui/material_ui.dart';

import '../state/app_state.dart';
import 'login_screen.dart';
import 'motion.dart';
import 'theme.dart';
import 'widgets.dart';

/// First screen for a signed-out user: who are you, patient or doctor.
class WelcomeScreen extends StatelessWidget {
  const WelcomeScreen({super.key});

  void _open(BuildContext context, String role) =>
      Navigator.of(context).push(MaterialPageRoute(builder: (_) => LoginScreen(initialRole: role)));

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    return Scaffold(
      backgroundColor: Colors.white,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(24, 12, 24, 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Row(children: [
                    BrandMark(size: 40),
                    SizedBox(width: 10),
                    Text('MyDoc', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, letterSpacing: -0.3)),
                  ]),
                  const Expanded(child: _Collage()),
                  if (app.notice != null) ...[
                    InfoBanner(text: app.notice!, icon: Icons.lock_clock_outlined, tint: Brand.coralTint, ink: Brand.coralInk),
                    const SizedBox(height: 14),
                  ],
                  Text('Запись к врачу\nбез очередей', style: T.display.copyWith(fontSize: 34)),
                  const SizedBox(height: 10),
                  Text(
                    'Клиники MyDoc, ваши записи и заключения врачей в одном приложении.',
                    style: T.caption.copyWith(fontSize: 15, height: 1.45),
                  ),
                  const SizedBox(height: 26),
                  FilledButton(onPressed: () => _open(context, 'patient'), child: const Text('Я пациент')),
                  const SizedBox(height: 10),
                  FilledButton(
                    onPressed: () => _open(context, 'doctor'),
                    style: FilledButton.styleFrom(backgroundColor: Brand.surfaceAlt, foregroundColor: Brand.graphite),
                    child: const Text('Я врач'),
                  ),
                  const SizedBox(height: 4),
                  TextButton(
                    onPressed: () => _open(context, 'manager'),
                    style: TextButton.styleFrom(foregroundColor: Brand.slate),
                    child: const Text('Я руководитель клиники'),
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
          circle(big, Brand.turquoise, Icons.medical_services_rounded, Colors.white, w - big + unit * 0.06, top),
          circle(unit * 0.36, Brand.coralTint, Icons.favorite_rounded, Brand.coral, w * 0.04, top + unit * 0.1),
          circle(unit * 0.26, Brand.emeraldTint, Icons.event_available_rounded, Brand.emeraldInk, w * 0.16, top + unit * 0.5),
          circle(unit * 0.17, Brand.graphite, Icons.add_rounded, Colors.white, w - big - unit * 0.02, top + big * 0.78),
          circle(unit * 0.07, Brand.coral, null, Brand.coral, w * 0.5, top - unit * 0.04),
          circle(unit * 0.05, Brand.turquoise, null, Brand.turquoise, w * 0.06, top + unit * 0.02),
        ],
      );
    });
  }
}
