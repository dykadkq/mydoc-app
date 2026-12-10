import 'package:material_ui/material_ui.dart';

/// Motion used across the app. Each animation answers an action (a booking went through), reveals data once
/// (the clinic's load), or flags a time-limited offer (a freed slot). With the system's "reduce motion"
/// setting every one of them shows its final state at once.
bool reduceMotion(BuildContext context) => MediaQuery.disableAnimationsOf(context);

/// A number that runs up to its value when it first appears, and glides to a new value when it changes.
class CountUp extends StatelessWidget {
  const CountUp({super.key, required this.value, required this.format, required this.style, this.duration = const Duration(milliseconds: 900)});

  final double value;
  final String Function(double v) format;
  final TextStyle style;
  final Duration duration;

  @override
  Widget build(BuildContext context) {
    if (reduceMotion(context)) return Text(format(value), style: style);
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: value),
      duration: duration,
      curve: Curves.easeOutCubic,
      builder: (_, v, _) => Text(format(v), style: style),
    );
  }
}

/// A value from 0 to 1 that fills in from zero on first show: for meters and bars.
class GrowTo extends StatelessWidget {
  const GrowTo({super.key, required this.value, required this.builder, this.duration = const Duration(milliseconds: 800)});

  final double value;
  final Widget Function(BuildContext context, double v) builder;
  final Duration duration;

  @override
  Widget build(BuildContext context) {
    if (reduceMotion(context)) return builder(context, value);
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: value),
      duration: duration,
      curve: Curves.easeOutCubic,
      builder: (context, v, _) => builder(context, v),
    );
  }
}

/// Scales in with a small overshoot: the "done" mark after a booking.
class PopIn extends StatelessWidget {
  const PopIn({super.key, required this.child, this.delay = Duration.zero});

  final Widget child;
  final Duration delay;

  static const _pop = Duration(milliseconds: 520);

  @override
  Widget build(BuildContext context) {
    if (reduceMotion(context)) return child;
    final total = delay + _pop;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: total,
      curve: Interval(delay.inMilliseconds / total.inMilliseconds, 1, curve: Curves.easeOutBack),
      child: child,
      builder: (_, t, child) => Opacity(
        opacity: t.clamp(0.0, 1.0),
        child: Transform.scale(scale: 0.4 + 0.6 * t, child: child),
      ),
    );
  }
}

/// Rings spreading out from an icon a few times, then rest: "this offer will not wait".
class PulseRing extends StatefulWidget {
  const PulseRing({super.key, required this.child, required this.color, required this.size, this.times = 3});

  final Widget child;
  final Color color;
  final double size;
  final int times;

  @override
  State<PulseRing> createState() => _PulseRingState();
}

class _PulseRingState extends State<PulseRing> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1500));
  int _done = 0;

  @override
  void initState() {
    super.initState();
    _c.addStatusListener((s) {
      if (s == AnimationStatus.completed && ++_done < widget.times) _c.forward(from: 0);
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && !reduceMotion(context)) _c.forward();
    });
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: widget.size,
      height: widget.size,
      child: Stack(clipBehavior: Clip.none, alignment: Alignment.center, children: [
        AnimatedBuilder(
          animation: _c,
          builder: (_, _) {
            final t = Curves.easeOut.transform(_c.value);
            if (!_c.isAnimating) return const SizedBox.shrink();
            final d = widget.size * (1 + 0.9 * t);
            return IgnorePointer(
              child: Container(
                width: d,
                height: d,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  border: Border.all(color: widget.color.withValues(alpha: 0.55 * (1 - t)), width: 2),
                ),
              ),
            );
          },
        ),
        widget.child,
      ]),
    );
  }
}
