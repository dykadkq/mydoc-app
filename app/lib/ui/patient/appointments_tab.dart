import 'package:material_ui/material_ui.dart';

import '../../api/models.dart';
import '../../state/app_state.dart';
import '../format.dart';
import '../reviews.dart';
import '../theme.dart';
import '../widgets.dart';
import 'appointment_card.dart';
import 'booking_flow.dart';
import 'contacts_screen.dart';
import 'package:mydoc_app/l10n/l10n.dart';

class AppointmentsTab extends StatefulWidget {
  const AppointmentsTab({super.key, required this.onBook});

  final Future<void> Function() onBook;

  @override
  State<AppointmentsTab> createState() => _AppointmentsTabState();
}

class _AppointmentsTabState extends State<AppointmentsTab> {
  String _scope = 'upcoming';
  int _tick = 0;

  Future<List<Appointment>> _load() async {
    final api = AppScope.read(context).api;
    final data = await api.get('/patient/appointments', query: {'scope': _scope}) as List;
    return data.map((e) => Appointment.fromJson(Json.from(e as Map))).toList();
  }

  void _refresh() => setState(() => _tick++);

  Future<void> _open(Appointment a) async {
    final changed = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => AppointmentSheet(a: a),
    );
    if (changed == true) _refresh();
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      bottom: false,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
            child: Row(children: [
              Expanded(child: Text(tr('Мои записи'), style: T.display.copyWith(fontSize: 30))),
              RoundIconButton(
                icon: Icons.add_rounded,
                tooltip: tr('Записаться'),
                onTap: () async {
                  await widget.onBook();
                  _refresh();
                },
              ),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 8),
            child: SizedBox(
              width: double.infinity,
              child: SegmentedButton<String>(
                segments: [
                  ButtonSegment(value: 'upcoming', label: Text(tr('Предстоящие'))),
                  ButtonSegment(value: 'past', label: Text(tr('История'))),
                ],
                selected: {_scope},
                showSelectedIcon: false,
                onSelectionChanged: (s) => setState(() => _scope = s.first),
              ),
            ),
          ),
          Expanded(
            child: Loadable<List<Appointment>>(
              key: ValueKey('$_scope$_tick'),
              load: _load,
              loadingText: tr('Загружаем записи из клиник…'),
              builder: (context, list, reload) {
                if (list.isEmpty) {
                  return RefreshIndicator(
                    onRefresh: reload,
                    child: ListView(children: [
                      EmptyState(
                        icon: _scope == 'upcoming' ? Icons.event_available_rounded : Icons.history_rounded,
                        title: _scope == 'upcoming' ? tr('Предстоящих записей нет') : tr('История пока пуста'),
                        subtitle: _scope == 'upcoming' ? tr('Выберите врача и удобное время, это займёт минуту.') : tr('Здесь появятся прошедшие и отменённые визиты.'),
                        action: _scope == 'upcoming'
                            ? SizedBox(
                                width: 220,
                                child: FilledButton(
                                  onPressed: () async {
                                    await widget.onBook();
                                    _refresh();
                                  },
                                  child: Text(tr('Записаться')),
                                ),
                              )
                            : null,
                      ),
                    ]),
                  );
                }
                return RefreshIndicator(
                  onRefresh: reload,
                  child: ListView.separated(
                    padding: const EdgeInsets.fromLTRB(20, 8, 20, 120),
                    itemCount: list.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 12),
                    itemBuilder: (_, i) => AppointmentCard(
                      a: list[i],
                      onTap: () => _open(list[i]),
                      onRate: _scope == 'past'
                          ? (stars) async {
                              if (await showReviewSheet(context, list[i], rating: stars)) _refresh();
                            }
                          : null,
                    ),
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

class AppointmentSheet extends StatefulWidget {
  const AppointmentSheet({super.key, required this.a});

  final Appointment a;

  @override
  State<AppointmentSheet> createState() => _AppointmentSheetState();
}

class _AppointmentSheetState extends State<AppointmentSheet> {
  bool _busy = false;

  Future<void> _cancel() async {
    final a = widget.a;
    final ok = await confirm(
      context,
      title: tr('Отменить запись?'),
      text: tr('{0}, {1}: {2}.\nВремя освободится для других пациентов.', [relativeDay(a.date), a.timeFrom, a.serviceNames]),
      ok: tr('Отменить'),
      danger: true,
    );
    if (!ok || !mounted) return;
    setState(() => _busy = true);
    try {
      await AppScope.read(context).api.delete('/patient/clinics/${a.clinicId}/appointments/${a.id}');
      if (!mounted) return;
      showMessage(context, tr('Запись отменена'));
      Navigator.pop(context, true);
    } catch (e) {
      if (mounted) showMessage(context, errorText(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _move() async {
    final moved = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => BookingFlow(move: widget.a)));
    if (moved == true && mounted) Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) {
    final a = widget.a;
    Widget row(IconData icon, String title, String value) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 7),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            TintIcon(icon, size: 40, round: false),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: T.small),
                Text(value, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, height: 1.3)),
              ]),
            ),
          ]),
        );
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(child: Text(a.serviceNames, style: T.title.copyWith(fontSize: 21))),
            const SizedBox(width: 8),
            StatusChip(status: a.status, label: a.statusLabel),
          ]),
          const SizedBox(height: 10),
          row(Icons.event_outlined, tr('Когда'), '${longDate(a.date)}, ${a.timeFrom}–${a.timeTo}'),
          row(Icons.person_outline_rounded, tr('Врач'), a.doctorName),
          row(Icons.place_outlined, tr('Где'), '${a.clinicName}, ${a.branchName}'),
          if (!a.isPast && !a.isCancelled)
            Padding(
              padding: const EdgeInsets.only(left: 52),
              child: TextButton.icon(
                onPressed: () => showBranchSheet(context, clinicId: a.clinicId, clinicName: a.clinicName, branchId: a.branchId),
                icon: const Icon(Icons.directions_rounded, size: 20),
                label: Text(tr('Как добраться')),
                style: TextButton.styleFrom(padding: EdgeInsets.zero, visualDensity: VisualDensity.compact),
              ),
            ),
          if (a.total > 0) row(Icons.payments_outlined, tr('Стоимость'), money(a.total)),
          const SizedBox(height: 14),
          if (a.canChange) ...[
            FilledButton.icon(onPressed: _busy ? null : _move, icon: const Icon(Icons.schedule_rounded), label: Text(tr('Перенести'))),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: _busy ? null : _cancel,
              style: OutlinedButton.styleFrom(foregroundColor: Brand.coralInk),
              child: _busy ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : Text(tr('Отменить запись')),
            ),
          ] else if (!a.isPast && !a.isCancelled)
            InfoBanner(
              text: tr('Перенести или отменить запись в приложении можно не позднее чем за 2 часа до приёма. Позвоните в клинику.'),
              tint: Brand.amberTint,
              ink: Brand.amberInk,
            ),
        ]),
      ),
    );
  }
}
