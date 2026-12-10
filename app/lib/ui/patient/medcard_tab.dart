import 'package:material_ui/material_ui.dart';

import '../../api/models.dart';
import '../../state/app_state.dart';
import '../theme.dart';
import '../visit_view.dart';
import '../widgets.dart';

class MedcardTab extends StatelessWidget {
  const MedcardTab({super.key});

  @override
  Widget build(BuildContext context) {
    final api = AppScope.read(context).api;
    return SafeArea(
      bottom: false,
      child: Loadable<List<Visit>>(
        load: () async => ((await api.get('/patient/visits')) as List).map((e) => Visit.fromJson(Json.from(e as Map))).toList(),
        loadingText: 'Загружаем заключения врачей…',
        builder: (context, visits, reload) => RefreshIndicator(
          onRefresh: reload,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 120),
            children: [
              Text('Медкарта', style: T.display.copyWith(fontSize: 30)),
              const SizedBox(height: 4),
              Text('Заключения и протоколы из всех клиник', style: T.caption.copyWith(fontSize: 14.5)),
              const SectionHeader('Приёмы и протоколы'),
              if (visits.isEmpty)
                const EmptyState(icon: Icons.description_outlined, title: 'Заключений пока нет', subtitle: 'После приёма здесь появится протокол врача.')
              else
                for (final v in visits) ...[
                  VisitCard(v: v, onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => VisitScreen(v: v)))),
                  const SizedBox(height: 12),
                ],
              const SectionHeader('Скоро в медкарте'),
              Panel(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Column(children: const [
                  _Soon(icon: Icons.biotech_outlined, title: 'Анализы', text: 'Результаты лаборатории с файлами'),
                  _Soon(icon: Icons.folder_open_outlined, title: 'Документы', text: 'Договоры, согласия, справки'),
                  _Soon(icon: Icons.video_library_outlined, title: 'Фото и видео УЗИ', text: 'Снимки к приёму и протоколу'),
                  _Soon(icon: Icons.card_giftcard_outlined, title: 'Бонусы и платежи', text: 'Отдельно по каждой клинике'),
                ]),
              ),
              const SizedBox(height: 12),
              const InfoBanner(text: 'Эти разделы подключим, как только MyDoc откроет для них методы API. В версии API 1.1 их нет.'),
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
      title: Text(title, style: const TextStyle(color: Brand.slate, fontWeight: FontWeight.w700)),
      subtitle: Text(text),
      trailing: const Text('скоро', style: TextStyle(color: Brand.mist, fontSize: 12, fontWeight: FontWeight.w700)),
    );
  }
}
