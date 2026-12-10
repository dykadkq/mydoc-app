import 'package:material_ui/material_ui.dart';

import '../../api/models.dart';
import '../../state/app_state.dart';
import '../format.dart';
import '../profile_tab.dart';
import '../theme.dart';
import '../widgets.dart';
import 'patient_card_screen.dart';
import 'package:mydoc_app/l10n/l10n.dart';

class DoctorShell extends StatelessWidget {
  const DoctorShell({super.key});

  @override
  Widget build(BuildContext context) {
    final api = AppScope.read(context).api;
    return Scaffold(
      body: Loadable<List<DoctorClinic>>(
        load: () async => ((await api.get('/doctor/clinics')) as List).map((e) => DoctorClinic.fromJson(Json.from(e as Map))).toList(),
        loadingText: tr('Проверяем доступ к клиникам…'),
        builder: (context, clinics, _) => clinics.isEmpty
            ? EmptyState(icon: Icons.lock_outline_rounded, title: tr('Нет доступа ни к одной клинике'))
            : ScheduleScreen(clinics: clinics),
      ),
    );
  }
}

class ScheduleScreen extends StatefulWidget {
  const ScheduleScreen({super.key, required this.clinics});

  final List<DoctorClinic> clinics;

  @override
  State<ScheduleScreen> createState() => _ScheduleScreenState();
}

class _ScheduleScreenState extends State<ScheduleScreen> {
  late DoctorClinic _clinic = widget.clinics.first;
  Branch? _branch;
  String _date = todayYmd();
  int _tick = 0;

  late final List<String> _days = List.generate(21, (i) => ymd(DateTime.now().add(Duration(days: i - 5))));

  Future<Schedule> _load() async {
    final api = AppScope.read(context).api;
    final r = await api.get('/doctor/clinics/${_clinic.id}/schedule', query: {'date': _date, 'branchId': _branch == null ? null : '${_branch!.id}'});
    return Schedule.fromJson(Json.from(r as Map));
  }

  Future<void> _pickPlace() async {
    final picked = await showModalBottomSheet<(DoctorClinic, Branch?)>(
      context: context,
      showDragHandle: true,
      builder: (c) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
          children: [
            Text(tr('Клиника и филиал'), style: T.title.copyWith(fontSize: 20)),
            const SizedBox(height: 8),
            for (final cl in widget.clinics) ...[
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const TintIcon(Icons.local_hospital_outlined, size: 40, round: false),
                title: Text(cl.name),
                subtitle: Text(tr('Все филиалы')),
                trailing: cl.id == _clinic.id && _branch == null ? const Icon(Icons.check_circle_rounded, color: Brand.primary) : null,
                onTap: () => Navigator.pop(c, (cl, null)),
              ),
              if (cl.branches.length > 1)
                for (final b in cl.branches)
                  ListTile(
                    contentPadding: const EdgeInsets.only(left: 56),
                    title: Text(b.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                    trailing: cl.id == _clinic.id && _branch?.id == b.id ? const Icon(Icons.check_circle_rounded, color: Brand.primary) : null,
                    onTap: () => Navigator.pop(c, (cl, b)),
                  ),
            ],
          ],
        ),
      ),
    );
    if (picked != null) {
      setState(() {
        _clinic = picked.$1;
        _branch = picked.$2;
      });
    }
  }

  Future<void> _openPatient(Appointment a) async {
    final saved = await Navigator.push<bool>(
      context,
      MaterialPageRoute(builder: (_) => PatientCardScreen(clinicId: _clinic.id, patientId: a.patient!.id, appointment: a)),
    );
    if (saved == true) setState(() => _tick++);
  }

  @override
  Widget build(BuildContext context) {
    final name = AppScope.of(context).session?.name ?? '';
    return SafeArea(
      bottom: false,
      child: Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(shortFio(name), style: T.caption.copyWith(fontSize: 15, fontWeight: FontWeight.w600)),
                Text(tr('Расписание'), style: T.display.copyWith(fontSize: 30)),
              ]),
            ),
            RoundIconButton(
              icon: Icons.person_outline_rounded,
              tooltip: tr('Профиль'),
              onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const ProfileTab(asPage: true))),
            ),
          ]),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 14),
          child: GestureDetector(
            onTap: _pickPlace,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: BoxDecoration(color: Brand.surface, borderRadius: BorderRadius.circular(18)),
              child: Row(children: [
                Icon(Icons.local_hospital_outlined, color: Brand.primaryInk),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(_branch == null ? _clinic.name : '${_clinic.name}, ${_branch!.name}',
                      maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5)),
                ),
                if (_clinic.mode == 'demo') const DemoBadge(),
                const SizedBox(width: 6),
                Icon(Icons.unfold_more_rounded, color: Brand.slate),
              ]),
            ),
          ),
        ),
        DateStrip(days: _days, selected: _date, initialIndex: 4, onPick: (d) => setState(() => _date = d)),
        Expanded(
          child: Loadable<Schedule>(
            key: ValueKey('${_clinic.id}-${_branch?.id}-$_date-$_tick'),
            load: _load,
            loadingText: tr('Загружаем расписание…'),
            builder: (context, s, reload) {
              final active = s.appointments.where((a) => !a.isCancelled).toList();
              return RefreshIndicator(
                onRefresh: reload,
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(20, 16, 20, 32),
                  children: [
                    Row(children: [
                      Expanded(child: _Stat(value: '${active.length}', label: plural(active.length, tr('пациент'), tr('пациента'), tr('пациентов')).split(' ').last, index: 0)),
                      const SizedBox(width: 10),
                      Expanded(
                        child: _Stat(
                          value: s.workHours.isEmpty ? tr('выходной') : s.workHours.first.replaceAllMapped(RegExp(r'(^|–)0'), (m) => m[1]!),
                          label: tr('часы приёма'),
                          index: 1,
                          small: true,
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: _Stat(value: '${active.where((a) => a.status == 'confirmed' || a.status == 'prepaid').length}', label: tr('подтвердили'), index: 2),
                      ),
                    ]),
                    const SizedBox(height: 18),
                    Text('${relativeDay(_date)}, ${longDate(_date)}', style: T.heading),
                    const SizedBox(height: 12),
                    if (s.appointments.isEmpty)
                      EmptyState(icon: Icons.free_breakfast_outlined, title: tr('Записей нет'), subtitle: tr('Новые записи появятся здесь сами.'))
                    else
                      for (final a in s.appointments) _ScheduleRow(a: a, onTap: a.patient == null ? null : () => _openPatient(a)),
                  ],
                ),
              );
            },
          ),
        ),
      ]),
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.value, required this.label, required this.index, this.small = false});

  final String value;
  final String label;
  final int index;
  final bool small;

  @override
  Widget build(BuildContext context) {
    final (tint, ink) = switch (index) {
      0 => (Brand.primaryTint, Brand.primaryInk),
      1 => (Brand.surface, Brand.graphite),
      _ => (Brand.emeraldTint, Brand.emeraldInk),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
      decoration: BoxDecoration(color: tint, borderRadius: BorderRadius.circular(18)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        // Long values such as "10:00–18:00" shrink to fit the tile instead of being cut off.
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text(value, maxLines: 1, softWrap: false, style: TextStyle(fontSize: small ? 15 : 22, fontWeight: FontWeight.w800, color: ink, height: 1.3)),
        ),
        Text(label, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: ink.withValues(alpha: 0.8))),
      ]),
    );
  }
}

class _ScheduleRow extends StatelessWidget {
  const _ScheduleRow({required this.a, this.onTap});

  final Appointment a;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = a.patient;
    final now = DateTime.now();
    final hhmm = '${now.hour.toString().padLeft(2, '0')}:${now.minute.toString().padLeft(2, '0')}';
    final isNow = a.date == todayYmd() && a.timeFrom.compareTo(hhmm) <= 0 && a.timeTo.compareTo(hhmm) > 0 && !a.isCancelled;
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Opacity(
        opacity: a.isCancelled ? 0.55 : 1,
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(
            width: 56,
            child: Padding(
              padding: const EdgeInsets.only(top: 16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(a.timeFrom, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                Text(a.timeTo, style: TextStyle(color: Brand.mist, fontSize: 12.5, fontWeight: FontWeight.w600)),
                if (isNow) ...[
                  const SizedBox(height: 6),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    decoration: BoxDecoration(color: Brand.coral, borderRadius: BorderRadius.circular(8)),
                    child: Text(tr('сейчас'), style: TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w800)),
                  ),
                ],
              ]),
            ),
          ),
          Expanded(
            child: Panel(
              onTap: onTap,
              padding: const EdgeInsets.all(14),
              child: Row(children: [
                Avatar(name: p?.fio ?? '?', size: 46, radius: 16),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(p == null ? tr('Пациент') : shortFio(p.fio), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5)),
                    const SizedBox(height: 2),
                    Text(
                      [if (p?.age != null) plural(p!.age!, tr('год'), tr('года'), tr('лет')), a.serviceNames].join(', '),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: T.caption,
                    ),
                    const SizedBox(height: 6),
                    StatusChip(status: a.status, label: a.statusLabel),
                  ]),
                ),
                Icon(Icons.chevron_right_rounded, color: Brand.mist),
              ]),
            ),
          ),
        ]),
      ),
    );
  }
}
