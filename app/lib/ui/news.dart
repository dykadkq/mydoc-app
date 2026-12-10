import 'package:material_ui/material_ui.dart';

import '../api/api.dart';
import '../api/models.dart';
import '../state/app_state.dart';
import 'format.dart';
import 'theme.dart';
import 'widgets.dart';
import 'package:mydoc_app/l10n/l10n.dart';

/// A clinic's note for its patients: hours, a new doctor, an offer.
class NewsItem {
  NewsItem({required this.id, required this.clinicId, required this.clinicName, required this.title, required this.body, required this.date, required this.demo});

  factory NewsItem.fromJson(Json j) => NewsItem(
        id: '${j['id']}',
        clinicId: '${j['clinicId']}',
        clinicName: '${j['clinicName']}',
        title: '${j['title']}',
        body: '${j['body'] ?? ''}',
        date: DateTime.tryParse('${j['date']}')?.toLocal() ?? DateTime.now(),
        demo: j['demo'] == true,
      );

  final String id;
  final String clinicId;
  final String clinicName;
  final String title;
  final String body;
  final DateTime date;

  /// A fictional post of a demo clinic.
  final bool demo;

  String get day => ymd(date);
}

Future<List<NewsItem>> loadNews(Api api, String path) async =>
    ((await api.get(path)) as List).map((e) => NewsItem.fromJson(Json.from(e as Map))).toList();

void showNewsSheet(BuildContext context, NewsItem n) {
  showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (_) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
        child: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(child: Text('${n.clinicName} · ${dayMonth(n.day)}', style: T.small)),
              if (n.demo) const DemoBadge(),
            ]),
            const SizedBox(height: 8),
            Text(n.title, style: T.title.copyWith(fontSize: 22)),
            if (n.body.isNotEmpty) ...[
              const SizedBox(height: 10),
              Text(n.body, style: T.body.copyWith(fontSize: 16)),
            ],
          ]),
        ),
      ),
    ),
  );
}

/// Home: the latest news of the patient's clinics, side by side.
class NewsStrip extends StatelessWidget {
  const NewsStrip({super.key, required this.items});

  final List<NewsItem> items;

  @override
  Widget build(BuildContext context) {
    if (items.isEmpty) return const SizedBox(width: double.infinity);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      SectionHeader(tr('Новости клиник')),
      SizedBox(
        height: 132,
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          clipBehavior: Clip.none,
          itemCount: items.length,
          separatorBuilder: (_, _) => const SizedBox(width: 10),
          itemBuilder: (context, i) {
            final n = items[i];
            return SizedBox(
              width: 250,
              child: Panel(
                onTap: () => showNewsSheet(context, n),
                padding: const EdgeInsets.all(14),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    TintIcon(Icons.campaign_outlined, size: 30, round: false),
                    const SizedBox(width: 8),
                    Expanded(child: Text(dayMonth(n.day), style: T.small)),
                  ]),
                  const SizedBox(height: 8),
                  Text(n.title, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15, height: 1.25)),
                  const Spacer(),
                  Text(n.clinicName, maxLines: 1, overflow: TextOverflow.ellipsis, style: T.small),
                ]),
              ),
            );
          },
        ),
      ),
    ]);
  }
}

/// Owner: the clinic's posts, a new one and deleting old ones.
class ClinicNewsScreen extends StatefulWidget {
  const ClinicNewsScreen({super.key, required this.clinicId, required this.clinicName});

  final String clinicId;
  final String clinicName;

  @override
  State<ClinicNewsScreen> createState() => _ClinicNewsScreenState();
}

class _ClinicNewsScreenState extends State<ClinicNewsScreen> {
  int _tick = 0;

  String get _base => '/manager/clinics/${widget.clinicId}/news';

  Future<void> _write() async {
    final posted = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _NewsForm(path: _base),
    );
    if (posted == true && mounted) {
      setState(() => _tick++);
      showMessage(context, tr('Опубликовано: пациенты клиники увидят новость на главной.'));
    }
  }

  Future<void> _delete(NewsItem n) async {
    if (!await confirm(context, title: tr('Удалить новость?'), text: tr('«{0}» пропадёт у пациентов.', [n.title]), ok: tr('Удалить'), danger: true)) return;
    if (!mounted) return;
    try {
      await AppScope.read(context).api.delete('$_base/${n.id}');
      if (mounted) setState(() => _tick++);
    } catch (e) {
      if (mounted) showMessage(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final api = AppScope.read(context).api;
    return Scaffold(
      appBar: AppBar(title: Text(tr('Новости клиники'))),
      floatingActionButton: FloatingActionButton.extended(onPressed: _write, icon: const Icon(Icons.edit_outlined), label: Text(tr('Написать'))),
      body: Loadable<List<NewsItem>>(
        key: ValueKey(_tick),
        loadingText: tr('Загружаем новости…'),
        load: () => loadNews(api, _base),
        builder: (context, list, _) => list.isEmpty
            ? EmptyState(icon: Icons.campaign_outlined, title: tr('Новостей пока нет'), subtitle: tr('Расскажите пациентам о часах работы, новых врачах или акциях.'))
            : ListView(
                padding: const EdgeInsets.fromLTRB(20, 4, 20, 100),
                children: [
                  Text(widget.clinicName, style: T.caption),
                  const SizedBox(height: 10),
                  for (final n in list) ...[
                    Panel(
                      onTap: () => showNewsSheet(context, n),
                      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(dayMonth(n.day), style: T.small),
                            const SizedBox(height: 4),
                            Text(n.title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5)),
                            if (n.body.isNotEmpty) Text(n.body, maxLines: 2, overflow: TextOverflow.ellipsis, style: T.caption),
                          ]),
                        ),
                        if (n.demo)
                          const DemoBadge()
                        else
                          IconButton(tooltip: tr('Удалить'), onPressed: () => _delete(n), icon: Icon(Icons.delete_outline_rounded, color: Brand.coralInk)),
                      ]),
                    ),
                    const SizedBox(height: 10),
                  ],
                ],
              ),
      ),
    );
  }
}

class _NewsForm extends StatefulWidget {
  const _NewsForm({required this.path});

  final String path;

  @override
  State<_NewsForm> createState() => _NewsFormState();
}

class _NewsFormState extends State<_NewsForm> {
  final _title = TextEditingController();
  final _body = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _title.dispose();
    _body.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    if (_title.text.trim().length < 3) return setState(() => _error = tr('Заголовок — хотя бы 3 символа.'));
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await AppScope.read(context).api.post(widget.path, {'title': _title.text.trim(), 'body': _body.text.trim()});
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } catch (_) {
      setState(() => _error = tr('Нет связи. Попробуйте ещё раз.'));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.viewInsetsOf(context).bottom),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(tr('Новость для пациентов'), style: T.title.copyWith(fontSize: 21)),
        const SizedBox(height: 4),
        Text(tr('Без имён и диагнозов: её увидят все пациенты клиники.'), style: T.caption),
        const SizedBox(height: 14),
        TextField(controller: _title, maxLength: 120, textCapitalization: TextCapitalization.sentences, decoration: InputDecoration(labelText: tr('Заголовок'))),
        const SizedBox(height: 8),
        TextField(
          controller: _body,
          maxLength: 1000,
          minLines: 3,
          maxLines: 6,
          textCapitalization: TextCapitalization.sentences,
          decoration: InputDecoration(labelText: tr('Текст'), alignLabelWithHint: true),
        ),
        if (_error != null) Text(_error!, style: TextStyle(color: Brand.coralInk, fontWeight: FontWeight.w700)),
        const SizedBox(height: 10),
        FilledButton(
          onPressed: _busy ? null : _send,
          child: _busy ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white)) : Text(tr('Опубликовать')),
        ),
      ]),
    );
  }
}
