import 'dart:typed_data';

import 'package:flutter/services.dart' show rootBundle;
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:share_plus/share_plus.dart';

import '../../api/models.dart';
import '../format.dart';
import '../theme.dart';
import '../widgets.dart';
import 'package:mydoc_app/l10n/l10n.dart';

/// A doctor's conclusion as an A4 PDF: the patient sends it to another doctor or keeps it in Files.
/// It is an electronic copy; the signed original stays in the clinic, and the footer says so.
Future<Uint8List> buildConclusionPdf({required Visit v, required String patientName, required bool demo, DateTime? now}) async {
  // The PDF uses the interface font of the chosen language: Kazakh needs Montserrat's letters.
  final regular = pw.Font.ttf(await rootBundle.load(L.isKk ? 'assets/fonts/Montserrat-500.ttf' : 'assets/fonts/Manrope-500.ttf'));
  final bold = pw.Font.ttf(await rootBundle.load(L.isKk ? 'assets/fonts/Montserrat-700.ttf' : 'assets/fonts/Manrope-800.ttf'));
  final violet = PdfColor.fromInt(Brand.primary.toARGB32());
  const grey = PdfColor.fromInt(0xFF5F5C75);
  const line = PdfColor.fromInt(0xFFE4E3EE);
  final made = now ?? DateTime.now();
  final stamp = DateFormat('dd.MM.yyyy HH:mm').format(made);

  pw.Widget row(String label, String value) => pw.Padding(
    padding: const pw.EdgeInsets.only(bottom: 5),
    child: pw.Row(
      crossAxisAlignment: pw.CrossAxisAlignment.start,
      children: [
        pw.SizedBox(
          width: 110,
          child: pw.Text(label, style: const pw.TextStyle(color: grey, fontSize: 10)),
        ),
        pw.Expanded(child: pw.Text(value, style: const pw.TextStyle(fontSize: 10.5))),
      ],
    ),
  );

  final doc = pw.Document(title: tr('Заключение врача'), author: v.clinicName, creator: 'MyDoc');
  doc.addPage(
    pw.MultiPage(
      pageFormat: PdfPageFormat.a4,
      margin: const pw.EdgeInsets.fromLTRB(44, 40, 44, 40),
      theme: pw.ThemeData.withFont(base: regular, bold: bold),
      header: (ctx) => ctx.pageNumber == 1
          ? pw.SizedBox()
          : pw.Padding(
              padding: const pw.EdgeInsets.only(bottom: 10),
              child: pw.Text(tr('{0}, заключение от {1}', [v.clinicName, fullDate(v.date)]), style: const pw.TextStyle(color: grey, fontSize: 8.5)),
            ),
      footer: (ctx) => pw.Container(
        padding: const pw.EdgeInsets.only(top: 8),
        decoration: const pw.BoxDecoration(
          border: pw.Border(top: pw.BorderSide(color: line, width: 0.8)),
        ),
        child: pw.Row(
          crossAxisAlignment: pw.CrossAxisAlignment.start,
          children: [
            pw.Expanded(
              child: pw.Text(
                tr('Электронная копия заключения из приложения MyDoc, сформирована {0}. Оригинал с подписью врача хранится в клинике.', [stamp]),
                style: const pw.TextStyle(color: grey, fontSize: 8),
              ),
            ),
            pw.SizedBox(width: 16),
            pw.Text(tr('стр. {0} из {1}', [ctx.pageNumber, ctx.pagesCount]), style: const pw.TextStyle(color: grey, fontSize: 8)),
          ],
        ),
      ),
      build: (ctx) => [
        pw.Row(
          crossAxisAlignment: pw.CrossAxisAlignment.start,
          children: [
            pw.Expanded(
              child: pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.start,
                children: [
                  pw.Text(v.clinicName, style: pw.TextStyle(font: bold, fontSize: 15)),
                  pw.SizedBox(height: 2),
                  pw.Text(v.branchName, style: const pw.TextStyle(color: grey, fontSize: 10)),
                ],
              ),
            ),
            pw.Column(
              crossAxisAlignment: pw.CrossAxisAlignment.end,
              children: [
                pw.Text(
                  'MyDoc',
                  style: pw.TextStyle(font: bold, fontSize: 15, color: violet),
                ),
                pw.Text(tr('медицинские записи'), style: const pw.TextStyle(color: grey, fontSize: 8.5)),
              ],
            ),
          ],
        ),
        pw.SizedBox(height: 12),
        pw.Container(height: 2, color: violet),
        if (demo)
          pw.Container(
            margin: const pw.EdgeInsets.only(top: 10),
            padding: const pw.EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: pw.BoxDecoration(color: const PdfColor.fromInt(0xFFFFF3D9), borderRadius: pw.BorderRadius.circular(6)),
            child: pw.Text(
              tr('Демо: клиника, врач и пациент вымышленные.'),
              style: const pw.TextStyle(color: PdfColor.fromInt(0xFF94650A), fontSize: 9),
            ),
          ),
        pw.SizedBox(height: 18),
        pw.Text(tr('Заключение врача'), style: pw.TextStyle(font: bold, fontSize: 20)),
        if (v.services.isNotEmpty) ...[
          pw.SizedBox(height: 4),
          pw.Text(v.services.join(', '), style: const pw.TextStyle(fontSize: 11.5, color: grey)),
        ],
        pw.SizedBox(height: 14),
        row(tr('Пациент'), patientName),
        row(tr('Дата приёма'), fullDate(v.date)),
        row(tr('Врач'), v.doctorName),
        row(tr('Клиника'), '${v.clinicName}, ${v.branchName}'),
        pw.SizedBox(height: 10),
        for (final s in v.sections) ...[
          pw.SizedBox(height: 10),
          pw.Text(
            tr(s.title),
            style: pw.TextStyle(font: bold, fontSize: 10.5, color: violet),
          ),
          pw.SizedBox(height: 4),
          pw.Text(s.text, style: const pw.TextStyle(fontSize: 11, lineSpacing: 3)),
        ],
      ],
    ),
  );
  return doc.save();
}

/// Builds the PDF and opens the system share sheet: WhatsApp, Telegram, mail or "Save to Files".
Future<void> shareConclusion(BuildContext context, Visit v, {required String patientName, required bool demo}) async {
  final box = context.findRenderObject() as RenderBox?;
  try {
    final bytes = await buildConclusionPdf(v: v, patientName: patientName, demo: demo);
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile.fromData(bytes, mimeType: 'application/pdf', name: 'MyDoc_zakluchenie_${v.date}.pdf')],
        subject: tr('Заключение врача от {0}', [fullDate(v.date)]),
        sharePositionOrigin: box == null ? null : box.localToGlobal(Offset.zero) & box.size,
      ),
    );
  } catch (_) {
    if (context.mounted) showMessage(context, tr('Не получилось подготовить PDF. Попробуйте ещё раз.'));
  }
}
