import 'package:material_ui/material_ui.dart';

import '../../api/models.dart';
import '../../state/app_state.dart';
import '../theme.dart';
import '../visit_view.dart';
import '../widgets.dart';
import 'package:mydoc_app/l10n/l10n.dart';

class MedcardTab extends StatelessWidget {
  const MedcardTab({super.key});

  @override
  Widget build(BuildContext context) {
    final app = AppScope.read(context);
    final api = app.api;
    final session = app.session;
    return SafeArea(
      bottom: false,
      child: Loadable<List<Visit>>(
        load: () async => ((await api.get('/patient/visits')) as List).map((e) => Visit.fromJson(Json.from(e as Map))).toList(),
        loadingText: tr('Загружаем заключения врачей…'),
        builder: (context, visits, reload) => RefreshIndicator(
          onRefresh: reload,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 120),
            children: [
              Text(tr('Медкарта'), style: T.display.copyWith(fontSize: 30)),
              const SizedBox(height: 4),
              Text(tr('Заключения и протоколы из всех клиник'), style: T.caption.copyWith(fontSize: 14.5)),
              SectionHeader(tr('Приёмы и протоколы')),
              if (visits.isEmpty)
                EmptyState(icon: Icons.description_outlined, title: tr('Заключений пока нет'), subtitle: tr('После приёма здесь появится протокол врача.'))
              else
                for (final v in visits) ...[
                  VisitCard(
                    v: v,
                    onTap: () => Navigator.push(
                      context,
                      MaterialPageRoute(builder: (_) => VisitScreen(v: v, patientName: session?.name ?? '', demo: v.demo)),
                    ),
                  ),
                  const SizedBox(height: 12),
                ],
              SectionHeader(tr('Скоро в медкарте')),
              Panel(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Column(children: [
                  _Soon(icon: Icons.biotech_outlined, title: tr('Анализы'), text: tr('Результаты лаборатории с файлами')),
                  _Soon(icon: Icons.folder_open_outlined, title: tr('Документы'), text: tr('Договоры, согласия, справки')),
                  _Soon(icon: Icons.video_library_outlined, title: tr('Фото и видео УЗИ'), text: tr('Снимки к приёму и протоколу')),
                  _Soon(icon: Icons.card_giftcard_outlined, title: tr('Бонусы и платежи'), text: tr('Отдельно по каждой клинике')),
                ]),
              ),
              const SizedBox(height: 12),
              InfoBanner(text: tr('Эти разделы подключим, как только MyDoc откроет для них методы API. В версии API 1.1 их нет.')),
            ],
          ),
        ),
      ),
    );
  }
}

class _Soon extends StatelessWidget {
  const _Soon({required this.icon, required this.title, required this.text});

  final IconData icon;
  final String title;
  final String text;

  @override
  Widget build(BuildContext context) {
    return ListTile(
      leading: TintIcon(icon, tint: Brand.surfaceAlt, color: Brand.slate, size: 40, round: false),
      title: Text(title, style: TextStyle(color: Brand.slate, fontWeight: FontWeight.w700)),
      subtitle: Text(text),
      trailing: Text(tr('скоро'), style: TextStyle(color: Brand.mist, fontSize: 12, fontWeight: FontWeight.w700)),
    );
  }
}
