import 'package:material_ui/material_ui.dart';

import '../../api/api.dart';
import '../../api/models.dart';
import '../../state/app_state.dart';
import '../format.dart';
import '../news.dart';
import '../reviews.dart';
import '../theme.dart';
import '../visit_view.dart';
import '../widgets.dart';
import 'package:mydoc_app/l10n/l10n.dart';

enum NoticeKind { visitSoon, slotFreed, conclusion, rate, followUp, news }

/// One line of the notification centre. Built on the phone from the patient's own data, so it needs
/// no extra storage on the server; the id is stable, which lets the bell count only unseen notices.
class Notice {
  Notice({required this.id, required this.kind, required this.when, required this.title, required this.text, this.visit, this.appointment, this.news});

  final String id;
  final NoticeKind kind;

  /// The day the notice is about, for ordering (newest and nearest first).
  final String when;
  final String title;
  final String text;
  final Visit? visit;
  final Appointment? appointment;
  final NewsItem? news;
}

/// Gathers what the patient should know now. Each part fails quietly: notices are extras.
Future<List<Notice>> loadNotices(Api api) async {
  Future<List<X>> list<X>(String path, X Function(Json) parse, [Map<String, String?>? query]) async {
    try {
      return ((await api.get(path, query: query)) as List).map((e) => parse(Json.from(e as Map))).toList();
    } catch (_) {
      return <X>[];
    }
  }

  final r = await Future.wait([
    list('/patient/appointments', Appointment.fromJson, {'scope': 'upcoming'}),
    list('/patient/appointments', Appointment.fromJson, {'scope': 'past'}),
    list('/patient/visits', Visit.fromJson),
    list('/patient/waitlist', WaitEntry.fromJson),
    list('/patient/followups', FollowUp.fromJson),
    list('/patient/news', NewsItem.fromJson),
  ]);
  final upcoming = r[0] as List<Appointment>;
  final past = r[1] as List<Appointment>;
  final visits = r[2] as List<Visit>;
  final waits = r[3] as List<WaitEntry>;
  final follow = r[4] as List<FollowUp>;
  final news = r[5] as List<NewsItem>;

  final today = todayYmd();
  final tomorrow = ymd(DateTime.now().add(const Duration(days: 1)));
  final fortnight = ymd(DateTime.now().subtract(const Duration(days: 14)));
  final week = ymd(DateTime.now().subtract(const Duration(days: 7)));
  final out = <Notice>[
    for (final a in upcoming.where((a) => a.date == today || a.date == tomorrow))
      Notice(
        id: 'soon:${a.clinicId}:${a.id}:${a.date == today ? 'today' : 'tomorrow'}',
        kind: NoticeKind.visitSoon,
        when: a.date,
        title: tr('{0} в {1} приём', [a.date == today ? tr('Сегодня') : tr('Завтра'), a.timeFrom]),
        text: '${shortFio(a.doctorName)}, ${a.serviceNames}. ${a.clinicName}, ${a.branchName}.',
        appointment: a,
      ),
    for (final w in waits.where((w) => w.isOffered))
      Notice(
        id: 'slot:${w.id}:${w.times.join(',')}',
        kind: NoticeKind.slotFreed,
        when: today,
        title: tr('Освободилось время'),
        text: tr('{0}, {1}: {2}. Запишитесь, пока окно свободно.', [shortFio(w.doctorName), dayMonth(w.date), w.times.take(3).join(', ')]),
      ),
    for (final v in visits.where((v) => v.date.compareTo(fortnight) >= 0))
      Notice(
        id: 'conclusion:${v.clinicId}:${v.id}',
        kind: NoticeKind.conclusion,
        when: v.date,
        title: tr('Готово заключение врача'),
        text: tr('{0}, {1}. Его можно открыть и отправить PDF-файлом.', [shortFio(v.doctorName), dayMonth(v.date)]),
        visit: v,
      ),
    for (final a in past.where((a) => a.canReview && a.review == null && a.date.compareTo(fortnight) >= 0))
      Notice(
        id: 'rate:${a.clinicId}:${a.id}',
        kind: NoticeKind.rate,
        when: a.date,
        title: tr('Оцените приём'),
        text: tr('Как прошёл приём у врача {0} {1}?', [shortFio(a.doctorName), dayMonth(a.date)]),
        appointment: a,
      ),
    for (final n in news.where((n) => n.day.compareTo(week) >= 0))
      Notice(id: 'news:${n.id}', kind: NoticeKind.news, when: n.day, title: n.title, text: '${n.clinicName}, ${dayMonth(n.day)}', news: n),
    for (final f in follow)
      Notice(
        id: 'follow:${f.id}',
        kind: NoticeKind.followUp,
        when: f.visitDate,
        title: f.overdue ? tr('Пора на повторный приём') : tr('Врач советует повторный приём'),
        text: '${shortFio(f.doctorName)}: ${f.serviceName}, ${f.overdue ? tr('срок прошёл') : tr('около {0}', [dayMonth(f.recommendedDate)])}.',
      ),
  ];
  // Today's and tomorrow's visits and freed slots on top, the rest newest first.
  int rank(Notice n) => switch (n.kind) { NoticeKind.visitSoon => 0, NoticeKind.slotFreed => 1, _ => 2 };
  out.sort((a, b) => rank(a) != rank(b) ? rank(a) - rank(b) : b.when.compareTo(a.when));
  return out;
}

/// The bell on the home screen with the number of unseen notices.
class NoticeBell extends StatefulWidget {
  const NoticeBell({super.key, required this.onOpenTab});

  final ValueChanged<int> onOpenTab;

  @override
  State<NoticeBell> createState() => _NoticeBellState();
}

class _NoticeBellState extends State<NoticeBell> {
  late Future<List<Notice>> _notices = loadNotices(AppScope.read(context).api);

  Future<void> _open() async {
    await Navigator.push(context, MaterialPageRoute(builder: (_) => NotificationsScreen(onOpenTab: widget.onOpenTab)));
    if (mounted) setState(() => _notices = loadNotices(AppScope.read(context).api));
  }

  @override
  Widget build(BuildContext context) {
    final seen = AppScope.of(context).seenNotices;
    return FutureBuilder<List<Notice>>(
      future: _notices,
      builder: (context, snap) {
        final unseen = (snap.data ?? const <Notice>[]).where((n) => !seen.contains(n.id)).length;
        return Semantics(
          label: unseen > 0 ? tr('Уведомления: новых {0}', [unseen]) : tr('Уведомления'),
          button: true,
          excludeSemantics: true,
          child: Stack(clipBehavior: Clip.none, children: [
            RoundIconButton(icon: Icons.notifications_none_rounded, tooltip: tr('Уведомления'), onTap: _open),
            if (unseen > 0)
              Positioned(
                right: -2,
                top: -2,
                child: Container(
                  constraints: const BoxConstraints(minWidth: 20),
                  height: 20,
                  padding: const EdgeInsets.symmetric(horizontal: 5),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: Brand.coral, borderRadius: BorderRadius.circular(10), border: Border.all(color: Brand.bg, width: 2)),
                  child: Text(unseen > 9 ? '9+' : '$unseen', style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w800)),
                ),
              ),
          ]),
        );
      },
    );
  }
}

class NotificationsScreen extends StatelessWidget {
  const NotificationsScreen({super.key, required this.onOpenTab});

  final ValueChanged<int> onOpenTab;

  static (IconData, Color, Color) _look(NoticeKind k) => switch (k) {
        NoticeKind.visitSoon => (Icons.event_available_rounded, Brand.primaryTint, Brand.primaryInk),
        NoticeKind.slotFreed => (Icons.notifications_active_outlined, Brand.coralTint, Brand.coralInk),
        NoticeKind.conclusion => (Icons.description_outlined, Brand.emeraldTint, Brand.emeraldInk),
        NoticeKind.rate => (Icons.star_outline_rounded, Brand.amberTint, Brand.amberInk),
        NoticeKind.followUp => (Icons.event_repeat_rounded, Brand.primaryTint, Brand.primaryInk),
        NoticeKind.news => (Icons.campaign_outlined, Brand.surfaceAlt, Brand.slate),
      };

  Future<void> _tap(BuildContext context, Notice n) async {
    final app = AppScope.read(context);
    switch (n.kind) {
      case NoticeKind.conclusion:
        await Navigator.push(context, MaterialPageRoute(builder: (_) => VisitScreen(v: n.visit!, patientName: app.session?.name ?? '', demo: n.visit!.demo)));
      case NoticeKind.rate:
        await showReviewSheet(context, n.appointment!);
      case NoticeKind.visitSoon:
        Navigator.pop(context);
        onOpenTab(1);
      case NoticeKind.news:
        showNewsSheet(context, n.news!);
      case NoticeKind.slotFreed || NoticeKind.followUp:
        Navigator.pop(context);
        onOpenTab(0);
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(tr('Уведомления'))),
      body: Loadable<List<Notice>>(
        loadingText: tr('Собираем новости по вашим записям…'),
        load: () async {
          final list = await loadNotices(app.api);
          // Opening the list counts as seeing it; the new ones keep their dot until the next visit here.
          final fresh = list.where((n) => !app.seenNotices.contains(n.id)).map((n) => n.id).toSet();
          await app.markNoticesSeen(list.map((n) => n.id));
          return [for (final n in list) (n, fresh.contains(n.id))].map((e) => e.$2 ? _Fresh(e.$1) : e.$1).toList();
        },
        builder: (context, list, reload) {
          if (list.isEmpty) {
            return EmptyState(
              icon: Icons.notifications_none_rounded,
              title: tr('Новых уведомлений нет'),
              subtitle: tr('Здесь появятся напоминания о приёме, свободные окна и готовые заключения.'),
            );
          }
          return RefreshIndicator(
            onRefresh: reload,
            child: ListView.separated(
              padding: const EdgeInsets.fromLTRB(20, 4, 20, 32),
              itemCount: list.length,
              separatorBuilder: (_, _) => const SizedBox(height: 10),
              itemBuilder: (context, i) {
                final n = list[i];
                final (icon, tint, ink) = _look(n.kind);
                return Panel(
                  onTap: () => _tap(context, n),
                  padding: const EdgeInsets.all(14),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    TintIcon(icon, tint: tint, color: ink, size: 44, round: false),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          Expanded(child: Text(n.title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5))),
                          if (n is _Fresh) Container(width: 9, height: 9, decoration: BoxDecoration(color: Brand.coral, shape: BoxShape.circle)),
                        ]),
                        const SizedBox(height: 3),
                        Text(n.text, style: T.caption.copyWith(fontSize: 14)),
                      ]),
                    ),
                  ]),
                );
              },
            ),
          );
        },
      ),
    );
  }
}

/// A notice that was new when the list opened: it keeps a dot for this visit.
class _Fresh extends Notice {
  _Fresh(Notice n) : super(id: n.id, kind: n.kind, when: n.when, title: n.title, text: n.text, visit: n.visit, appointment: n.appointment, news: n.news);
}
