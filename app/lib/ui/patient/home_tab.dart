import 'package:material_ui/material_ui.dart';

import '../../api/models.dart';
import '../../state/app_state.dart';
import '../../state/reminders.dart';
import '../format.dart';
import '../news.dart';
import '../reviews.dart';
import '../theme.dart';
import '../widgets.dart';
import 'appointments_tab.dart';
import 'catalog.dart';
import 'contacts_screen.dart';
import 'notifications_screen.dart';
import 'quick_book.dart';
import 'package:mydoc_app/l10n/l10n.dart';

typedef BookFn = Future<void> Function({ClinicRef? clinic, Branch? branch, DoctorItem? doctor, String? category, ServiceItem? service, String? date});

class HomeTab extends StatefulWidget {
  const HomeTab({super.key, required this.onBook, required this.onOpenTab, required this.onBooked});

  final BookFn onBook;
  final ValueChanged<int> onOpenTab;

  /// A visit was booked right from the home screen: every list reloads.
  final VoidCallback onBooked;

  @override
  State<HomeTab> createState() => _HomeTabState();
}

/// The clinic and branch whose directions and doctors the home screen shows.
class _Place {
  _Place(this.clinics, this.clinic, this.branches, this.branch);

  final List<ClinicRef> clinics;
  final ClinicRef clinic;
  final List<Branch> branches;
  final Branch branch;
}

class _HomeTabState extends State<HomeTab> {
  String? _clinicId;
  int? _branchId;
  /// The doctors filter: a position, or [_all]. Not a word, so it survives a change of language.
  static const _all = '*';
  String _filter = _all;
  int _tick = 0;

  /// "Врач-терапевт" → "Терапевт", "Врач УЗИ-диагностики" → "УЗИ-диагностики".
  String _chipLabel(String position) {
    final s = position.replaceFirst(RegExp(r'^[Вв]рач[-\s]+'), '');
    return s.isEmpty ? position : s[0].toUpperCase() + s.substring(1);
  }

  String get _greeting {
    final h = DateTime.now().hour;
    if (h >= 5 && h < 12) return tr('Доброе утро,');
    if (h >= 12 && h < 18) return tr('Добрый день,');
    if (h >= 18 && h < 23) return tr('Добрый вечер,');
    return tr('Доброй ночи,');
  }

  /// Repeat visits the doctors recommended and waiting-list requests. Extra content: a failure hides it quietly.
  Future<(List<FollowUp>, List<WaitEntry>)> _loadForYou() async {
    final api = AppScope.read(context).api;
    try {
      final r = await Future.wait([api.get('/patient/followups'), api.get('/patient/waitlist')]);
      return (
        (r[0] as List).map((e) => FollowUp.fromJson(Json.from(e as Map))).toList(),
        (r[1] as List).map((e) => WaitEntry.fromJson(Json.from(e as Map))).toList(),
      );
    } catch (_) {
      return (const <FollowUp>[], const <WaitEntry>[]);
    }
  }

  /// The latest attended visit of the last two weeks without a review. Extra content: a failure hides it quietly.
  Future<Appointment?> _loadToRate() async {
    final api = AppScope.read(context).api;
    try {
      final past = ((await api.get('/patient/appointments', query: {'scope': 'past'})) as List).map((e) => Appointment.fromJson(Json.from(e as Map)));
      final since = ymd(DateTime.now().subtract(const Duration(days: 14)));
      return past.where((a) => a.canReview && a.review == null && a.date.compareTo(since) >= 0).firstOrNull;
    } catch (_) {
      return null;
    }
  }

  Future<void> _leaveWaitlist(WaitEntry w, Future<void> Function() reload) async {
    final ok = await confirm(
      context,
      title: tr('Выйти из листа ожидания?'),
      text: tr('Мы перестанем сообщать о свободном времени у врача {0} на {1}.', [shortFio(w.doctorName), dayMonth(w.date)]),
      ok: tr('Выйти'),
      danger: true,
    );
    if (!ok || !mounted) return;
    try {
      await AppScope.read(context).api.delete('/patient/waitlist/${w.id}');
      await reload();
    } catch (e) {
      if (mounted) showMessage(context, errorText(e), error: true);
    }
  }

  Future<_Place> _loadPlace() async {
    final api = AppScope.read(context).api;
    final clinics = ((await api.get('/patient/clinics')) as List).map((e) => ClinicRef.fromJson(Json.from(e as Map))).toList();
    final clinic = clinics.where((c) => c.id == _clinicId).firstOrNull ?? clinics.where((c) => c.hasCard).firstOrNull ?? clinics.first;
    final branches = ((await api.get('/clinics/${clinic.id}/branches')) as List).map((e) => Branch.fromJson(Json.from(e as Map))).toList();
    final branch = branches.where((b) => b.id == _branchId).firstOrNull ?? branches.first;
    return _Place(clinics, clinic, branches, branch);
  }

  Future<void> _pickPlace(_Place p) async {
    final api = AppScope.read(context).api;
    final picked = await showModalBottomSheet<(String, int)>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (c) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(tr('Клиника и филиал'), style: T.title.copyWith(fontSize: 20)),
              const SizedBox(height: 12),
              for (final cl in p.clinics)
                FutureBuilder<List<Branch>>(
                  future: cl.id == p.clinic.id
                      ? Future.value(p.branches)
                      : api.get('/clinics/${cl.id}/branches').then((v) => (v as List).map((e) => Branch.fromJson(Json.from(e as Map))).toList()),
                  builder: (_, snap) => Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(top: 8, bottom: 4),
                        child: Row(
                          children: [
                            Text(cl.name, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5)),
                            if (cl.isDemo) ...[const SizedBox(width: 8), const DemoBadge()],
                          ],
                        ),
                      ),
                      if (!snap.hasData) const Padding(padding: EdgeInsets.all(8), child: LinearProgressIndicator()),
                      for (final b in snap.data ?? const <Branch>[])
                        ListTile(
                          contentPadding: EdgeInsets.zero,
                          leading: const Icon(Icons.place_outlined),
                          title: Text(b.name),
                          trailing: cl.id == p.clinic.id && b.id == p.branch.id ? const Icon(Icons.check_circle_rounded, color: Brand.primary) : null,
                          onTap: () => Navigator.pop(c, (cl.id, b.id)),
                        ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ),
    );
    if (picked != null) {
      setState(() {
        _clinicId = picked.$1;
        _branchId = picked.$2;
        _filter = _all;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final api = app.api;
    final name = app.session?.name ?? '';
    final parts = name.trim().split(RegExp(r'\s+'));
    final firstName = parts.length > 1 ? parts[1] : name;

    return SafeArea(
      bottom: false,
      child: RefreshIndicator(
        onRefresh: () async => setState(() => _tick++),
        // One column, built once. A ListView would drop the sections that scroll far out of view and
        // rebuild them on the way back: they would load again and change height, and the page would jump.
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 120),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(_greeting, style: T.caption.copyWith(fontSize: 16, fontWeight: FontWeight.w600)),
                      Text(firstName, style: T.display),
                    ],
                  ),
                ),
                RoundIconButton(icon: Icons.search_rounded, tooltip: tr('Найти врача или услугу'), onTap: () => widget.onBook()),
                const SizedBox(width: 8),
                NoticeBell(key: ValueKey('bell$_tick'), onOpenTab: widget.onOpenTab),
                const SizedBox(width: 8),
                RoundIconButton(icon: Icons.person_outline_rounded, tooltip: tr('Профиль'), onTap: () => widget.onOpenTab(3)),
              ],
            ),
            const SizedBox(height: 20),
            Loadable<List<Appointment>>(
              key: ValueKey('next$_tick'),
              compact: true,
              load: () async {
                final list = ((await api.get('/patient/appointments', query: {'scope': 'upcoming'})) as List)
                    .map((e) => Appointment.fromJson(Json.from(e as Map)))
                    .toList();
                // Every fresh look at the visits re-plans the phone's reminders: moved or cancelled visits drop theirs.
                if (app.remindersOn) Reminders.instance.schedule(list);
                return list;
              },
              builder: (context, list, reload) => list.isEmpty
                  ? _NoVisitCard(onBook: () => widget.onBook())
                  : _NextVisitCard(
                      a: list.first,
                      more: list.length - 1,
                      onTap: () async {
                        final changed = await showModalBottomSheet<bool>(
                          context: context,
                          isScrollControlled: true,
                          showDragHandle: true,
                          builder: (_) => AppointmentSheet(a: list.first),
                        );
                        if (changed == true) await reload();
                      },
                      onAll: () => widget.onOpenTab(1),
                    ),
            ),
            // The cards slide the page open smoothly when they arrive, instead of making it jump.
            AnimatedSize(
              duration: const Duration(milliseconds: 320),
              curve: Curves.easeOutCubic,
              alignment: Alignment.topCenter,
              child: Loadable<(List<FollowUp>, List<WaitEntry>)>(
                key: ValueKey('foryou$_tick'),
                compact: true,
                load: _loadForYou,
                builder: (context, data, reload) {
                  final (follow, waits) = data;
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      for (final w in waits.where((w) => w.isOffered)) ...[
                        const SizedBox(height: 14),
                        WaitCard(w: w, onBooked: widget.onBooked, onLeave: () => _leaveWaitlist(w, reload)),
                      ],
                      for (final f in follow) ...[
                        const SizedBox(height: 14),
                        FollowUpCard(
                          f: f,
                          onBooked: widget.onBooked,
                          onOtherTime: () => widget.onBook(
                            clinic: ClinicRef(id: f.clinicId, name: f.clinicName),
                            branch: Branch(f.branchId, f.branchName),
                            doctor: f.doctor,
                            service: f.service,
                            date: f.slotDate,
                          ),
                        ),
                      ],
                      for (final w in waits.where((w) => !w.isOffered)) ...[
                        const SizedBox(height: 10),
                        WaitCard(w: w, onBooked: widget.onBooked, onLeave: () => _leaveWaitlist(w, reload)),
                      ],
                    ],
                  );
                },
              ),
            ),
            AnimatedSize(
              duration: const Duration(milliseconds: 320),
              curve: Curves.easeOutCubic,
              alignment: Alignment.topCenter,
              child: Loadable<Appointment?>(
                key: ValueKey('rate$_tick'),
                compact: true,
                load: _loadToRate,
                builder: (context, a, reload) => a == null
                    ? const SizedBox(width: double.infinity)
                    : Padding(
                        padding: const EdgeInsets.only(top: 14),
                        child: ReviewPrompt(
                          a: a,
                          onRate: (stars) async {
                            if (await showReviewSheet(context, a, rating: stars)) await reload();
                          },
                        ),
                      ),
              ),
            ),
            const SizedBox(height: 14),
            Row(
              children: [
                Expanded(
                  child: _QuickAction(icon: Icons.add_rounded, label: tr('Записаться'), index: 0, onTap: () => widget.onBook()),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _QuickAction(icon: Icons.description_outlined, label: tr('Медкарта'), index: 1, onTap: () => widget.onOpenTab(2)),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _QuickAction(icon: Icons.history_rounded, label: tr('История'), index: 2, onTap: () => widget.onOpenTab(1)),
                ),
              ],
            ),
            AnimatedSize(
              duration: const Duration(milliseconds: 320),
              curve: Curves.easeOutCubic,
              alignment: Alignment.topCenter,
              child: Loadable<List<NewsItem>>(
                key: ValueKey('news$_tick'),
                compact: true,
                // Extra content: without news the home screen simply has no strip.
                load: () => loadNews(api, '/patient/news').catchError((_) => <NewsItem>[]),
                builder: (context, items, _) => NewsStrip(items: items),
              ),
            ),
            Loadable<_Place>(
              key: ValueKey('$_clinicId/$_branchId/$_tick'),
              compact: true,
              load: _loadPlace,
              builder: (context, p, _) => Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const SizedBox(height: 18),
                  GestureDetector(
                    onTap: () => _pickPlace(p),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                      decoration: BoxDecoration(color: Brand.surface, borderRadius: BorderRadius.circular(18)),
                      child: Row(
                        children: [
                          Icon(Icons.local_hospital_outlined, color: Brand.primaryInk, size: 22),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(p.clinic.name, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5)),
                                Text(p.branch.name, style: T.small),
                              ],
                            ),
                          ),
                          if (p.clinic.isDemo) const DemoBadge(),
                          const SizedBox(width: 6),
                          Icon(Icons.unfold_more_rounded, color: Brand.slate),
                        ],
                      ),
                    ),
                  ),
                  SectionHeader(
                    tr('Направления'),
                    action: tr('Все услуги'),
                    onAction: () => widget.onBook(clinic: p.clinic, branch: p.branch),
                  ),
                  Loadable<List<ServiceItem>>(
                    compact: true,
                    load: () async => ((await api.get('/clinics/${p.clinic.id}/branches/${p.branch.id}/services')) as List)
                        .map((e) => ServiceItem.fromJson(Json.from(e as Map)))
                        .toList(),
                    builder: (context, services, _) {
                      final cats = <String>[];
                      for (final s in services) {
                        if (!cats.contains(s.categoryName)) cats.add(s.categoryName);
                      }
                      if (cats.isEmpty) return Text(tr('Онлайн-запись в этом филиале пока закрыта.'), style: T.caption);
                      return SizedBox(
                        height: 142,
                        child: ListView.separated(
                          scrollDirection: Axis.horizontal,
                          clipBehavior: Clip.none,
                          itemCount: cats.length,
                          separatorBuilder: (_, _) => const SizedBox(width: 10),
                          itemBuilder: (_, i) => CategoryTile(
                            name: cats[i],
                            index: i,
                            onTap: () => widget.onBook(clinic: p.clinic, branch: p.branch, category: cats[i]),
                          ),
                        ),
                      );
                    },
                  ),
                  SectionHeader(tr('Врачи')),
                  Loadable<List<DoctorItem>>(
                    compact: true,
                    load: () async => ((await api.get('/clinics/${p.clinic.id}/branches/${p.branch.id}/doctors')) as List)
                        .map((e) => DoctorItem.fromJson(Json.from(e as Map)))
                        .toList(),
                    builder: (context, doctors, _) {
                      if (doctors.isEmpty) return Text(tr('Свободного времени у врачей сейчас нет.'), style: T.caption);
                      final positions = [
                        _all,
                        ...{for (final d in doctors) d.position}.where((p) => p.isNotEmpty),
                      ];
                      final shown = _filter == _all ? doctors : doctors.where((d) => d.position == _filter).toList();
                      return Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          SizedBox(
                            height: 44,
                            child: ListView.separated(
                              scrollDirection: Axis.horizontal,
                              itemCount: positions.length,
                              separatorBuilder: (_, _) => const SizedBox(width: 8),
                              itemBuilder: (_, i) => ChoiceChip(
                                label: Text(
                                  positions[i] == _all ? tr('Все') : tr(_chipLabel(positions[i])),
                                  style: TextStyle(fontWeight: FontWeight.w700, color: _filter == positions[i] ? Colors.white : Brand.graphite),
                                ),
                                selected: _filter == positions[i],
                                onSelected: (_) => setState(() => _filter = positions[i]),
                              ),
                            ),
                          ),
                          const SizedBox(height: 12),
                          for (final d in shown) ...[
                            DoctorCard(
                              d: d,
                              onBook: () => widget.onBook(clinic: p.clinic, branch: p.branch, doctor: d),
                            ),
                            const SizedBox(height: 12),
                          ],
                        ],
                      );
                    },
                  ),
                ],
              ),
            ),
          ]),
        ),
      ),
    );
  }
}

class _NextVisitCard extends StatelessWidget {
  const _NextVisitCard({required this.a, required this.more, required this.onTap, required this.onAll});

  final Appointment a;
  final int more;
  final VoidCallback onTap;
  final VoidCallback onAll;

  String get _when {
    final d = parseYmd(a.date);
    final now = DateTime.now();
    final days = DateTime(d.year, d.month, d.day).difference(DateTime(now.year, now.month, now.day)).inDays;
    if (days <= 0) return tr('сегодня');
    if (days == 1) return tr('завтра');
    return tr('через {0}', [plural(days, tr('день'), tr('дня'), tr('дней'))]);
  }

  @override
  Widget build(BuildContext context) {
    const white70 = TextStyle(color: Colors.white70, fontSize: 13.5, fontWeight: FontWeight.w600);
    return Panel(
      color: Brand.primary,
      radius: 28,
      onTap: onTap,
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text(tr('Ближайший приём'), style: white70),
              const Spacer(),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                decoration: BoxDecoration(color: Brand.coral, borderRadius: BorderRadius.circular(20)),
                child: Text(
                  _when,
                  style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w800),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Text(
            longDate(a.date),
            style: const TextStyle(color: Colors.white, fontSize: 15.5, fontWeight: FontWeight.w700),
          ),
          Row(
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: [
              Text(
                a.timeFrom,
                style: const TextStyle(color: Colors.white, fontSize: 44, fontWeight: FontWeight.w800, letterSpacing: -1.2, height: 1.15),
              ),
              const SizedBox(width: 8),
              Text(
                tr('до {0}', [a.timeTo]),
                style: const TextStyle(color: Colors.white70, fontSize: 15, fontWeight: FontWeight.w700),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Container(height: 1, color: Colors.white24),
          const SizedBox(height: 12),
          Row(
            children: [
              Avatar(name: a.doctorName, photo: a.doctorPhoto, size: 46, radius: 14, tint: Colors.white24, ink: Colors.white),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      shortFio(a.doctorName),
                      style: const TextStyle(color: Colors.white, fontSize: 15.5, fontWeight: FontWeight.w800),
                    ),
                    Text(a.serviceNames, maxLines: 1, overflow: TextOverflow.ellipsis, style: white70),
                    if (a.patient != null)
                      Text(tr('Для ребёнка: {0}', [a.patient!.firstName]), style: const TextStyle(color: Colors.white, fontSize: 13.5, fontWeight: FontWeight.w800)),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => showBranchSheet(context, clinicId: a.clinicId, clinicName: a.clinicName, branchId: a.branchId),
            child: Row(
              children: [
                const Icon(Icons.place_outlined, size: 16, color: Colors.white70),
                const SizedBox(width: 6),
                Expanded(
                  child: Text('${a.clinicName}, ${a.branchName}', maxLines: 1, overflow: TextOverflow.ellipsis, style: white70),
                ),
                const SizedBox(width: 6),
                Text(tr('Как добраться'), style: TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w800)),
                const Icon(Icons.chevron_right_rounded, color: Colors.white, size: 18),
              ],
            ),
          ),
          if (more > 0) ...[
            const SizedBox(height: 12),
            GestureDetector(
              onTap: onAll,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(14)),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      tr('Ещё {0}', [plural(more, tr('запись'), tr('записи'), tr('записей'))]),
                      style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 13),
                    ),
                    const SizedBox(width: 4),
                    const Icon(Icons.chevron_right_rounded, color: Colors.white, size: 18),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _NoVisitCard extends StatelessWidget {
  const _NoVisitCard({required this.onBook});

  final VoidCallback onBook;

  @override
  Widget build(BuildContext context) {
    return Panel(
      padding: const EdgeInsets.all(18),
      child: Row(
        children: [
          const TintIcon(Icons.event_available_rounded, size: 52, round: false),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(tr('Предстоящих записей нет'), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5)),
                const SizedBox(height: 2),
                Text(tr('Выберите врача ниже или найдите услугу.'), style: T.caption),
              ],
            ),
          ),
          IconButton.filled(
            onPressed: onBook,
            style: IconButton.styleFrom(backgroundColor: Brand.primary),
            icon: const Icon(Icons.add_rounded, color: Colors.white),
            tooltip: tr('Записаться'),
          ),
        ],
      ),
    );
  }
}

class _QuickAction extends StatelessWidget {
  const _QuickAction({required this.icon, required this.label, required this.index, required this.onTap});

  final IconData icon;
  final String label;
  final int index;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final (tint, ink) = tintAt(index);
    return Panel(
      onTap: onTap,
      radius: 20,
      padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 8),
      child: Column(
        children: [
          TintIcon(icon, tint: tint, color: ink, size: 42),
          const SizedBox(height: 8),
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
          ),
        ],
      ),
    );
  }
}
