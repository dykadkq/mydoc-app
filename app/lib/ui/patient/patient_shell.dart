import 'package:material_ui/material_ui.dart';

import '../../api/models.dart';
import '../profile_tab.dart';
import '../widgets.dart';
import 'appointments_tab.dart';
import 'booking_flow.dart';
import 'home_tab.dart';
import 'medcard_tab.dart';

class PatientShell extends StatefulWidget {
  const PatientShell({super.key});

  @override
  State<PatientShell> createState() => _PatientShellState();
}

class _PatientShellState extends State<PatientShell> {
  int _tab = 0;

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
      body: IndexedStack(
        index: _tab,
        children: [
          HomeTab(
            key: ValueKey('home$_tick'),
            onBook: book,
            onOpenTab: (i) => setState(() => _tab = i),
            onBooked: () => setState(() => _tick++),
          ),
          AppointmentsTab(key: ValueKey('appts$_tick'), onBook: () => book()),
          const MedcardTab(),
          const ProfileTab(),
        ],
      ),
      bottomNavigationBar: PillNavBar(
        index: _tab,
        onTap: (i) => setState(() => _tab = i),
        items: const [
          NavItem(Icons.home_rounded, 'Главная'),
          NavItem(Icons.event_note_rounded, 'Записи'),
          NavItem(Icons.folder_shared_outlined, 'Медкарта'),
          NavItem(Icons.person_outline_rounded, 'Профиль'),
        ],
      ),
    );
  }
}
