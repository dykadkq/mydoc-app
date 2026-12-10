import 'package:material_ui/material_ui.dart';

import '../../api/models.dart';
import '../../state/app_state.dart';
import '../format.dart';
import '../theme.dart';
import '../visit_view.dart';
import '../widgets.dart';
import 'protocol_screen.dart';
import 'package:mydoc_app/l10n/l10n.dart';

class PatientCardScreen extends StatefulWidget {
  const PatientCardScreen({super.key, required this.clinicId, required this.patientId, this.appointment});

  final String clinicId;
  final int patientId;

  /// The visit the doctor came from: protocols are written for it.
  final Appointment? appointment;

  @override
  State<PatientCardScreen> createState() => _PatientCardScreenState();
}

class _PatientCardScreenState extends State<PatientCardScreen> {
  int _tick = 0;
  bool _saved = false;
  String _tab = 'visits';

  Future<void> _writeProtocol(PatientCard card) async {
    final ok = await Navigator.push<bool>(
      context,
      MaterialPageRoute(builder: (_) => ProtocolScreen(clinicId: widget.clinicId, appointment: widget.appointment!, patientName: card.patient.fio)),
    );
    if (ok == true) {
      setState(() {
        _saved = true;
        _tick++;
        _tab = 'visits';
      });
    }
  }

  String _dob(String ymdStr) {
    final d = parseYmd(ymdStr);
    return '${d.day.toString().padLeft(2, '0')}.${d.month.toString().padLeft(2, '0')}.${d.year}';
  }

  @override
  Widget build(BuildContext context) {
    final api = AppScope.read(context).api;
    final a = widget.appointment;
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) Navigator.pop(context, _saved);
      },
      child: Scaffold(
        appBar: AppBar(title: Text(tr('Карточка пациента'))),
        body: Loadable<PatientCard>(
          key: ValueKey(_tick),
          load: () async => PatientCard.fromJson(Json.from(await api.get('/doctor/clinics/${widget.clinicId}/patients/${widget.patientId}') as Map)),
          loadingText: tr('Открываем карточку…'),
          builder: (context, card, reload) {
            final p = card.patient;
            final hasProtocol = a != null && card.visits.any((v) => v.appointmentId == a.id);
            return RefreshIndicator(
              onRefresh: reload,
              child: ListView(
                padding: const EdgeInsets.fromLTRB(20, 4, 20, 32),
                children: [
                  Panel(
                    padding: const EdgeInsets.all(18),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        Avatar(name: p.fio, size: 64, radius: 22),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(p.fio, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, height: 1.25)),
                            const SizedBox(height: 4),
                            Text(
                              [
                                if (p.age != null) plural(p.age!, tr('год'), tr('года'), tr('лет')),
                                if (p.sex != null) p.sex == 'm' ? tr('муж.') : tr('жен.'),
                              ].join(', '),
                              style: T.caption,
                            ),
                          ]),
                        ),
                      ]),
                      const SizedBox(height: 14),
                      Wrap(spacing: 8, runSpacing: 8, children: [
                        if (p.iin != null) _Fact(icon: Icons.badge_outlined, text: tr('ИИН {0}', [p.iin])),
                        if (p.dob != null) _Fact(icon: Icons.cake_outlined, text: _dob(p.dob!)),
                        if (p.phone != null) _Fact(icon: Icons.phone_outlined, text: prettyPhone(p.phone!)),
                      ]),
                    ]),
                  ),
                  if (a != null && !a.isCancelled) ...[
                    const SizedBox(height: 14),
                    Panel(
                      color: Brand.primary,
                      radius: 26,
                      padding: const EdgeInsets.all(18),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(tr('Текущий приём'), style: TextStyle(color: Colors.white70, fontWeight: FontWeight.w700, fontSize: 13.5)),
                        const SizedBox(height: 6),
                        Text('${relativeDay(a.date)}, ${a.timeFrom}–${a.timeTo}', style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800)),
                        Text(a.serviceNames, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600)),
                        const SizedBox(height: 14),
                        FilledButton.icon(
                          onPressed: () => _writeProtocol(card),
                          style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: Brand.primaryDeep, minimumSize: const Size.fromHeight(50)),
                          icon: Icon(hasProtocol ? Icons.edit_note_rounded : Icons.note_add_outlined),
                          label: Text(hasProtocol ? tr('Обновить протокол') : tr('Заполнить протокол')),
                        ),
                      ]),
                    ),
                  ],
                  const SizedBox(height: 18),
                  SegmentedButton<String>(
                    segments: [
                      ButtonSegment(value: 'visits', label: Text(tr('Протоколы {0}', [card.visits.length]))),
                      ButtonSegment(value: 'appointments', label: Text(tr('Обращения {0}', [card.appointments.length]))),
                    ],
                    selected: {_tab},
                    showSelectedIcon: false,
                    onSelectionChanged: (s) => setState(() => _tab = s.first),
                  ),
                  const SizedBox(height: 14),
                  if (_tab == 'visits') ...[
                    if (card.visits.isEmpty) EmptyState(icon: Icons.description_outlined, title: tr('Протоколов пока нет')),
                    for (final v in card.visits) ...[
                      VisitCard(v: v, onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => VisitScreen(v: v)))),
                      const SizedBox(height: 12),
                    ],
                    InfoBanner(text: tr('Анализы, документы и снимки УЗИ появятся в карточке, когда MyDoc откроет для них методы API.')),
                  ] else
                    Panel(
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      child: Column(children: [
                        for (var i = 0; i < card.appointments.length; i++) ...[
                          if (i > 0) const Divider(indent: 16, endIndent: 16),
                          ListTile(
                            title: Text(card.appointments[i].serviceNames),
                            subtitle: Text('${dayMonth(card.appointments[i].date)} ${parseYmd(card.appointments[i].date).year}, ${card.appointments[i].timeFrom}\n${card.appointments[i].doctorName}'),
                            isThreeLine: true,
                            trailing: StatusChip(status: card.appointments[i].status, label: card.appointments[i].statusLabel),
                          ),
                        ],
                      ]),
                    ),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}

class _Fact extends StatelessWidget {
  const _Fact({required this.icon, required this.text});

  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
      decoration: BoxDecoration(color: Brand.bg, borderRadius: BorderRadius.circular(12)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(icon, size: 16, color: Brand.primaryInk),
        const SizedBox(width: 6),
        Text(text, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13, fontFeatures: [FontFeature.tabularFigures()])),
      ]),
    );
  }
}
