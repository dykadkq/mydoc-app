import 'package:material_ui/material_ui.dart';

import '../api/models.dart';
import '../config.dart';
import '../state/app_state.dart';
import 'login_screen.dart';
import 'theme.dart';
import 'widgets.dart';

class ProfileTab extends StatelessWidget {
  const ProfileTab({super.key, this.asPage = false});

  /// Opened on top of another screen (doctor mode) rather than as a tab.
  final bool asPage;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final s = app.session!;
    final body = Loadable<Json>(
      load: () async => Json.from(await app.api.get('/me') as Map),
      builder: (context, me, _) {
        final clinics = (me['clinics'] as List? ?? const []).map((e) => ClinicRef.fromJson(Json.from(e as Map))).toList();
        return ListView(
          padding: EdgeInsets.fromLTRB(20, asPage ? 4 : 12, 20, 120),
          children: [
            if (!asPage) ...[Text('Профиль', style: T.display.copyWith(fontSize: 30)), const SizedBox(height: 16)],
            Panel(
              padding: const EdgeInsets.all(18),
              child: Row(children: [
                Avatar(name: s.name, size: 64, radius: 22),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(s.name, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, height: 1.25)),
                    const SizedBox(height: 4),
                    Row(children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: s.isManager ? Brand.emeraldTint : (s.isDoctor ? Brand.coralTint : Brand.turquoiseTint),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(s.isManager ? 'Руководитель' : (s.isDoctor ? 'Врач' : 'Пациент'),
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w800,
                              color: s.isManager ? Brand.emeraldInk : (s.isDoctor ? Brand.coralInk : Brand.turquoiseInk),
                            )),
                      ),
                      const SizedBox(width: 8),
                      Text('${me['phone'] ?? ''}', style: T.caption),
                    ]),
                  ]),
                ),
              ]),
            ),
            SectionHeader(s.isDoctor || s.isManager ? 'Мои клиники' : 'Клиники с моей карточкой'),
            Panel(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Column(children: [
                for (var i = 0; i < clinics.length; i++)
                  ListTile(
                    leading: const TintIcon(Icons.local_hospital_outlined, size: 40, round: false),
                    title: Text(clinics[i].name),
                    trailing: clinics[i].isDemo
                        ? const DemoBadge()
                        : Text('MyDoc', style: TextStyle(color: Brand.emeraldInk, fontSize: 12, fontWeight: FontWeight.w800)),
                  ),
              ]),
            ),
            const SectionHeader('Режим'),
            Panel(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Column(children: [
                if (s.isDoctor && me['canSwitchToPatient'] == true)
                  ListTile(
                    leading: const TintIcon(Icons.swap_horiz_rounded, size: 40, round: false),
                    title: const Text('Перейти в режим пациента'),
                    subtitle: const Text('Ваши записи и медкарта как пациента'),
                    onTap: () async {
                      try {
                        await app.switchToPatient();
                      } catch (e) {
                        if (context.mounted) showMessage(context, errorText(e), error: true);
                      }
                    },
                  ),
                if (!s.isDoctor && !s.isManager)
                  ListTile(
                    leading: TintIcon(Icons.medical_services_outlined, tint: Brand.coralTint, color: Brand.coralInk, size: 40, round: false),
                    title: const Text('Войти как врач или руководитель'),
                    subtitle: const Text('Тот же вход: номер или почта и пароль'),
                    onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const LoginScreen())),
                  ),
                ListTile(
                  leading: TintIcon(Icons.logout_rounded, tint: Brand.coralTint, color: Brand.coralInk, size: 40, round: false),
                  title: Text('Выйти', style: TextStyle(color: Brand.coralInk)),
                  onTap: () async {
                    if (await confirm(context, title: 'Выйти?', text: 'Для входа понадобится пароль или код.', ok: 'Выйти')) {
                      await app.logout();
                    }
                  },
                ),
              ]),
            ),
            const SectionHeader('Оформление'),
            Panel(
              padding: const EdgeInsets.all(12),
              child: SizedBox(
                width: double.infinity,
                child: SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(value: 'system', label: Text('Авто')),
                    ButtonSegment(value: 'light', label: Text('Светлая')),
                    ButtonSegment(value: 'dark', label: Text('Тёмная')),
                  ],
                  selected: {app.themeMode},
                  showSelectedIcon: false,
                  onSelectionChanged: (v) => app.setThemeMode(v.first),
                ),
              ),
            ),
            const SizedBox(height: 24),
            Center(child: Text('Шлюз: ${AppConfig.gatewayUrl}', textAlign: TextAlign.center, style: TextStyle(fontSize: 11, color: Brand.mist))),
          ],
        );
      },
    );
    if (asPage) return Scaffold(appBar: AppBar(title: const Text('Профиль')), body: body);
    return SafeArea(bottom: false, child: body);
  }
}
