import 'package:material_ui/material_ui.dart';

import '../../api/models.dart';
import '../format.dart';
import '../reviews.dart';
import '../theme.dart';
import '../widgets.dart';
import 'package:mydoc_app/l10n/l10n.dart';

class AppointmentCard extends StatelessWidget {
  const AppointmentCard({super.key, required this.a, this.onTap, this.onRate});

  final Appointment a;
  final VoidCallback? onTap;

  /// Set in the history: an attended visit shows the patient's stars or asks to rate it.
  final ValueChanged<int>? onRate;

  @override
  Widget build(BuildContext context) {
    final d = parseYmd(a.date);
    final active = !a.isPast && !a.isCancelled;
    return Opacity(
      opacity: a.isCancelled ? 0.62 : 1,
      child: Panel(
        onTap: onTap,
        padding: const EdgeInsets.all(14),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(
            width: 60,
            padding: const EdgeInsets.symmetric(vertical: 10),
            decoration: BoxDecoration(color: active ? Brand.primaryTint : Brand.surfaceAlt, borderRadius: BorderRadius.circular(16)),
            child: Column(children: [
              Text('${d.day}', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, height: 1.1, color: active ? Brand.primaryInk : Brand.slate)),
              Text(dayMonth(a.date).split(' ').last.substring(0, 3), style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: active ? Brand.primaryInk : Brand.slate)),
              Text(weekdayShort(a.date), style: TextStyle(fontSize: 11.5, color: Brand.mist, fontWeight: FontWeight.w600)),
            ]),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Text(a.timeFrom, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17)),
                Text(' – ${a.timeTo}', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5, color: Brand.slate)),
                const Spacer(),
                StatusChip(status: a.status, label: a.statusLabel),
              ]),
              const SizedBox(height: 6),
              Text(a.serviceNames, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
              const SizedBox(height: 2),
              Text(a.doctorName, style: T.caption),
              if (a.patient != null) ...[
                const SizedBox(height: 6),
                Row(children: [
                  Icon(Icons.child_care_rounded, size: 16, color: Brand.primaryInk),
                  const SizedBox(width: 4),
                  Text(
                    a.patient!.age == null ? a.patient!.firstName : '${a.patient!.firstName}, ${plural(a.patient!.age!, tr('год'), tr('года'), tr('лет'))}',
                    style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: Brand.primaryInk),
                  ),
                ]),
              ],
              const SizedBox(height: 8),
              Row(children: [
                Icon(Icons.place_outlined, size: 15, color: Brand.mist),
                const SizedBox(width: 4),
                Expanded(child: Text('${a.clinicName}, ${a.branchName}', maxLines: 1, overflow: TextOverflow.ellipsis, style: T.small)),
              ]),
              if (a.total > 0) ...[
                const SizedBox(height: 4),
                Text(money(a.total), style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
              ],
              if (onRate != null && (a.canReview || a.review != null)) ReviewStrip(a: a, onRate: onRate!),
            ]),
          ),
        ]),
      ),
    );
  }
}
