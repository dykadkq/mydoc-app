import 'package:material_ui/material_ui.dart';

import '../api/models.dart';
import '../config.dart';
import '../state/app_state.dart';
import '../state/reminders.dart';
import 'faq_screen.dart';
import 'login_screen.dart';
import 'patient/children_screen.dart';
import 'patient/contacts_screen.dart';
import 'theme.dart';
import 'widgets.dart';
import 'package:mydoc_app/l10n/l10n.dart';

class ProfileTab extends StatelessWidget {
  const ProfileTab({super.key, this.asPage = false});

  Future<void> _setReminders(BuildContext context, AppState app, bool on) async {
    if (!on) {
      await app.setRemindersOn(false);
      await Reminders.instance.cancelAll();
      return;
    }
    if (!await Reminders.instance.requestPermission()) {
      if (context.mounted) showMessage(context, tr('Разрешите уведомления для MyDoc в настройках телефона.'), error: true);
      return;
    }
    await app.setRemindersOn(true);
    try {
      final list = ((await app.api.get('/patient/appointments', query: {'scope': 'upcoming'})) as List)
          .map((e) => Appointment.fromJson(Json.from(e as Map)))
          .toList();
      final n = await Reminders.instance.schedule(list);
      if (context.mounted) showMessage(context, n > 0 ? tr('Готово: напомним о ближайших приёмах.') : tr('Готово: напомним, когда запишетесь.'));
    } catch (_) {
      if (context.mounted) showMessage(context, tr('Напоминания включены. Запланируем их, когда загрузятся записи.'));
    }
  }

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
            if (!asPage) ...[Text(tr('Профиль'), style: T.display.copyWith(fontSize: 30)), const SizedBox(height: 16)],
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
                          color: s.isManager ? Brand.emeraldTint : (s.isDoctor ? Brand.coralTint : Brand.primaryTint),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(s.isManager ? tr('Руководитель') : (s.isDoctor ? tr('Врач') : tr('Пациент')),
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w800,
                              color: s.isManager ? Brand.emeraldInk : (s.isDoctor ? Brand.coralInk : Brand.primaryInk),
                            )),
                      ),
                      const SizedBox(width: 8),
                      Text('${me['phone'] ?? ''}', style: T.caption),
                    ]),
                  ]),
                ),
              ]),
            ),
            SectionHeader(s.isDoctor || s.isManager ? tr('Мои клиники') : tr('Клиники с моей карточкой')),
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
            if (!s.isDoctor && !s.isManager) const ChildrenSection(),
            if (!s.isDoctor && !s.isManager) ...[
              SectionHeader(tr('Уведомления')),
              Panel(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Column(children: [
                  SwitchListTile(
                    secondary: TintIcon(Icons.alarm_rounded, tint: Brand.amberTint, color: Brand.amberInk, size: 40, round: false),
                    title: Text(tr('Напоминать о приёме')),
                    subtitle: Text(tr('Накануне вечером и за 2 часа, прямо на телефоне')),
                    value: app.remindersOn,
                    onChanged: (on) => _setReminders(context, app, on),
                  ),
                  if (app.remindersOn)
                    ListTile(
                      leading: const TintIcon(Icons.notifications_active_outlined, size: 40, round: false),
                      title: Text(tr('Показать пример')),
                      subtitle: Text(tr('Так напоминание появится на экране')),
                      onTap: () => Reminders.instance.showSample(),
                    ),
                ]),
              ),
              SectionHeader(tr('Помощь')),
              Panel(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Column(children: [
                  ListTile(
                    leading: const TintIcon(Icons.map_outlined, size: 40, round: false),
                    title: Text(tr('Контакты и как добраться')),
                    subtitle: Text(tr('Адреса, часы работы, карта и маршрут')),
                    trailing: Icon(Icons.chevron_right_rounded, color: Brand.mist),
                    onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const ContactsScreen())),
                  ),
                  ListTile(
                    leading: TintIcon(Icons.help_outline_rounded, tint: Brand.emeraldTint, color: Brand.emeraldInk, size: 40, round: false),
                    title: Text(tr('Частые вопросы')),
                    subtitle: Text(tr('Запись, перенос, заключения, дети')),
                    trailing: Icon(Icons.chevron_right_rounded, color: Brand.mist),
                    onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const FaqScreen())),
                  ),
                ]),
              ),
            ],
            SectionHeader(tr('Режим')),
            Panel(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Column(children: [
                if (s.isDoctor && me['canSwitchToPatient'] == true)
                  ListTile(
                    leading: const TintIcon(Icons.swap_horiz_rounded, size: 40, round: false),
                    title: Text(tr('Перейти в режим пациента')),
                    subtitle: Text(tr('Ваши записи и медкарта как пациента')),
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
                    title: Text(tr('Войти как врач или руководитель')),
                    subtitle: Text(tr('Тот же вход: номер или почта и пароль')),
                    onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const LoginScreen())),
                  ),
                ListTile(
                  leading: TintIcon(Icons.logout_rounded, tint: Brand.coralTint, color: Brand.coralInk, size: 40, round: false),
                  title: Text(tr('Выйти'), style: TextStyle(color: Brand.coralInk)),
                  onTap: () async {
                    if (await confirm(context, title: tr('Выйти?'), text: tr('Для входа понадобится пароль или код.'), ok: tr('Выйти'))) {
                      await app.logout();
                    }
                  },
                ),
              ]),
            ),
            SectionHeader(tr('Оформление')),
            Panel(
              padding: const EdgeInsets.all(12),
              child: SizedBox(
                width: double.infinity,
                child: SegmentedButton<String>(
                  segments: [
                    ButtonSegment(value: 'system', label: Text(tr('Авто'))),
                    ButtonSegment(value: 'light', label: Text(tr('Светлая'))),
                    ButtonSegment(value: 'dark', label: Text(tr('Тёмная'))),
                  ],
                  selected: {app.themeMode},
                  showSelectedIcon: false,
                  onSelectionChanged: (v) => app.setThemeMode(v.first),
                ),
              ),
            ),
            SectionHeader(tr('Язык')),
            Panel(
              padding: const EdgeInsets.all(12),
              child: SizedBox(
                width: double.infinity,
                // Each language is named in itself, so it can be found whichever one is on.
                child: SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(value: 'ru', label: Text('Русский')),
                    ButtonSegment(value: 'kk', label: Text('Қазақша')),
                  ],
                  selected: {app.lang},
                  showSelectedIcon: false,
                  onSelectionChanged: (v) => app.setLang(v.first),
                ),
              ),
            ),
            const SizedBox(height: 24),
            Center(child: Text(tr('Шлюз: {0}', [AppConfig.gatewayUrl]), textAlign: TextAlign.center, style: TextStyle(fontSize: 11, color: Brand.mist))),
          ],
        );
      },
    );
    if (asPage) return Scaffold(appBar: AppBar(title: Text(tr('Профиль'))), body: body);
    return SafeArea(bottom: false, child: body);
  }
}
