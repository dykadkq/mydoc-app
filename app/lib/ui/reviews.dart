import 'package:material_ui/material_ui.dart';

import '../api/api.dart';
import '../api/models.dart';
import '../state/app_state.dart';
import 'format.dart';
import 'theme.dart';
import 'widgets.dart';
import 'package:mydoc_app/l10n/l10n.dart';

/// Star yellow: the same in both themes.
const starColor = Color(0xFFFFB547);

/// Ready-made tags of a review; the gateway knows only the codes.
const goodTags = ['attentive', 'explained', 'on_time', 'clean', 'polite_staff'];
const badTags = ['long_wait', 'rushed', 'unclear', 'rude'];
Map<String, String> get reviewTagLabels => {
  'attentive': tr('Внимательный врач'),
  'explained': tr('Понятно объяснили'),
  'on_time': tr('Приняли вовремя'),
  'clean': tr('Чисто и уютно'),
  'polite_staff': tr('Вежливый персонал'),
  'long_wait': tr('Долгое ожидание'),
  'rushed': tr('Слишком быстрый приём'),
  'unclear': tr('Остались вопросы'),
  'rude': tr('Невежливо'),
};

/// Five stars: read-only, or tappable when [onPick] is set.
class StarRow extends StatelessWidget {
  const StarRow({super.key, required this.rating, this.size = 22, this.onPick, this.gap = 2});

  final num rating;
  final double size;
  final double gap;
  final ValueChanged<int>? onPick;

  @override
  Widget build(BuildContext context) {
    return Row(mainAxisSize: MainAxisSize.min, children: [
      for (var i = 1; i <= 5; i++)
        Semantics(
          button: onPick != null,
          label: onPick != null ? tr('{0} из 5', [i]) : null,
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: onPick == null ? null : () => onPick!(i),
            child: Padding(
              padding: EdgeInsets.symmetric(horizontal: gap),
              child: AnimatedSwitcher(
                duration: const Duration(milliseconds: 180),
                transitionBuilder: (child, a) => ScaleTransition(scale: a, child: child),
                child: Icon(
                  i <= rating.round() ? Icons.star_rounded : Icons.star_outline_rounded,
                  key: ValueKey(i <= rating.round()),
                  size: size,
                  color: i <= rating.round() ? starColor : Brand.mist,
                ),
              ),
            ),
          ),
        ),
    ]);
  }
}

/// Under a past visit: the patient's stars, or five empty ones to rate it.
class ReviewStrip extends StatelessWidget {
  const ReviewStrip({super.key, required this.a, required this.onRate});

  final Appointment a;
  final ValueChanged<int> onRate;

  @override
  Widget build(BuildContext context) {
    final r = a.review;
    return Container(
      margin: const EdgeInsets.only(top: 10),
      padding: const EdgeInsets.fromLTRB(12, 6, 6, 6),
      decoration: BoxDecoration(color: Brand.surfaceAlt, borderRadius: BorderRadius.circular(14)),
      child: Row(children: [
        Expanded(child: Text(r == null ? tr('Оцените приём') : tr('Ваша оценка'), style: T.small)),
        StarRow(rating: r?.rating ?? 0, size: 26, onPick: a.canReview ? onRate : null),
      ]),
    );
  }
}

/// Home card: "how was the visit?" for the latest visit without a review.
class ReviewPrompt extends StatelessWidget {
  const ReviewPrompt({super.key, required this.a, required this.onRate});

  final Appointment a;
  final ValueChanged<int> onRate;

  @override
  Widget build(BuildContext context) {
    return Panel(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Avatar(name: a.doctorName, photo: a.doctorPhoto, size: 44, radius: 14),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(tr('Как прошёл приём?'), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5)),
              Text('${shortFio(a.doctorName)}, ${dayMonth(a.date)}', maxLines: 1, overflow: TextOverflow.ellipsis, style: T.caption),
            ]),
          ),
        ]),
        const SizedBox(height: 10),
        Center(child: StarRow(rating: 0, size: 38, gap: 5, onPick: onRate)),
        const SizedBox(height: 4),
        Center(child: Text(tr('Оценку увидит руководитель клиники, без вашего имени'), textAlign: TextAlign.center, style: T.small)),
      ]),
    );
  }
}

/// The rating sheet. Returns true when the review was sent.
Future<bool> showReviewSheet(BuildContext context, Appointment a, {int? rating}) async {
  final sent = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) => _ReviewSheet(a: a, initial: rating ?? a.review?.rating ?? 0),
  );
  return sent == true;
}

class _ReviewSheet extends StatefulWidget {
  const _ReviewSheet({required this.a, required this.initial});

  final Appointment a;
  final int initial;

  @override
  State<_ReviewSheet> createState() => _ReviewSheetState();
}

class _ReviewSheetState extends State<_ReviewSheet> {
  late int _rating = widget.initial;
  late final Set<String> _tags = {...?widget.a.review?.tags};
  late final _comment = TextEditingController(text: widget.a.review?.comment ?? '');
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _comment.dispose();
    super.dispose();
  }

  List<String> get _shown => _rating >= 4 ? goodTags : badTags;

  void _pick(int r) => setState(() {
        final wasGood = _rating >= 4;
        _rating = r;
        // Switching between praise and complaints drops the tags of the other side.
        if (wasGood != (r >= 4)) _tags.clear();
      });

  Future<void> _send() async {
    if (_rating == 0) return setState(() => _error = tr('Поставьте от 1 до 5 звёзд.'));
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await AppScope.read(context).api.post('/patient/clinics/${widget.a.clinicId}/appointments/${widget.a.id}/review', {
        'rating': _rating,
        'tags': _tags.where(_shown.contains).toList(),
        'comment': _comment.text.trim(),
      });
      if (!mounted) return;
      Navigator.pop(context, true);
      showMessage(context, tr('Спасибо! Отзыв увидит руководитель клиники.'));
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } catch (_) {
      setState(() => _error = tr('Нет связи. Попробуйте ещё раз.'));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  static List<String> get _captions => ['', tr('Очень плохо'), tr('Плохо'), tr('Нормально'), tr('Хорошо'), tr('Отлично')];

  @override
  Widget build(BuildContext context) {
    final a = widget.a;
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(tr('Как прошёл приём?'), textAlign: TextAlign.center, style: T.title),
          const SizedBox(height: 4),
          Text('${shortFio(a.doctorName)}, ${dayMonth(a.date)}', textAlign: TextAlign.center, style: T.caption),
          const SizedBox(height: 14),
          Center(child: StarRow(rating: _rating, size: 44, gap: 6, onPick: _pick)),
          const SizedBox(height: 6),
          Text(_captions[_rating], textAlign: TextAlign.center, style: T.bodyStrong.copyWith(color: Brand.slate)),
          if (_rating > 0) ...[
            const SizedBox(height: 14),
            Text(_rating >= 4 ? tr('Что понравилось?') : tr('Что пошло не так?'), style: T.bodyStrong),
            const SizedBox(height: 8),
            Wrap(spacing: 8, runSpacing: 8, children: [
              for (final t in _shown)
                FilterChip(
                  label: Text(reviewTagLabels[t]!),
                  selected: _tags.contains(t),
                  onSelected: (on) => setState(() => on ? _tags.add(t) : _tags.remove(t)),
                  backgroundColor: Brand.surfaceAlt,
                  selectedColor: Brand.primary,
                  labelStyle: TextStyle(fontWeight: FontWeight.w700, color: _tags.contains(t) ? Colors.white : Brand.graphite),
                ),
            ]),
            const SizedBox(height: 14),
            TextField(
              controller: _comment,
              maxLength: 500,
              minLines: 2,
              maxLines: 5,
              textCapitalization: TextCapitalization.sentences,
              decoration: InputDecoration(labelText: tr('Комментарий (необязательно)'), alignLabelWithHint: true),
            ),
          ],
          if (_error != null) ...[
            const SizedBox(height: 6),
            Text(_error!, style: TextStyle(color: Brand.coralInk, fontWeight: FontWeight.w700)),
          ],
          const SizedBox(height: 12),
          FilledButton(
            onPressed: _busy || _rating == 0 ? null : _send,
            child: _busy
                ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white))
                : Text(a.review == null ? tr('Отправить отзыв') : tr('Обновить отзыв')),
          ),
          const SizedBox(height: 8),
          Text(tr('Руководитель клиники увидит оценку и комментарий без вашего имени и телефона.'), textAlign: TextAlign.center, style: T.small),
        ]),
      ),
    );
  }
}

/// Owner: what patients say, last 30 days.
class ReviewsView extends StatelessWidget {
  const ReviewsView({super.key, required this.r});

  final ReviewSummary r;

  @override
  Widget build(BuildContext context) {
    if (r.count == 0) {
      return Padding(
        padding: EdgeInsets.only(top: 14),
        child: EmptyState(icon: Icons.reviews_outlined, title: tr('Отзывов пока нет'), subtitle: tr('Пациенты оценивают приём в приложении после визита.')),
      );
    }
    final maxStars = r.stars.reduce((a, b) => a > b ? a : b);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SizedBox(height: 14),
      Panel(
        padding: const EdgeInsets.all(18),
        child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
          Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text((r.average ?? 0).toStringAsFixed(1).replaceAll('.', ','), style: T.display.copyWith(fontSize: 44, height: 1)),
            const SizedBox(height: 6),
            StarRow(rating: r.average ?? 0, size: 18, gap: 1),
            const SizedBox(height: 6),
            Text(tr('{0} за {1} дней', [plural(r.count, tr('отзыв'), tr('отзыва'), tr('отзывов')), r.days]), style: T.small),
          ]),
          const SizedBox(width: 20),
          Expanded(
            child: Column(children: [
              for (var s = 5; s >= 1; s--)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 2.5),
                  child: Row(children: [
                    SizedBox(width: 14, child: Text('$s', style: T.small)),
                    const SizedBox(width: 6),
                    Expanded(
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(4),
                        child: LinearProgressIndicator(
                          value: maxStars == 0 ? 0 : r.stars[s - 1] / maxStars,
                          minHeight: 7,
                          backgroundColor: Brand.surfaceAlt,
                          color: s >= 4 ? starColor : (s == 3 ? Brand.mist : Brand.coral),
                        ),
                      ),
                    ),
                    SizedBox(width: 28, child: Text('${r.stars[s - 1]}', textAlign: TextAlign.right, style: T.small)),
                  ]),
                ),
            ]),
          ),
        ]),
      ),
      if (r.tags.isNotEmpty) ...[
        SectionHeader(tr('Чаще всего отмечают')),
        Wrap(spacing: 8, runSpacing: 8, children: [
          for (final t in r.tags.take(6))
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                color: badTags.contains(t.tag) ? Brand.coralTint : Brand.primaryTint,
                borderRadius: BorderRadius.circular(20),
              ),
              child: Text(
                '${reviewTagLabels[t.tag] ?? t.tag} · ${t.count}',
                style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13, color: badTags.contains(t.tag) ? Brand.coralInk : Brand.primaryInk),
              ),
            ),
        ]),
      ],
      SectionHeader(tr('Врачи')),
      Panel(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Column(children: [
          for (final d in r.doctors)
            ListTile(
              leading: Avatar(name: d.name, size: 40, radius: 12),
              title: Text(shortFio(d.name)),
              subtitle: Text(plural(d.count, tr('отзыв'), tr('отзыва'), tr('отзывов'))),
              trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                const Icon(Icons.star_rounded, color: starColor, size: 20),
                const SizedBox(width: 3),
                Text(d.average.toStringAsFixed(1).replaceAll('.', ','), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
              ]),
            ),
        ]),
      ),
      if (r.latest.isNotEmpty) ...[
        SectionHeader(tr('Последние комментарии')),
        for (final c in r.latest) ...[
          Panel(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                StarRow(rating: c.rating, size: 16, gap: 0),
                const Spacer(),
                Text(dayMonth(c.date), style: T.small),
              ]),
              const SizedBox(height: 8),
              Text(c.comment, style: T.body),
              const SizedBox(height: 6),
              Text(shortFio(c.doctorName), style: T.small),
            ]),
          ),
          const SizedBox(height: 10),
        ],
      ],
    ]);
  }
}
