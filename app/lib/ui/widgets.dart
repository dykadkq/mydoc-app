import 'package:material_ui/material_ui.dart';

import '../api/api.dart';
import 'format.dart';
import 'theme.dart';
import 'package:mydoc_app/l10n/l10n.dart';

/// Loads data once, shows progress / error with retry, rebuilds on [reload].
class Loadable<D> extends StatefulWidget {
  const Loadable({super.key, required this.load, required this.builder, this.loadingText, this.compact = false});

  final Future<D> Function() load;
  final Widget Function(BuildContext context, D data, Future<void> Function() reload) builder;
  final String? loadingText;

  /// Smaller loading / error states for sections inside a scrolling page.
  final bool compact;

  @override
  State<Loadable<D>> createState() => _LoadableState<D>();
}

class _LoadableState<D> extends State<Loadable<D>> {
  late Future<D> _future = widget.load();

  Future<void> _reload() async {
    final f = widget.load();
    setState(() => _future = f);
    try {
      await f;
    } catch (_) {
      // shown by the builder
    }
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<D>(
      future: _future,
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) {
          return widget.compact
              ? const Padding(padding: EdgeInsets.symmetric(vertical: 28), child: LoadingView())
              : LoadingView(text: widget.loadingText);
        }
        if (snap.hasError) return ErrorView(error: snap.error!, onRetry: _reload, compact: widget.compact);
        return widget.builder(context, snap.data as D, _reload);
      },
    );
  }
}

class LoadingView extends StatelessWidget {
  const LoadingView({super.key, this.text});

  final String? text;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const SizedBox(width: 28, height: 28, child: CircularProgressIndicator(strokeWidth: 2.8)),
          if (text != null) ...[
            const SizedBox(height: 14),
            Text(text!, style: T.caption),
          ],
        ],
      ),
    );
  }
}

String errorText(Object e) => e is ApiException ? tr(e.message) : tr('Что-то пошло не так. Попробуйте ещё раз.');

class ErrorView extends StatelessWidget {
  const ErrorView({super.key, required this.error, this.onRetry, this.compact = false});

  final Object error;
  final VoidCallback? onRetry;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final network = error is ApiException && (error as ApiException).isNetwork;
    return Center(
      child: Padding(
        padding: EdgeInsets.all(compact ? 16 : 32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TintIcon(network ? Icons.wifi_off_rounded : Icons.error_outline_rounded, color: Brand.coralInk, tint: Brand.coralTint, size: compact ? 44 : 60),
            const SizedBox(height: 12),
            Text(errorText(error), textAlign: TextAlign.center, style: T.body),
            if (onRetry != null) ...[
              const SizedBox(height: 14),
              SizedBox(
                width: 180,
                child: OutlinedButton.icon(onPressed: onRetry, icon: const Icon(Icons.refresh_rounded), label: Text(tr('Повторить'))),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// White rounded surface with a soft shadow; tappable when [onTap] is set.
class Panel extends StatelessWidget {
  const Panel({super.key, required this.child, this.onTap, this.padding = const EdgeInsets.all(16), this.radius = 22, this.color});

  final Widget child;
  final VoidCallback? onTap;
  final EdgeInsetsGeometry padding;
  final double radius;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final r = BorderRadius.circular(radius);
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: r,
        boxShadow: color == null ? const [BoxShadow(color: Color(0x0F1F2A33), blurRadius: 18, offset: Offset(0, 6))] : null,
      ),
      child: Material(
        color: color ?? Brand.surface,
        borderRadius: r,
        clipBehavior: Clip.antiAlias,
        child: InkWell(onTap: onTap, child: Padding(padding: padding, child: child)),
      ),
    );
  }
}

class TintIcon extends StatelessWidget {
  const TintIcon(this.icon, {super.key, this.color, this.tint, this.size = 44, this.round = true});

  final IconData icon;
  final Color? color;
  final Color? tint;
  final double size;
  final bool round;

  @override
  Widget build(BuildContext context) {
    final color = this.color ?? Brand.primaryInk, tint = this.tint ?? Brand.primaryTint;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: tint, borderRadius: BorderRadius.circular(round ? size / 2 : size * 0.32)),
      child: Icon(icon, color: color, size: size * 0.5),
    );
  }
}

class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.title, this.subtitle, this.action});

  final IconData icon;
  final String title;
  final String? subtitle;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 40),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TintIcon(icon, size: 72),
          const SizedBox(height: 16),
          Text(title, textAlign: TextAlign.center, style: T.heading),
          if (subtitle != null) ...[
            const SizedBox(height: 6),
            Text(subtitle!, textAlign: TextAlign.center, style: T.caption.copyWith(fontSize: 14, height: 1.4)),
          ],
          if (action != null) ...[const SizedBox(height: 20), action!],
        ],
      ),
    );
  }
}

class StatusChip extends StatelessWidget {
  const StatusChip({super.key, required this.status, required this.label, this.onDark = false});

  final String status;
  final String label;

  /// On a primary card: translucent white chip.
  final bool onDark;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = onDark
        ? (Colors.white.withValues(alpha: 0.2), Colors.white)
        : switch (status) {
            'confirmed' => (Brand.emeraldTint, Brand.emeraldInk),
            'prepaid' => (Brand.primaryTint, Brand.primaryInk),
            'arrived' => (Brand.surfaceAlt, Brand.slate),
            'no_show' => (Brand.amberTint, Brand.amberInk),
            'cancelled' => (Brand.coralTint, Brand.coralInk),
            _ => (Brand.primaryTint, Brand.primaryInk),
          };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(20)),
      child: Text(tr(label), style: TextStyle(color: fg, fontSize: 12, fontWeight: FontWeight.w700)),
    );
  }
}

/// Doctor or patient picture: the photo when MyDoc has one, otherwise initials.
class Avatar extends StatelessWidget {
  const Avatar({super.key, required this.name, this.photo, this.size = 48, this.tint, this.ink, this.radius});

  final String name;
  final String? photo;
  final double size;
  final Color? tint;
  final Color? ink;
  final double? radius;

  @override
  Widget build(BuildContext context) {
    final tint = this.tint ?? Brand.primaryTint, ink = this.ink ?? Brand.primaryInk;
    final r = BorderRadius.circular(radius ?? size * 0.32);
    final fallback = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: tint, borderRadius: r),
      child: Text(initials(name), style: TextStyle(color: ink, fontWeight: FontWeight.w800, fontSize: size * 0.34)),
    );
    final src = photo;
    if (src == null || src.isEmpty) return fallback;
    // Demo clinics point at pictures bundled with the app: demo://doctors/kim.jpg → assets/images/doctors/kim.jpg.
    final image = src.startsWith('demo://')
        ? Image.asset(
            'assets/images/${src.substring(7)}',
            width: size,
            height: size,
            fit: BoxFit.cover,
            cacheWidth: (size * MediaQuery.devicePixelRatioOf(context)).round(),
            errorBuilder: (_, _, _) => fallback,
          )
        : Image.network(
            src,
            width: size,
            height: size,
            fit: BoxFit.cover,
            errorBuilder: (_, _, _) => fallback,
            loadingBuilder: (context, child, progress) => progress == null ? child : Container(width: size, height: size, color: tint),
          );
    return ClipRRect(borderRadius: r, child: image);
  }
}

class DemoBadge extends StatelessWidget {
  const DemoBadge({super.key});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(color: Brand.amberTint, borderRadius: BorderRadius.circular(8)),
      child: Text(tr('демо'), style: TextStyle(fontSize: 11.5, color: Brand.amberInk, fontWeight: FontWeight.w800)),
    );
  }
}

/// Section title in sentence case with an optional action on the right ("Все").
class SectionHeader extends StatelessWidget {
  const SectionHeader(this.text, {super.key, this.action, this.onAction, this.trailing, this.padding = const EdgeInsets.fromLTRB(2, 24, 2, 12)});

  final String text;
  final String? action;
  final VoidCallback? onAction;
  final Widget? trailing;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: padding,
      child: Row(
        children: [
          Expanded(child: Text(text, style: T.heading)),
          ?trailing,
          if (action != null)
            GestureDetector(
              onTap: onAction,
              child: Text(action!, style: TextStyle(color: Brand.primaryInk, fontWeight: FontWeight.w700, fontSize: 14)),
            ),
        ],
      ),
    );
  }
}

class InfoBanner extends StatelessWidget {
  const InfoBanner({super.key, required this.text, this.icon = Icons.info_outline_rounded, this.tint, this.ink});

  final String text;
  final IconData icon;
  final Color? tint;
  final Color? ink;

  @override
  Widget build(BuildContext context) {
    final tint = this.tint ?? Brand.primaryTint, ink = this.ink ?? Brand.primaryInk;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: tint, borderRadius: BorderRadius.circular(18)),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 20, color: ink),
          const SizedBox(width: 10),
          Expanded(child: Text(text, style: TextStyle(fontSize: 13.5, color: ink, height: 1.4, fontWeight: FontWeight.w600))),
        ],
      ),
    );
  }
}

class RoundIconButton extends StatelessWidget {
  const RoundIconButton({super.key, required this.icon, required this.onTap, this.tooltip, this.size = 46});

  final IconData icon;
  final VoidCallback onTap;
  final String? tooltip;
  final double size;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip ?? '',
      child: Material(
        color: Brand.surface,
        shape: const CircleBorder(),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: SizedBox(width: size, height: size, child: Icon(icon, color: Brand.graphite, size: size * 0.46)),
        ),
      ),
    );
  }
}

class NavItem {
  const NavItem(this.icon, this.label);

  final IconData icon;
  final String label;
}

/// Floating graphite navigation pill; the active tab shows its label on a white pill.
class PillNavBar extends StatelessWidget {
  const PillNavBar({super.key, required this.items, required this.index, required this.onTap});

  final List<NavItem> items;
  final int index;
  final ValueChanged<int> onTap;

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      top: false,
      minimum: const EdgeInsets.only(bottom: 10),
      child: Container(
        margin: const EdgeInsets.fromLTRB(16, 0, 16, 4),
        padding: const EdgeInsets.all(7),
        decoration: BoxDecoration(
          color: Brand.bar,
          borderRadius: BorderRadius.circular(34),
          boxShadow: [BoxShadow(color: Brand.shadow, blurRadius: 24, offset: const Offset(0, 10))],
        ),
        child: Row(
          children: [
            for (var i = 0; i < items.length; i++)
              Expanded(
                flex: i == index ? 2 : 1,
                child: Semantics(
                  button: true,
                  selected: i == index,
                  label: items[i].label,
                  child: GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onTap: () => onTap(i),
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 220),
                      curve: Curves.easeOut,
                      height: 50,
                      decoration: BoxDecoration(color: i == index ? Brand.primary : Colors.transparent, borderRadius: BorderRadius.circular(26)),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(items[i].icon, size: 22, color: i == index ? Colors.white : Brand.slate),
                          if (i == index) ...[
                            const SizedBox(width: 6),
                            Flexible(
                              child: Text(items[i].label,
                                  maxLines: 1, overflow: TextOverflow.fade, softWrap: false, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5, color: Colors.white)),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// Horizontal strip of days. Days outside [enabled] are shown greyed out and cannot be picked.
class DateStrip extends StatefulWidget {
  const DateStrip({super.key, required this.days, required this.selected, required this.onPick, this.enabled, this.initialIndex = 0, this.dimOnly = false});

  final List<String> days;
  final String? selected;
  final ValueChanged<String> onPick;
  final Set<String>? enabled;
  final int initialIndex;

  /// Days outside [enabled] look dim but can still be picked (to join the waiting list for a full day).
  final bool dimOnly;

  @override
  State<DateStrip> createState() => _DateStripState();
}

class _DateStripState extends State<DateStrip> {
  static const _w = 58.0, _gap = 8.0;
  late final _scroll = ScrollController(initialScrollOffset: widget.initialIndex * (_w + _gap));

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final today = todayYmd();
    return SizedBox(
      height: 78,
      child: ListView.separated(
        controller: _scroll,
        padding: const EdgeInsets.symmetric(horizontal: 20),
        scrollDirection: Axis.horizontal,
        itemCount: widget.days.length,
        separatorBuilder: (_, _) => const SizedBox(width: _gap),
        itemBuilder: (_, i) {
          final d = widget.days[i];
          final on = d == widget.selected;
          final ok = widget.enabled == null || widget.enabled!.contains(d);
          final fg = on ? Colors.white : (ok ? Brand.graphite : Brand.mist);
          return GestureDetector(
            onTap: ok || widget.dimOnly ? () => widget.onPick(d) : null,
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 180),
              width: _w,
              decoration: BoxDecoration(
                color: on ? Brand.primary : Brand.surface,
                borderRadius: BorderRadius.circular(18),
                border: d == today && !on ? Border.all(color: Brand.coral, width: 1.6) : null,
              ),
              child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                Text(weekdayShort(d), style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: on ? Colors.white70 : (ok ? Brand.slate : Brand.mist))),
                const SizedBox(height: 2),
                Text('${parseYmd(d).day}', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: fg)),
              ]),
            ),
          );
        },
      ),
    );
  }
}

void showMessage(BuildContext context, String text, {bool error = false}) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(text), backgroundColor: error ? Brand.red : Brand.night));
}

Future<bool> confirm(BuildContext context, {required String title, required String text, required String ok, bool danger = false}) async {
  final r = await showDialog<bool>(
    context: context,
    builder: (c) => AlertDialog(
      title: Text(title),
      content: Text(text),
      actionsPadding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c, false), child: Text(tr('Назад'))),
        FilledButton(
          style: FilledButton.styleFrom(minimumSize: const Size(0, 46), backgroundColor: danger ? Brand.coralInk : Brand.primary),
          onPressed: () => Navigator.pop(c, true),
          child: Text(ok),
        ),
      ],
    ),
  );
  return r == true;
}
