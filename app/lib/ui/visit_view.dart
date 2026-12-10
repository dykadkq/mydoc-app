import 'package:material_ui/material_ui.dart';

import '../api/models.dart';
import 'format.dart';
import 'patient/conclusion_pdf.dart';
import 'theme.dart';
import 'widgets.dart';
import 'package:mydoc_app/l10n/l10n.dart';

/// A protocol / conclusion card, used by both patient and doctor.
class VisitCard extends StatelessWidget {
  const VisitCard({super.key, required this.v, required this.onTap});

  final Visit v;
  final VoidCallback onTap;

  String get _preview {
    for (final key in [tr('Диагноз'), tr('Заключение'), tr('Назначения и рекомендации')]) {
      final s = v.sections.where((x) => x.title == key).firstOrNull;
      if (s != null) return s.text;
    }
    return v.sections.isNotEmpty ? v.sections.first.text : '';
  }

  @override
  Widget build(BuildContext context) {
    return Panel(
      onTap: onTap,
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        TintIcon(Icons.description_outlined, tint: Brand.coralTint, color: Brand.coralInk, size: 46, round: false),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Text(dayMonth(v.date), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
              const SizedBox(width: 8),
              Expanded(child: Text(v.clinicName, maxLines: 1, overflow: TextOverflow.ellipsis, textAlign: TextAlign.right, style: T.small)),
            ]),
            const SizedBox(height: 4),
            if (v.services.isNotEmpty) Text(v.services.join(', '), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5)),
            Text(v.doctorName, style: T.caption),
            if (_preview.isNotEmpty) ...[
              const SizedBox(height: 8),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(color: Brand.bg, borderRadius: BorderRadius.circular(12)),
                child: Text(_preview, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(height: 1.35, fontSize: 13.5, fontWeight: FontWeight.w600)),
              ),
            ],
          ]),
        ),
      ]),
    );
  }
}

class VisitScreen extends StatelessWidget {
  const VisitScreen({super.key, required this.v, this.patientName, this.demo = false});

  final Visit v;

  /// Set on the patient's side: the conclusion can then be sent or saved as a PDF.
  final String? patientName;

  /// The visit comes from a fictional demo clinic: the PDF says so.
  final bool demo;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(tr('Заключение врача')),
        actions: [
          if (patientName != null)
            Builder(
              builder: (context) => IconButton(
                tooltip: tr('Отправить PDF'),
                icon: const Icon(Icons.ios_share_rounded),
                onPressed: () => shareConclusion(context, v, patientName: patientName!, demo: demo),
              ),
            ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, 32),
        children: [
          Panel(
            color: Brand.primary,
            radius: 26,
            padding: const EdgeInsets.all(18),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(v.services.isNotEmpty ? v.services.join(', ') : tr('Приём'), style: const TextStyle(color: Colors.white, fontSize: 19, fontWeight: FontWeight.w800)),
              const SizedBox(height: 6),
              Text(longDate(v.date), style: const TextStyle(color: Colors.white70, fontWeight: FontWeight.w600)),
              const SizedBox(height: 14),
              Row(children: [
                Avatar(name: v.doctorName, size: 40, tint: Colors.white24, ink: Colors.white),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(v.doctorName, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
                    Text('${v.clinicName}, ${v.branchName}', style: const TextStyle(color: Colors.white70, fontSize: 12.5, fontWeight: FontWeight.w600)),
                  ]),
                ),
              ]),
            ]),
          ),
          const SizedBox(height: 12),
          for (final s in v.sections) ...[
            Panel(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(tr(s.title), style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: Brand.primaryInk)),
                const SizedBox(height: 6),
                SelectableText(s.text, style: const TextStyle(fontSize: 15.5, height: 1.45, fontWeight: FontWeight.w500)),
              ]),
            ),
            const SizedBox(height: 10),
          ],
          if (patientName != null) ...[
            const SizedBox(height: 6),
            Builder(
              builder: (context) => FilledButton.icon(
                onPressed: () => shareConclusion(context, v, patientName: patientName!, demo: demo),
                icon: const Icon(Icons.picture_as_pdf_outlined),
                label: Text(tr('Отправить или сохранить PDF')),
              ),
            ),
            const SizedBox(height: 8),
            Text(tr('Например, чтобы показать заключение другому врачу.'), textAlign: TextAlign.center, style: T.caption),
          ],
        ],
      ),
    );
  }
}
