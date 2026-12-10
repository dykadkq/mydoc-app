import 'package:material_ui/material_ui.dart';

import '../../api/models.dart';
import '../format.dart';
import '../theme.dart';
import '../widgets.dart';
import 'package:mydoc_app/l10n/l10n.dart';

/// Icon for a service category or a doctor's position, by keywords in its Russian name.
IconData categoryIcon(String name) {
  final n = name.toLowerCase();
  if (n.contains('узи')) return Icons.sensors_rounded;
  if (n.contains('кардио') || n.contains('экг')) return Icons.monitor_heart_outlined;
  if (n.contains('педиат') || n.contains('дет')) return Icons.child_care_rounded;
  if (n.contains('гинек') || n.contains('акуш')) return Icons.female_rounded;
  if (n.contains('справк')) return Icons.description_outlined;
  if (n.contains('стомат') || n.contains('зуб')) return Icons.sentiment_satisfied_alt_rounded;
  if (n.contains('анализ') || n.contains('лаборат')) return Icons.biotech_outlined;
  if (n.contains('невро')) return Icons.psychology_outlined;
  if (n.contains('офтальм') || n.contains('окулист')) return Icons.visibility_outlined;
  if (n.contains('терап')) return Icons.medical_services_outlined;
  return Icons.local_hospital_outlined;
}

/// 3D picture of a direction, bundled with the app; null when there is none for this name.
String? categoryImage(String name) {
  final n = name.toLowerCase();
  const dir = 'assets/images/categories';
  if (n.contains('узи')) return '$dir/ultrasound.png';
  if (n.contains('кардио') || n.contains('экг')) return '$dir/cardio.png';
  if (n.contains('педиат') || n.contains('дет')) return '$dir/pediatrics.png';
  if (n.contains('гинек') || n.contains('акуш')) return '$dir/gynecology.png';
  if (n.contains('справк')) return '$dir/certificate.png';
  if (n.contains('терап')) return '$dir/therapy.png';
  return null;
}

/// The picture of a direction, or a tinted icon when there is no picture.
class CategoryBadge extends StatelessWidget {
  const CategoryBadge({super.key, required this.name, required this.index, this.size = 46});

  final String name;
  final int index;
  final double size;

  @override
  Widget build(BuildContext context) {
    final img = categoryImage(name);
    final (tint, ink) = tintAt(index);
    if (img == null) return TintIcon(categoryIcon(name), tint: tint, color: ink, size: size, round: false);
    return ClipRRect(
      borderRadius: BorderRadius.circular(size * 0.28),
      child: Image.asset(
        img,
        width: size,
        height: size,
        fit: BoxFit.cover,
        cacheWidth: (size * MediaQuery.devicePixelRatioOf(context)).round(),
        errorBuilder: (_, _, _) => TintIcon(categoryIcon(name), tint: tint, color: ink, size: size, round: false),
      ),
    );
  }
}

/// Violet, coral, emerald, amber: picked by position so neighbouring tiles differ.
(Color, Color) tintAt(int i) => switch (i % 4) {
      0 => (Brand.primaryTint, Brand.primaryInk),
      1 => (Brand.coralTint, Brand.coralInk),
      2 => (Brand.emeraldTint, Brand.emeraldInk),
      _ => (Brand.amberTint, Brand.amberInk),
    };

class CategoryTile extends StatelessWidget {
  const CategoryTile({super.key, required this.name, required this.index, required this.onTap});

  final String name;
  final int index;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 140,
      child: Panel(
        onTap: onTap,
        padding: const EdgeInsets.fromLTRB(12, 12, 12, 12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          CategoryBadge(name: name, index: index, size: 64),
          const SizedBox(height: 10),
          Text(tr(name), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, height: 1.2)),
        ]),
      ),
    );
  }
}

/// Doctor with photo, rating and a booking button, in the spirit of the reference layout.
class DoctorCard extends StatelessWidget {
  const DoctorCard({super.key, required this.d, required this.onBook, this.buttonLabel});

  final DoctorItem d;
  final VoidCallback onBook;
  final String? buttonLabel;

  @override
  Widget build(BuildContext context) {
    return Panel(
      onTap: onBook,
      padding: const EdgeInsets.all(12),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Avatar(name: d.name, photo: d.photo, size: 96, radius: 20),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(child: Text(shortFio(d.name), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, height: 1.2))),
              if (d.rating != null) ...[
                const Icon(Icons.star_rounded, size: 18, color: Color(0xFFF5B301)),
                Text(' ${d.rating}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5)),
              ],
            ]),
            const SizedBox(height: 2),
            Text(tr(d.position), maxLines: 1, overflow: TextOverflow.ellipsis, style: T.caption),
            const SizedBox(height: 4),
            Text(
              [
                if (d.price != null) tr('от {0}', [money(d.price!)]),
                if (d.reviewsCount > 0) plural(d.reviewsCount, tr('отзыв'), tr('отзыва'), tr('отзывов')) else tr('Новый врач'),
              ].join(', '),
              style: T.small,
            ),
            const SizedBox(height: 10),
            SizedBox(
              height: 40,
              child: FilledButton(
                onPressed: onBook,
                style: FilledButton.styleFrom(minimumSize: const Size(0, 40), padding: const EdgeInsets.symmetric(horizontal: 20), textStyle: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700)),
                child: Text(buttonLabel ?? tr('Записаться')),
              ),
            ),
          ]),
        ),
      ]),
    );
  }
}
