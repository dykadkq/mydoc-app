import 'package:material_ui/material_ui.dart';

import '../../api/models.dart';
import '../profile_tab.dart';
import '../widgets.dart';
import 'appointments_tab.dart';
import 'booking_flow.dart';
import 'home_tab.dart';
import 'medcard_tab.dart';
import 'package:mydoc_app/l10n/l10n.dart';

class PatientShell extends StatefulWidget {
  const PatientShell({super.key});

  @override
  State<PatientShell> createState() => _PatientShellState();
}

class _PatientShellState extends State<PatientShell> with SingleTickerProviderStateMixin {
  int _tab = 0;
  late final _fadeController = AnimationController(vsync: this, duration: const Duration(milliseconds: 220), value: 1);
  late final _fade = CurvedAnimation(parent: _fadeController, curve: Curves.easeOut);

  void _open(int i) {
    if (i == _tab) return;
    setState(() => _tab = i);
    // "Reduce motion" in the phone settings: switch at once.
    if (!MediaQuery.disableAnimationsOf(context)) _fadeController.forward(from: 0.35);
  }

  @override
  void dispose() {
    _fadeController.dispose();
    super.dispose();
  }

  /// Bumped after a booking so lists on other tabs reload.
  int _tick = 0;

  Future<void> book({ClinicRef? clinic, Branch? branch, DoctorItem? doctor, String? category, ServiceItem? service, String? date}) async {
    final booked = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => BookingFlow(clinic: clinic, branch: branch, doctor: doctor, category: category, service: service, date: date),
      ),
    );
    if (booked == true && mounted) setState(() => _tick++);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      extendBody: true,
      // Tabs stay alive (no reloading when you come back); the one you open fades in softly.
      body: FadeTransition(
        opacity: _fade,
        child: IndexedStack(
        index: _tab,
        children: [
          HomeTab(
            key: ValueKey('home$_tick'),
            onBook: book,
            onOpenTab: _open,
            onBooked: () => setState(() => _tick++),
          ),
          AppointmentsTab(key: ValueKey('appts$_tick'), onBook: () => book()),
          const MedcardTab(),
          const ProfileTab(),
        ],
        ),
      ),
      bottomNavigationBar: PillNavBar(
        index: _tab,
        onTap: _open,
        items: [
          NavItem(Icons.home_rounded, tr('Главная')),
          NavItem(Icons.event_note_rounded, tr('Записи')),
          NavItem(Icons.folder_shared_outlined, tr('Медкарта')),
          NavItem(Icons.person_outline_rounded, tr('Профиль')),
        ],
      ),
    );
  }
}
