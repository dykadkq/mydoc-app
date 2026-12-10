import 'package:material_ui/material_ui.dart';

import '../../api/models.dart';
import '../format.dart';
import '../theme.dart';
import '../widgets.dart';

class AppointmentCard extends StatelessWidget {
  const AppointmentCard({super.key, required this.a, this.onTap});

  final Appointment a;
  final VoidCallback? onTap;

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
            decoration: BoxDecoration(color: active ? Brand.turquoiseTint : Brand.surfaceAlt, borderRadius: BorderRadius.circular(16)),
            child: Column(children: [
              Text('${d.day}', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, height: 1.1, color: active ? Brand.turquoiseInk : Brand.slate)),
              Text(dayMonth(a.date).split(' ').last.substring(0, 3), style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: active ? Brand.turquoiseInk : Brand.slate)),
              Text(weekdayShort(a.date), style: const TextStyle(fontSize: 11.5, color: Brand.mist, fontWeight: FontWeight.w600)),
            ]),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Text(a.timeFrom, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17)),
                Text(' – ${a.timeTo}', style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5, color: Brand.slate)),
                const Spacer(),
                StatusChip(status: a.status, label: a.statusLabel),
              ]),
              const SizedBox(height: 6),
              Text(a.serviceNames, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
              const SizedBox(height: 2),
              Text(a.doctorName, style: T.caption),
              const SizedBox(height: 8),
              Row(children: [
                const Icon(Icons.place_outlined, size: 15, color: Brand.mist),
                const SizedBox(width: 4),
                Expanded(child: Text('${a.clinicName}, ${a.branchName}', maxLines: 1, overflow: TextOverflow.ellipsis, style: T.small)),
              ]),
              if (a.total > 0) ...[
                const SizedBox(height: 4),
                Text(money(a.total), style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
              ],
            ]),
          ),
        ]),
      ),
    );
  }
}
