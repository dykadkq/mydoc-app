import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../api/models.dart';
import '../../state/app_state.dart';
import '../format.dart';
import '../motion.dart';
import '../profile_tab.dart';
import '../theme.dart';
import '../widgets.dart';

/// «Пульс клиники»: what a clinic owner checks on the phone. Numbers only, no patient cards.
class ManagerShell extends StatefulWidget {
  const ManagerShell({super.key});

  @override
  State<ManagerShell> createState() => _ManagerShellState();
}

class _ManagerShellState extends State<ManagerShell> {
  String? _clinicId;

  /// null = every branch of the clinic.
  int? _branchId;

  /// 0 — the day, 1 — seven days, 2 — the audit log.
  int _view = 0;
  String _date = todayYmd();
  int _tick = 0;

  final _days = List.generate(13, (i) => ymd(DateTime.now().add(Duration(days: i - 6))));

  Future<List<ManagerClinic>> _loadClinics() async =>
      ((await AppScope.read(context).api.get('/manager/clinics')) as List).map((e) => ManagerClinic.fromJson(Json.from(e as Map))).toList();

  Future<void> _pickPlace(List<ManagerClinic> clinics) async {
    final picked = await showModalBottomSheet<(String, int?)>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (c) => SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Клиника и филиал', style: T.title.copyWith(fontSize: 20)),
              const SizedBox(height: 8),
              for (final cl in clinics) ...[
                Padding(
                  padding: const EdgeInsets.only(top: 12, bottom: 2),
                  child: Row(
                    children: [
                      Flexible(
                        child: Text(cl.name, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5)),
                      ),
                      if (cl.mode == 'demo') ...[const SizedBox(width: 8), const DemoBadge()],
                    ],
                  ),
                ),
                for (final b in <Branch?>[null, if (cl.branches.length > 1) ...cl.branches])
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(b == null ? Icons.apartment_rounded : Icons.place_outlined),
                    title: Text(b?.name ?? (cl.branches.length > 1 ? 'Все филиалы' : cl.branches.firstOrNull?.name ?? 'Клиника целиком')),
                    trailing: cl.id == _clinicId && b?.id == _branchId ? const Icon(Icons.check_circle_rounded, color: Brand.turquoise) : null,
                    onTap: () => Navigator.pop(c, (cl.id, b?.id)),
                  ),
              ],
            ],
          ),
        ),
      ),
    );
    if (picked != null) {
      setState(() {
        _clinicId = picked.$1;
        _branchId = picked.$2;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    Widget pad(Widget w) => Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: w);

    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: Loadable<List<ManagerClinic>>(
          key: ValueKey('clinics$_tick'),
          load: _loadClinics,
          loadingText: 'Загружаем клиники…',
          builder: (context, clinics, _) {
            if (clinics.isEmpty) return const EmptyState(icon: Icons.domain_disabled_outlined, title: 'Нет доступных клиник');
            final clinic = clinics.firstWhere((c) => c.id == _clinicId, orElse: () => clinics.first);
            final branch = clinic.branches.where((b) => b.id == _branchId).firstOrNull;
            final query = {if (branch != null) 'branchId': '${branch.id}'};
            final base = '/manager/clinics/${clinic.id}';
            return RefreshIndicator(
              onRefresh: () async => setState(() => _tick++),
              child: ListView(
                padding: const EdgeInsets.fromLTRB(0, 12, 0, 40),
                children: [
                  pad(
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(app.session?.name ?? '', style: T.caption.copyWith(fontSize: 15, fontWeight: FontWeight.w600)),
                              Text('Пульс клиники', style: T.display),
                            ],
                          ),
                        ),
                        RoundIconButton(
                          icon: Icons.person_outline_rounded,
                          tooltip: 'Профиль',
                          onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const ProfileTab(asPage: true))),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                  pad(
                    GestureDetector(
                      onTap: () => _pickPlace(clinics),
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                        decoration: BoxDecoration(color: Brand.surface, borderRadius: BorderRadius.circular(18)),
                        child: Row(
                          children: [
                            Icon(Icons.local_hospital_outlined, color: Brand.turquoiseInk, size: 22),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(clinic.name, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5)),
                                  Text(branch?.name ?? (clinic.branches.length > 1 ? 'Все филиалы' : clinic.branches.firstOrNull?.name ?? ''), style: T.small),
                                ],
                              ),
                            ),
                            if (clinic.mode == 'demo') const DemoBadge(),
                            const SizedBox(width: 6),
                            Icon(Icons.unfold_more_rounded, color: Brand.slate),
                          ],
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 14),
                  pad(
                    SizedBox(
                      width: double.infinity,
                      child: SegmentedButton<int>(
                        segments: const [
                          ButtonSegment(value: 0, label: Text('День')),
                          ButtonSegment(value: 1, label: Text('7 дней')),
                          ButtonSegment(value: 2, label: Text('Журнал')),
                        ],
                        selected: {_view},
                        showSelectedIcon: false,
                        onSelectionChanged: (s) => setState(() => _view = s.first),
                      ),
                    ),
                  ),
                  if (_view == 1)
                    pad(
                      Loadable<WeekPulse>(
                        key: ValueKey('week$base$query$_tick'),
                        compact: true,
                        load: () async => WeekPulse.fromJson(Json.from(await app.api.get('$base/week', query: query) as Map)),
                        builder: (context, w, _) => _WeekView(w: w),
                      ),
                    )
                  else ...[
                    const SizedBox(height: 14),
                    DateStrip(days: _days, selected: _date, initialIndex: 4, onPick: (d) => setState(() => _date = d)),
                    if (_view == 2)
                      pad(
                        Loadable<List<AuditItem>>(
                          key: ValueKey('audit$base$_date$_tick'),
                          compact: true,
                          load: () async =>
                              ((await app.api.get('$base/audit', query: {'date': _date})) as List).map((e) => AuditItem.fromJson(Json.from(e as Map))).toList(),
                          builder: (context, items, _) => _AuditView(items: items),
                        ),
                      )
                    else
                      pad(
                        Loadable<DayPulse>(
                          key: ValueKey('day$base$query$_date$_tick'),
                          compact: true,
                          load: () async => DayPulse.fromJson(Json.from(await app.api.get('$base/pulse', query: {...query, 'date': _date}) as Map)),
                          builder: (context, p, _) => _DayView(p: p),
                        ),
                      ),
                  ],
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}

/// The audit log of a day: opened cards, saved protocols, bookings. Staff by name, patients by number.
class _AuditView extends StatelessWidget {
  const _AuditView({required this.items});

  final List<AuditItem> items;

  static IconData _icon(String action) => switch (action) {
    'card_opened' => Icons.folder_open_rounded,
    'protocol_saved' => Icons.edit_note_rounded,
    'appointment_booked' => Icons.event_available_rounded,
    'appointment_cancelled' => Icons.event_busy_rounded,
    'appointment_moved' => Icons.update_rounded,
    _ => Icons.history_rounded,
  };

  @override
  Widget build(BuildContext context) {
    if (items.isEmpty) {
      return const Padding(
        padding: EdgeInsets.only(top: 24),
        child: EmptyState(
          icon: Icons.verified_user_outlined,
          title: 'Действий с данными пациентов не было',
          subtitle: 'Здесь появится, кто открывал карточки и сохранял протоколы.',
        ),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 12),
        InfoBanner(
          text: 'Журнал нельзя изменить или удалить. Пациенты указаны номерами карточек: имена руководителю не показываем.',
          icon: Icons.lock_outline_rounded,
        ),
        const SizedBox(height: 12),
        Panel(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Column(
            children: [
              for (final (i, e) in items.indexed) ...[
                if (i > 0) const Divider(indent: 70, endIndent: 16),
                Padding(
                  padding: const EdgeInsets.fromLTRB(14, 10, 16, 10),
                  child: Row(
                    children: [
                      TintIcon(_icon(e.action), size: 40, round: false),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              e.title,
                              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5),
                            ),
                            // A patient acting in the app is already named by number; staff rows add the patient's number.
                            Text(
                              e.actorRole.startsWith('пациент')
                                  ? '${e.actor}, сам в приложении'
                                  : [if (e.patientId != null) 'Пациент №${e.patientId}', '${e.actor}, ${e.actorRole}'].join('. '),
                              style: T.small,
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(e.time, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

/// "3 ч 20 мин", "45 мин"
String hoursMinutes(int min) {
  final h = min ~/ 60, m = min % 60;
  if (h == 0) return '$m мин';
  return m == 0 ? '$h ч' : '$h ч $m мин';
}

String percent(double x) => '${(x * 100).round()}%';

/// A magnitude from 0 to 1: one hue on a track one step off the surface, square at the start, rounded at the end.
class _Meter extends StatelessWidget {
  const _Meter({required this.value, this.color = Brand.turquoise, this.track, this.height = 8});

  final double value;
  final Color color;
  final Color? track;
  final double height;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: height,
      decoration: BoxDecoration(color: track ?? Brand.bg, borderRadius: BorderRadius.circular(height / 2)),
      alignment: Alignment.centerLeft,
      child: GrowTo(
        value: value.clamp(0.0, 1.0),
        builder: (context, v) => FractionallySizedBox(
          widthFactor: v,
          child: Container(
            decoration: BoxDecoration(
              color: color,
              borderRadius: BorderRadius.horizontal(left: Radius.circular(height / 2), right: const Radius.circular(4)),
            ),
          ),
        ),
      ),
    );
  }
}

class _Tile extends StatelessWidget {
  const _Tile({required this.icon, required this.value, required this.label, required this.tint, required this.ink});

  final IconData icon;
  final String value;
  final String label;
  final Color tint;
  final Color ink;

  @override
  Widget build(BuildContext context) {
    return Panel(
      radius: 20,
      padding: const EdgeInsets.fromLTRB(12, 12, 8, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TintIcon(icon, tint: tint, color: ink, size: 32),
          const SizedBox(height: 10),
          Text(value, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, height: 1.1)),
          Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: T.small),
        ],
      ),
    );
  }
}

class _DayView extends StatelessWidget {
  const _DayView({required this.p});

  final DayPulse p;

  @override
  Widget build(BuildContext context) {
    const white70 = TextStyle(color: Colors.white70, fontSize: 13.5, fontWeight: FontWeight.w600);
    final ahead = p.count('upcoming');
    final past = p.date.compareTo(todayYmd()) < 0;
    final booked = p.doctors.fold<int>(0, (a, d) => a + d.bookedMin);
    final work = p.doctors.fold<int>(0, (a, d) => a + d.workMin);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 16),
        Panel(
          color: Brand.turquoise,
          radius: 28,
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(p.isToday ? 'Загрузка врачей сегодня' : 'Загрузка врачей, ${dayMonth(p.date)}', style: white70),
              const SizedBox(height: 2),
              CountUp(
                value: p.load,
                format: percent,
                style: const TextStyle(color: Colors.white, fontSize: 52, fontWeight: FontWeight.w800, letterSpacing: -1.5, height: 1.1),
              ),
              const SizedBox(height: 10),
              _Meter(value: p.load, color: Colors.white, track: Colors.white24, height: 10),
              const SizedBox(height: 8),
              Text(work == 0 ? 'В этот день врачи не принимают' : 'Занято ${hoursMinutes(booked)} из ${hoursMinutes(work)} рабочего времени', style: white70),
              const SizedBox(height: 14),
              Container(height: 1, color: Colors.white24),
              const SizedBox(height: 14),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(past ? 'Выручка по записям' : 'Ожидаемая выручка', style: white70),
                        const SizedBox(height: 2),
                        Text(
                          money(p.revenueExpected),
                          style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800),
                        ),
                      ],
                    ),
                  ),
                  if (!past)
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(p.isToday ? 'Ещё свободно' : 'Свободно', style: white70),
                          const SizedBox(height: 2),
                          Text(
                            p.freeMin == 0 ? 'нет окон' : hoursMinutes(p.freeMin),
                            style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800),
                          ),
                          if (p.extraVisits > 0) Text('≈ ${plural(p.extraVisits, 'приём', 'приёма', 'приёмов')}', style: white70),
                        ],
                      ),
                    ),
                ],
              ),
              if (!past && p.nextFreeTime != null) ...[
                const SizedBox(height: 14),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(14)),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.schedule_rounded, size: 17, color: Colors.white),
                      const SizedBox(width: 6),
                      Flexible(
                        child: Text(
                          'Ближайшее окно в ${p.nextFreeTime}, ${shortFio(p.nextFreeDoctor ?? '')}',
                          style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 13),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: _Tile(icon: Icons.how_to_reg_rounded, value: '${p.count('arrived')}', label: 'Пришли', tint: Brand.emeraldTint, ink: Brand.emeraldInk),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: _Tile(icon: Icons.schedule_rounded, value: '$ahead', label: 'Впереди', tint: Brand.turquoiseTint, ink: Brand.turquoiseInk),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: _Tile(icon: Icons.person_off_outlined, value: '${p.count('noShow')}', label: 'Неявки', tint: Brand.coralTint, ink: Brand.coralInk),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: _Tile(icon: Icons.event_busy_outlined, value: '${p.count('cancelled')}', label: 'Отмены', tint: Brand.amberTint, ink: Brand.amberInk),
            ),
          ],
        ),
        if (p.waitlist > 0) ...[
          const SizedBox(height: 12),
          InfoBanner(
            text: 'В листе ожидания ${plural(p.waitlist, 'пациент', 'пациента', 'пациентов')}. Если кто-то отменит запись, им сразу придёт предложение.',
            icon: Icons.notifications_active_outlined,
            tint: Brand.coralTint,
            ink: Brand.coralInk,
          ),
        ],
        SectionHeader('Врачи', trailing: Text('по загрузке', style: T.small)),
        if (p.doctors.isEmpty) Text('В этот день никто не принимает.', style: T.caption),
        for (final d in p.doctors) ...[
          Panel(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Avatar(name: d.name, photo: d.photo, size: 46, radius: 14),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(shortFio(d.name), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                          if (d.position.isNotEmpty) Text(d.position, maxLines: 1, overflow: TextOverflow.ellipsis, style: T.small),
                        ],
                      ),
                    ),
                    Text(percent(d.load), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17)),
                  ],
                ),
                const SizedBox(height: 12),
                Semantics(
                  label: 'Загрузка ${percent(d.load)}',
                  child: _Meter(value: d.load),
                ),
                const SizedBox(height: 8),
                Text(
                  [
                    plural(d.visits, 'приём', 'приёма', 'приёмов'),
                    money(d.revenue),
                    if (!past && d.freeMin > 0) 'свободно ${hoursMinutes(d.freeMin)}',
                  ].join(', '),
                  style: T.small,
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),
        ],
      ],
    );
  }
}

class _WeekView extends StatefulWidget {
  const _WeekView({required this.w});

  final WeekPulse w;

  @override
  State<_WeekView> createState() => _WeekViewState();
}

class _WeekViewState extends State<_WeekView> {
  late int _selected = widget.w.days.length - 1;

  @override
  Widget build(BuildContext context) {
    final w = widget.w;
    final day = w.days.isEmpty ? null : w.days[_selected.clamp(0, w.days.length - 1)];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 16),
        Panel(
          radius: 28,
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Выручка за 7 дней', style: T.caption.copyWith(fontWeight: FontWeight.w700)),
              CountUp(value: w.revenue.toDouble(), format: (v) => money(v.round()), style: T.display.copyWith(fontSize: 36, letterSpacing: -1)),
              const SizedBox(height: 2),
              Text('${dayMonth(w.from)} – ${dayMonth(w.to)}, средний чек ${money(w.avgCheck)}', style: T.small),
              const SizedBox(height: 18),
              Text('Приёмы по дням', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
              const SizedBox(height: 10),
              _WeekBars(days: w.days, selected: _selected, onSelect: (i) => setState(() => _selected = i)),
              if (day != null) ...[
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(color: Brand.bg, borderRadius: BorderRadius.circular(16)),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(longDate(day.date), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                      const SizedBox(height: 2),
                      Text(
                        day.visits == 0
                            ? 'Приёмов не было'
                            : [
                                plural(day.visits, 'приём', 'приёма', 'приёмов'),
                                'неявок ${day.noShows}',
                                'отмен ${day.cancelled}',
                                'выручка ${money(day.revenue)}',
                              ].join(', '),
                        style: T.small,
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: _Tile(icon: Icons.how_to_reg_rounded, value: '${w.done}', label: 'Приёмов', tint: Brand.emeraldTint, ink: Brand.emeraldInk),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: _Tile(icon: Icons.person_off_outlined, value: percent(w.noShowRate), label: 'Неявки', tint: Brand.coralTint, ink: Brand.coralInk),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: _Tile(icon: Icons.event_busy_outlined, value: '${w.cancelled}', label: 'Отмены', tint: Brand.amberTint, ink: Brand.amberInk),
            ),
          ],
        ),
        if (w.tips.isNotEmpty) ...[
          const SectionHeader('Что можно улучшить'),
          for (final t in w.tips) ...[
            Panel(
              padding: const EdgeInsets.all(14),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  TintIcon(Icons.lightbulb_outline_rounded, tint: Brand.amberTint, color: Brand.amberInk, size: 36),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(t, style: const TextStyle(fontSize: 14, height: 1.4, fontWeight: FontWeight.w500)),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 10),
          ],
        ],
        if (w.topServices.isNotEmpty) ...[
          const SectionHeader('Популярные услуги'),
          Panel(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Column(
              children: [
                for (final (i, s) in w.topServices.indexed) ...[
                  if (i > 0) const Divider(indent: 16, endIndent: 16),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(s.name, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5)),
                              Text(money(s.revenue), style: T.small),
                            ],
                          ),
                        ),
                        Text('${s.count}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17)),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
        if (w.topDoctors.isNotEmpty) ...[
          const SectionHeader('Больше всего приёмов'),
          for (final d in w.topDoctors) ...[
            Panel(
              padding: const EdgeInsets.all(12),
              child: Row(
                children: [
                  Avatar(name: d.name, photo: d.photo, size: 46, radius: 14),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(shortFio(d.name), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                        Text('${plural(d.visits, 'приём', 'приёма', 'приёмов')}, ${money(d.revenue)}', style: T.small),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 10),
          ],
        ],
      ],
    );
  }
}

/// Visits per day: one series, so no legend; the selected day is labelled on its cap and read out below.
class _WeekBars extends StatelessWidget {
  const _WeekBars({required this.days, required this.selected, required this.onSelect});

  final List<WeekDay> days;
  final int selected;
  final ValueChanged<int> onSelect;

  static const _axisW = 30.0;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, c) {
        final slot = (c.maxWidth - _axisW) / math.max(days.length, 1);
        return Semantics(
          label: 'Приёмы по дням: ${days.map((d) => '${weekdayShort(d.date)} ${dayMonth(d.date)}, ${d.visits}').join('; ')}',
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTapDown: (e) {
              final i = ((e.localPosition.dx - _axisW) / slot).floor();
              if (i >= 0 && i < days.length) onSelect(i);
            },
            child: GrowTo(
              value: 1,
              duration: const Duration(milliseconds: 700),
              builder: (context, t) => CustomPaint(size: Size(c.maxWidth, 176), painter: _BarsPainter(days, selected, _axisW, t)),
            ),
          ),
        );
      },
    );
  }
}

class _BarsPainter extends CustomPainter {
  _BarsPainter(this.days, this.selected, this.axisW, [this.grow = 1]);

  final List<WeekDay> days;
  final int selected;
  final double axisW;

  /// 0 → 1 while the bars grow from the baseline on first show.
  final double grow;

  static int niceMax(int v) {
    if (v <= 4) return 4;
    final step = v <= 20 ? 4 : (v <= 60 ? 10 : (v <= 120 ? 20 : 50));
    return ((v + step - 1) ~/ step) * step;
  }

  TextPainter _text(String s, {double size = 11, FontWeight weight = FontWeight.w600, Color? color}) => TextPainter(
    text: TextSpan(
      text: s,
      style: TextStyle(fontFamily: 'Manrope', fontSize: size, fontWeight: weight, color: color ?? Brand.mist),
    ),
    textDirection: TextDirection.ltr,
  )..layout();

  @override
  void paint(Canvas canvas, Size size) {
    if (days.isEmpty) return;
    const labelH = 24.0, capH = 20.0;
    final plotTop = capH, plotBottom = size.height - labelH, plotH = plotBottom - plotTop;
    final top = niceMax(days.fold<int>(0, (m, d) => math.max(m, d.visits)));
    final grid = Paint()
      ..color = Brand.line
      ..strokeWidth = 1;
    for (final v in [0, top ~/ 2, top]) {
      final y = plotBottom - plotH * v / top;
      canvas.drawLine(Offset(axisW, y), Offset(size.width, y), grid);
      final t = _text('$v');
      t.paint(canvas, Offset(axisW - 8 - t.width, y - t.height / 2));
    }
    final slot = (size.width - axisW) / days.length;
    final barW = math.min(24.0, slot * 0.5);
    for (var i = 0; i < days.length; i++) {
      final d = days[i];
      final on = i == selected;
      final x = axisW + slot * i + (slot - barW) / 2;
      final h = plotH * d.visits / top * grow;
      if (h > 0) {
        final r = RRect.fromRectAndCorners(
          Rect.fromLTWH(x, plotBottom - h, barW, h),
          topLeft: Radius.circular(math.min(4, h)),
          topRight: Radius.circular(math.min(4, h)),
        );
        canvas.drawRRect(r, Paint()..color = on ? Brand.turquoise : Brand.turquoise.withValues(alpha: 0.32));
      }
      if (on && grow > 0.9) {
        final v = _text('${d.visits}', size: 12.5, weight: FontWeight.w800, color: Brand.graphite);
        v.paint(canvas, Offset(x + barW / 2 - v.width / 2, plotBottom - h - v.height - 3));
      }
      final l = _text(weekdayShort(d.date), size: 12, weight: on ? FontWeight.w800 : FontWeight.w600, color: on ? Brand.graphite : Brand.slate);
      l.paint(canvas, Offset(x + barW / 2 - l.width / 2, plotBottom + 6));
    }
  }

  @override
  bool shouldRepaint(_BarsPainter old) => old.selected != selected || old.days != days || old.grow != grow;
}
