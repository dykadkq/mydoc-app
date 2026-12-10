import 'package:material_ui/material_ui.dart';

import '../../api/api.dart';
import '../../api/models.dart';
import '../../state/app_state.dart';
import '../format.dart';
import '../motion.dart';
import '../theme.dart';
import '../widgets.dart';
import 'package:mydoc_app/l10n/l10n.dart';

/// Books a visit whose doctor, service, day and time are already known (a repeat visit, a freed slot):
/// one sheet to check and confirm. Returns true when booked.
Future<bool> quickBook(
  BuildContext context, {
  required String clinicId,
  required String clinicName,
  required int branchId,
  required DoctorItem doctor,
  required ServiceItem service,
  required String date,
  required String time,
  String? note,
}) async {
  final booked = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) => _QuickBookSheet(
      clinicId: clinicId,
      clinicName: clinicName,
      branchId: branchId,
      doctor: doctor,
      service: service,
      date: date,
      time: time,
      note: note,
    ),
  );
  return booked == true;
}

class _QuickBookSheet extends StatefulWidget {
  const _QuickBookSheet({
    required this.clinicId,
    required this.clinicName,
    required this.branchId,
    required this.doctor,
    required this.service,
    required this.date,
    required this.time,
    this.note,
  });

  final String clinicId;
  final String clinicName;
  final int branchId;
  final DoctorItem doctor;
  final ServiceItem service;
  final String date;
  final String time;
  final String? note;

  @override
  State<_QuickBookSheet> createState() => _QuickBookSheetState();
}

class _QuickBookSheetState extends State<_QuickBookSheet> {
  final _idemKey = Api.newIdempotencyKey();
  bool _busy = false;
  bool _done = false;

  Future<void> _book() async {
    setState(() => _busy = true);
    final app = AppScope.read(context);
    try {
      final r = Json.from(await app.api.post(
        '/patient/clinics/${widget.clinicId}/appointments',
        {'branchId': widget.branchId, 'serviceId': widget.service.id, 'doctorId': widget.doctor.id, 'date': widget.date, 'time': widget.time},
        {'Idempotency-Key': _idemKey},
      ) as Map);
      if (r['session'] != null) await app.replaceSession(r['session']);
      if (mounted) setState(() => _done = true);
    } catch (e) {
      if (!mounted) return;
      final taken = e is ApiException && e.status == 409;
      showMessage(context, taken ? tr('Это время только что заняли. Выберите другое.') : errorText(e), error: true);
      if (taken) Navigator.pop(context, false);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.doctor;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (_done) ...[
            Center(
              child: PopIn(
                child: Container(
                  width: 76,
                  height: 76,
                  decoration: BoxDecoration(color: Brand.emeraldTint, shape: BoxShape.circle),
                  child: const PopIn(delay: Duration(milliseconds: 180), child: Icon(Icons.check_rounded, size: 44, color: Brand.emerald)),
                ),
              ),
            ),
            const SizedBox(height: 14),
            Text(tr('Вы записаны'), textAlign: TextAlign.center, style: T.title),
            const SizedBox(height: 4),
            Text('${longDate(widget.date)}, ${widget.time}', textAlign: TextAlign.center, style: T.caption.copyWith(fontSize: 15)),
            const SizedBox(height: 6),
            Text(tr('Запись уже в журнале клиники, напоминание придёт в WhatsApp.'), textAlign: TextAlign.center, style: T.small),
            const SizedBox(height: 20),
            FilledButton(onPressed: () => Navigator.pop(context, true), child: Text(tr('Готово'))),
          ] else ...[
            Row(children: [
              Avatar(name: d.name, photo: d.photo, size: 60, radius: 18),
              const SizedBox(width: 14),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(shortFio(d.name), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17)),
                  if (d.position.isNotEmpty) Text(d.position, style: T.caption),
                ]),
              ),
            ]),
            const SizedBox(height: 18),
            Text(longDate(widget.date), style: T.caption.copyWith(fontSize: 15, fontWeight: FontWeight.w700)),
            Text(widget.time, style: T.display.copyWith(fontSize: 44, letterSpacing: -1.2, height: 1.1)),
            const SizedBox(height: 12),
            Panel(
              color: Brand.bg,
              padding: const EdgeInsets.all(14),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text(widget.service.name, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15))),
                  if (widget.service.price > 0) Text(money(widget.service.price), style: const TextStyle(fontWeight: FontWeight.w800)),
                ]),
                const SizedBox(height: 4),
                Text(widget.clinicName, style: T.small),
              ]),
            ),
            if (widget.note != null) ...[
              const SizedBox(height: 10),
              InfoBanner(text: widget.note!, icon: Icons.info_outline_rounded),
            ],
            const SizedBox(height: 18),
            FilledButton(
              onPressed: _busy ? null : _book,
              child: _busy
                  ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.6, color: Colors.white))
                  : Text(tr('Записаться на {0}', [widget.time])),
            ),
          ],
        ]),
      ),
    );
  }
}

/// Time chips: a tap opens the confirmation sheet.
class _TimeChips extends StatelessWidget {
  const _TimeChips({required this.times, required this.onPick, this.color = Brand.primary});

  final List<String> times;
  final ValueChanged<String> onPick;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Wrap(spacing: 8, runSpacing: 8, children: [
      for (final t in times)
        Material(
          color: color.withValues(alpha: 0.1),
          borderRadius: BorderRadius.circular(14),
          child: InkWell(
            borderRadius: BorderRadius.circular(14),
            onTap: () => onPick(t),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
              child: Text(t, style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: Color.lerp(color, Brand.graphite, 0.35))),
            ),
          ),
        ),
    ]);
  }
}

/// "The doctor recommends a repeat visit": free times of that day right on the card.
class FollowUpCard extends StatelessWidget {
  const FollowUpCard({super.key, required this.f, required this.onBooked, required this.onOtherTime});

  final FollowUp f;
  final VoidCallback onBooked;
  final VoidCallback onOtherTime;

  @override
  Widget build(BuildContext context) {
    final moved = f.slotDate != f.recommendedDate;
    final String lead;
    if (f.overdue) {
      lead = tr('Срок повторного приёма был {0}. Ближайшее свободное время, {1}:', [dayMonth(f.recommendedDate), relativeDay(f.slotDate).toLowerCase()]);
    } else if (moved) {
      lead = tr('На {0} мест нет. Ближайшее время, {1}:', [dayMonth(f.recommendedDate), relativeDay(f.slotDate).toLowerCase()]);
    } else {
      lead = tr('Врач советует прийти {0}. Свободно:', [relativeDay(f.recommendedDate).toLowerCase()]);
    }
    return Panel(
      radius: 24,
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 14),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          TintIcon(Icons.event_repeat_rounded, tint: Brand.emeraldTint, color: Brand.emeraldInk, size: 34),
          const SizedBox(width: 10),
          Expanded(child: Text(tr('Повторный приём'), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5))),
          Text(tr('после {0}', [dayMonth(f.visitDate)]), style: T.small),
        ]),
        const SizedBox(height: 14),
        Row(children: [
          Avatar(name: f.doctorName, photo: f.doctorPhoto, size: 52, radius: 16),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(shortFio(f.doctorName), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5)),
              Text(f.serviceName, maxLines: 1, overflow: TextOverflow.ellipsis, style: T.caption),
            ]),
          ),
        ]),
        const SizedBox(height: 12),
        if (f.times.isEmpty)
          Text(tr('Свободного времени в ближайшие дни нет.'), style: T.caption)
        else ...[
          Text(lead, style: T.caption),
          const SizedBox(height: 10),
          _TimeChips(
            times: f.times,
            color: Brand.emerald,
            onPick: (t) async {
              final ok = await quickBook(
                context,
                clinicId: f.clinicId,
                clinicName: f.clinicName,
                branchId: f.branchId,
                doctor: f.doctor,
                service: f.service,
                date: f.slotDate,
                time: t,
                note: tr('Повторный приём по рекомендации врача после визита {0}.', [dayMonth(f.visitDate)]),
              );
              if (ok) onBooked();
            },
          ),
        ],
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton(
            onPressed: onOtherTime,
            style: TextButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 4), foregroundColor: Brand.emeraldInk),
            child: Text(tr('Другой день или время')),
          ),
        ),
      ]),
    );
  }
}

/// A waiting-list request: an offer (time has freed up) or a quiet "still waiting" line.
class WaitCard extends StatelessWidget {
  const WaitCard({super.key, required this.w, required this.onBooked, required this.onLeave});

  final WaitEntry w;
  final VoidCallback onBooked;
  final VoidCallback onLeave;

  DoctorItem get _doctor => DoctorItem(id: w.doctorId, name: w.doctorName, position: w.doctorPosition, photo: w.doctorPhoto, price: w.price);
  ServiceItem get _service => ServiceItem(
        id: w.serviceId,
        name: w.serviceName,
        categoryName: '',
        price: w.price ?? 0,
        priceFrom: w.price ?? 0,
        priceTo: w.price ?? 0,
        durationMin: w.durationMin ?? 0,
      );

  @override
  Widget build(BuildContext context) {
    if (!w.isOffered) {
      return Panel(
        radius: 20,
        padding: const EdgeInsets.fromLTRB(14, 12, 6, 12),
        child: Row(children: [
          Avatar(name: w.doctorName, photo: w.doctorPhoto, size: 44, radius: 14),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(tr('Ждём отмену: {0}', [dayMonth(w.date)]), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5)),
              Text('${shortFio(w.doctorName)}, ${w.serviceName}', maxLines: 1, overflow: TextOverflow.ellipsis, style: T.small),
            ]),
          ),
          IconButton(onPressed: onLeave, tooltip: tr('Выйти из листа ожидания'), icon: Icon(Icons.close_rounded, color: Brand.mist)),
        ]),
      );
    }
    return Container(
      decoration: BoxDecoration(
        color: Brand.surface,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: Brand.coral, width: 1.6),
        boxShadow: [BoxShadow(color: Brand.coral.withValues(alpha: 0.18), blurRadius: 22, offset: const Offset(0, 8))],
      ),
      padding: const EdgeInsets.fromLTRB(16, 14, 8, 14),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          PulseRing(
            color: Brand.coral,
            size: 34,
            child: TintIcon(Icons.notifications_active_rounded, tint: Brand.coralTint, color: Brand.coralInk, size: 34),
          ),
          const SizedBox(width: 10),
          Expanded(child: Text(tr('Освободилось время, {0}', [relativeDay(w.date).toLowerCase()]), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5))),
          IconButton(onPressed: onLeave, tooltip: tr('Выйти из листа ожидания'), icon: Icon(Icons.close_rounded, color: Brand.mist)),
        ]),
        const SizedBox(height: 8),
        Padding(
          padding: const EdgeInsets.only(right: 8),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Avatar(name: w.doctorName, photo: w.doctorPhoto, size: 52, radius: 16),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(shortFio(w.doctorName), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5)),
                  Text(w.serviceName, maxLines: 1, overflow: TextOverflow.ellipsis, style: T.caption),
                ]),
              ),
            ]),
            const SizedBox(height: 12),
            _TimeChips(
              times: w.times,
              color: Brand.coral,
              onPick: (t) async {
                final ok = await quickBook(
                  context,
                  clinicId: w.clinicId,
                  clinicName: w.clinicName,
                  branchId: w.branchId,
                  doctor: _doctor,
                  service: _service,
                  date: w.date,
                  time: t,
                  note: tr('Кто-то отменил запись. Время достанется тому, кто подтвердит первым.'),
                );
                if (ok) onBooked();
              },
            ),
            const SizedBox(height: 10),
            Text(tr('Окно получит тот, кто запишется первым.'), style: T.small),
          ]),
        ),
      ]),
    );
  }
}
