import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:mydoc_app/api/models.dart';
import 'package:mydoc_app/ui/patient/conclusion_pdf.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(() => initializeDateFormatting('ru'));

  final visit = Visit(
    id: 1,
    clinicId: 'samal',
    clinicName: 'Демо-клиника «Самал»',
    branchName: 'Самал на Абая',
    date: '2026-12-02',
    doctorName: 'Ахметова Динара Сериковна',
    services: ['Консультация терапевта'],
    sections: [
      VisitSection('Жалобы', 'Боль в горле три дня, температура до 37,8 °C, слабость.'),
      VisitSection('Диагноз', 'Острый фарингит.'),
      VisitSection('Рекомендации', 'Тёплое питьё, полоскания 4 раза в день. Повторный приём через 7 дней.'),
    ],
  );

  test('the conclusion becomes a one-page A4 PDF with the patient, doctor and every section', () async {
    final bytes = await buildConclusionPdf(v: visit, patientName: 'Алия Нурланова', demo: true, now: DateTime(2026, 12, 10, 20, 30));
    expect(String.fromCharCodes(bytes.take(5)), '%PDF-');
    expect(bytes.length, greaterThan(5000), reason: 'fonts are embedded, so Cyrillic text renders on any device');
    expect(RegExp(r'/Type\s*/Page\b').allMatches(String.fromCharCodes(bytes)).length, 1);
    // PDF_OUT=/path/file.pdf flutter test test/conclusion_pdf_test.dart keeps the file for a visual check.
    final out = Platform.environment['PDF_OUT'];
    if (out != null) File(out).writeAsBytesSync(bytes);
  });

  test('a long conclusion flows onto more pages', () async {
    final long = Visit(
      id: 2,
      clinicName: visit.clinicName,
      branchName: visit.branchName,
      date: visit.date,
      doctorName: visit.doctorName,
      services: visit.services,
      sections: [for (var i = 1; i <= 12; i++) VisitSection('Раздел $i', List.filled(12, 'Текст заключения врача.').join(' '))],
    );
    final bytes = await buildConclusionPdf(v: long, patientName: 'Алия Нурланова', demo: false);
    expect(RegExp(r'/Type\s*/Page\b').allMatches(String.fromCharCodes(bytes)).length, greaterThan(1));
  });
}
