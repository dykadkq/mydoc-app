import 'package:material_ui/material_ui.dart';

import '../../api/api.dart';
import '../../api/models.dart';
import '../../state/app_state.dart';
import '../format.dart';
import '../theme.dart';
import '../visit_view.dart';
import '../widgets.dart';
import 'appointment_card.dart';
import 'booking_flow.dart';
import 'package:mydoc_app/l10n/l10n.dart';

String childAge(Child c) => c.age == null ? '' : plural(c.age!, tr('год'), tr('года'), tr('лет'));

/// Profile: the children whose cards carry this phone. Loaded once: the profile redraws often (theme, settings).
class ChildrenSection extends StatefulWidget {
  const ChildrenSection({super.key});

  @override
  State<ChildrenSection> createState() => _ChildrenSectionState();
}

class _ChildrenSectionState extends State<ChildrenSection> {
  late Future<List<Child>> _kids = _load();

  Future<List<Child>> _load() async {
    try {
      return ((await AppScope.read(context).api.get('/patient/children')) as List).map((e) => Child.fromJson(Json.from(e as Map))).toList();
    } catch (_) {
      return const <Child>[];
    }
  }

  Future<void> _open(Child k) async {
    await Navigator.push(context, MaterialPageRoute(builder: (_) => ChildScreen(child: k)));
    // The access may have changed on the child's screen.
    if (mounted) setState(() => _kids = _load());
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<Child>>(
      future: _kids,
      builder: (context, snap) {
        final kids = snap.data ?? const <Child>[];
        if (kids.isEmpty) return const SizedBox.shrink();
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SectionHeader(tr('Дети')),
          Panel(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Column(children: [
              for (final k in kids)
                ListTile(
                  leading: TintIcon(Icons.child_care_rounded, tint: Brand.coralTint, color: Brand.coralInk, size: 40, round: false),
                  title: Text(k.firstName),
                  subtitle: Text('${childAge(k)}, ${k.clinicName}'),
                  trailing: _AccessChip(access: k.access),
                  onTap: () => _open(k),
                ),
            ]),
          ),
        ]);
      },
    );
  }
}

class _AccessChip extends StatelessWidget {
  const _AccessChip({required this.access});

  final String access;

  @override
  Widget build(BuildContext context) {
    final (label, tint, ink) = switch (access) {
      'confirmed' => (tr('медкарта открыта'), Brand.emeraldTint, Brand.emeraldInk),
      'pending' => (tr('на проверке'), Brand.amberTint, Brand.amberInk),
      'rejected' => (tr('отклонено'), Brand.coralTint, Brand.coralInk),
      _ => (tr('запись'), Brand.primaryTint, Brand.primaryInk),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
      decoration: BoxDecoration(color: tint, borderRadius: BorderRadius.circular(12)),
      child: Text(label, style: TextStyle(color: ink, fontSize: 12, fontWeight: FontWeight.w800)),
    );
  }
}

/// A child: book a visit for them, see their visits and, once the clinic confirms the parent, their records.
class ChildScreen extends StatefulWidget {
  const ChildScreen({super.key, required this.child});

  final Child child;

  @override
  State<ChildScreen> createState() => _ChildScreenState();
}

class _ChildScreenState extends State<ChildScreen> {
  late String _access = widget.child.access;
  int _tick = 0;
  bool _busy = false;

  Child get _c => widget.child;

  Future<void> _book() async {
    final booked = await Navigator.push<bool>(context, MaterialPageRoute(builder: (_) => BookingFlow(forChild: _c)));
    if (booked == true && mounted) setState(() => _tick++);
  }

  Future<void> _request() async {
    setState(() => _busy = true);
    try {
      final r = Json.from(await AppScope.read(context).api.post('/patient/children/${_c.clinicId}/${_c.id}/access') as Map);
      if (!mounted) return;
      setState(() => _access = '${r['access']}');
      showMessage(context, tr('Заявка отправлена. Возьмите в регистратуру свидетельство о рождении.'));
    } catch (e) {
      if (mounted) showMessage(context, errorText(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.read(context);
    return Scaffold(
      appBar: AppBar(title: Text(_c.firstName)),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, 32),
        children: [
          Panel(
            color: Brand.primary,
            radius: 26,
            padding: const EdgeInsets.all(18),
            child: Row(children: [
              Container(
                width: 52,
                height: 52,
                decoration: BoxDecoration(color: Colors.white24, borderRadius: BorderRadius.circular(16)),
                child: const Icon(Icons.child_care_rounded, color: Colors.white, size: 30),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(_c.name, style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w800)),
                  Text('${childAge(_c)}, ${_c.clinicName}', style: const TextStyle(color: Colors.white70, fontWeight: FontWeight.w600)),
                ]),
              ),
            ]),
          ),
          const SizedBox(height: 12),
          FilledButton.icon(onPressed: _book, icon: const Icon(Icons.add_rounded), label: Text(tr('Записать {0} к врачу', [_c.firstName]))),
          const SizedBox(height: 6),
          Text(tr('Напоминания о приёме придут вам: в WhatsApp от клиники и на этот телефон.'), textAlign: TextAlign.center, style: T.small),
          SectionHeader(tr('Записи')),
          Loadable<List<Appointment>>(
            key: ValueKey('kid$_tick'),
            compact: true,
            load: () async => ((await app.api.get('/patient/appointments', query: {'scope': 'upcoming'})) as List)
                .map((e) => Appointment.fromJson(Json.from(e as Map)))
                .where((a) => a.patient?.id == _c.id && a.clinicId == _c.clinicId)
                .toList(),
            builder: (context, list, _) => list.isEmpty
                ? Text(tr('Предстоящих записей нет.'), style: T.caption)
                : Column(children: [
                    for (final a in list) ...[AppointmentCard(a: a), const SizedBox(height: 10)],
                  ]),
          ),
          SectionHeader(tr('Медкарта')),
          if (_access == 'confirmed')
            Loadable<List<Visit>>(
              compact: true,
              load: () async => ((await app.api.get('/patient/children/${_c.clinicId}/${_c.id}/visits')) as List)
                  .map((e) => Visit.fromJson(Json.from(e as Map)))
                  .toList(),
              builder: (context, visits, _) => visits.isEmpty
                  ? Text(tr('Заключений пока нет.'), style: T.caption)
                  : Column(children: [
                      for (final v in visits) ...[
                        VisitCard(
                          v: v,
                          onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => VisitScreen(v: v, patientName: _c.name, demo: v.demo))),
                        ),
                        const SizedBox(height: 12),
                      ],
                    ]),
            )
          else
            _AccessCard(access: _access, busy: _busy, onRequest: _request),
        ],
      ),
    );
  }
}

class _AccessCard extends StatelessWidget {
  const _AccessCard({required this.access, required this.busy, required this.onRequest});

  final String access;
  final bool busy;
  final VoidCallback onRequest;

  @override
  Widget build(BuildContext context) {
    final pending = access == 'pending';
    return Panel(
      padding: const EdgeInsets.all(18),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          TintIcon(pending ? Icons.hourglass_top_rounded : Icons.lock_outline_rounded, tint: Brand.amberTint, color: Brand.amberInk, size: 44, round: false),
          const SizedBox(width: 12),
          Expanded(
            child: Text(
              pending ? tr('Заявка на проверке') : (access == 'rejected' ? tr('Клиника не подтвердила заявку') : tr('Медкарта закрыта')),
              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
            ),
          ),
        ]),
        const SizedBox(height: 10),
        Text(
          pending
              ? tr('Покажите в регистратуре свидетельство о рождении. Как только клиника подтвердит, что вы законный представитель, заключения появятся здесь.')
              : access == 'rejected'
                  ? tr('Уточните в регистратуре, каких документов не хватило, и отправьте заявку ещё раз.')
                  : tr('Записать ребёнка можно уже сейчас. Заключения врачей откроются, когда клиника подтвердит, что вы законный представитель: так данные ребёнка не увидит посторонний.'),
          style: T.body.copyWith(color: Brand.slate),
        ),
        if (!pending) ...[
          const SizedBox(height: 14),
          OutlinedButton(
            onPressed: busy ? null : onRequest,
            child: busy
                ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                : Text(access == 'rejected' ? tr('Отправить ещё раз') : tr('Запросить доступ к медкарте')),
          ),
        ],
      ]),
    );
  }
}

/// Owner: parents asking to open their children's records.
class GuardiansScreen extends StatefulWidget {
  const GuardiansScreen({super.key, required this.clinicId, required this.clinicName});

  final String clinicId;
  final String clinicName;

  @override
  State<GuardiansScreen> createState() => _GuardiansScreenState();
}

class _GuardiansScreenState extends State<GuardiansScreen> {
  int _tick = 0;

  Api get _api => AppScope.read(context).api;

  Future<void> _decide(GuardianRequest r, bool confirm) async {
    if (!confirm && !await _askReject(r)) return;
    try {
      await _api.post('/manager/clinics/${widget.clinicId}/guardians/${r.id}', {'decision': confirm ? 'confirm' : 'reject'});
      if (!mounted) return;
      setState(() => _tick++);
      showMessage(context, confirm ? tr('Подтверждено: родителю открыта медкарта ребёнка.') : tr('Заявка отклонена.'));
    } catch (e) {
      if (mounted) showMessage(context, errorText(e), error: true);
    }
  }

  Future<bool> _askReject(GuardianRequest r) => confirm(context, title: tr('Отклонить заявку?'), text: tr('{0} не увидит медкарту ребёнка.', [r.parentName]), ok: tr('Отклонить'), danger: true);

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('Представители детей'))),
      body: Loadable<List<GuardianRequest>>(
        key: ValueKey(_tick),
        loadingText: tr('Загружаем заявки…'),
        load: () async => ((await _api.get('/manager/clinics/${widget.clinicId}/guardians')) as List)
            .map((e) => GuardianRequest.fromJson(Json.from(e as Map)))
            .toList(),
        builder: (context, list, reload) => RefreshIndicator(
          onRefresh: reload,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 4, 20, 32),
            children: [
              InfoBanner(
                text: tr('Родитель видит медкарту ребёнка только после вашего подтверждения. Подтверждайте, когда регистратура проверила свидетельство о рождении.'),
                icon: Icons.verified_user_outlined,
              ),
              const SizedBox(height: 12),
              if (list.isEmpty)
                EmptyState(icon: Icons.family_restroom_rounded, title: tr('Заявок нет'), subtitle: tr('Родители отправляют их из профиля ребёнка в приложении.')),
              for (final r in list) ...[
                Panel(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Row(children: [
                      Expanded(
                        child: Text(
                          r.childAge == null ? r.childName : '${r.childName}, ${plural(r.childAge!, tr('год'), tr('года'), tr('лет'))}',
                          style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5),
                        ),
                      ),
                      if (r.status != 'pending')
                        Text(r.status == 'confirmed' ? tr('подтверждено') : tr('отклонено'),
                            style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: r.status == 'confirmed' ? Brand.emeraldInk : Brand.coralInk)),
                    ]),
                    const SizedBox(height: 4),
                    Text(tr('Родитель: {0}, {1}', [r.parentName, r.parentPhone]), style: T.caption),
                    Text(tr('Заявка от {0}', [dayMonth(ymd(r.requestedAt))]), style: T.small),
                    if (r.status == 'pending') ...[
                      const SizedBox(height: 12),
                      Row(children: [
                        Expanded(child: FilledButton(onPressed: () => _decide(r, true), child: Text(tr('Подтвердить')))),
                        const SizedBox(width: 8),
                        Expanded(
                          child: OutlinedButton(
                            onPressed: () => _decide(r, false),
                            style: OutlinedButton.styleFrom(foregroundColor: Brand.coralInk, minimumSize: const Size.fromHeight(56)),
                            child: Text(tr('Отклонить')),
                          ),
                        ),
                      ]),
                    ],
                  ]),
                ),
                const SizedBox(height: 10),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
