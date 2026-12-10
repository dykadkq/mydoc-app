import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/api.dart';
import '../../api/models.dart';
import '../../state/app_state.dart';
import '../format.dart';
import '../theme.dart';
import '../widgets.dart';
import 'package:mydoc_app/l10n/l10n.dart';

/// Fills a protocol from a template and saves it to MyDoc through the gateway.
class ProtocolScreen extends StatefulWidget {
  const ProtocolScreen({super.key, required this.clinicId, required this.appointment, required this.patientName});

  final String clinicId;
  final Appointment appointment;
  final String patientName;

  @override
  State<ProtocolScreen> createState() => _ProtocolScreenState();
}

class _ProtocolScreenState extends State<ProtocolScreen> {
  final _form = GlobalKey<FormState>();
  final Map<String, Object?> _values = {};
  final Map<String, TextEditingController> _text = {};
  String? _templateId;
  bool _busy = false;
  late final Future<List<ProtocolTemplate>> _templates = _loadTemplates();

  Future<List<ProtocolTemplate>> _loadTemplates() async =>
      ((await AppScope.read(context).api.get('/doctor/templates')) as List).map((e) => ProtocolTemplate.fromJson(Json.from(e as Map))).toList();

  @override
  void dispose() {
    for (final c in _text.values) {
      c.dispose();
    }
    super.dispose();
  }

  TextEditingController _ctrl(String id) => _text.putIfAbsent(id, TextEditingController.new);

  String _guessTemplate(List<ProtocolTemplate> list) {
    final s = widget.appointment.serviceNames.toLowerCase();
    String? byKind(String kind) => list.where((t) => t.kind == kind).firstOrNull?.id;
    if (s.contains('узи')) return byKind('ultrasound') ?? list.first.id;
    if (s.contains('справк')) return byKind('certificate') ?? list.first.id;
    return byKind('consultation') ?? list.first.id;
  }

  /// "ДД.ММ.ГГГГ" → "ГГГГ-ММ-ДД", null when invalid.
  String? _isoDate(String s) {
    final m = RegExp(r'^(\d{2})\.(\d{2})\.(\d{4})$').firstMatch(s.trim());
    if (m == null) return null;
    final d = DateTime.tryParse('${m[3]}-${m[2]}-${m[1]}');
    if (d == null || d.day != int.parse(m[1]!)) return null;
    return ymd(d);
  }

  Future<void> _save(ProtocolTemplate t) async {
    if (!_form.currentState!.validate()) {
      showMessage(context, tr('Заполните отмеченные поля'), error: true);
      return;
    }
    final values = <String, Object?>{};
    for (final g in t.groups) {
      for (final f in g.fields) {
        if (f.type == 'select' || f.type == 'checkbox') {
          values[f.id] = _values[f.id];
        } else if (f.type == 'date') {
          final v = _ctrl(f.id).text.trim();
          values[f.id] = v.isEmpty ? null : _isoDate(v);
        } else {
          values[f.id] = _ctrl(f.id).text.trim();
        }
      }
    }
    setState(() => _busy = true);
    try {
      final r = Json.from(await AppScope.read(context).api.post('/doctor/clinics/${widget.clinicId}/protocols', {
        'appointmentId': widget.appointment.id,
        'templateId': t.id,
        'values': values,
      }) as Map);
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (c) => AlertDialog(
          icon: TintIcon(Icons.check_rounded, tint: Brand.emeraldTint, color: Brand.emerald, size: 64),
          title: Text(tr('Протокол сохранён'), textAlign: TextAlign.center),
          content: Text(
            r['savedTo'] == 'mydoc'
                ? tr('Протокол записан в МИС MyDoc: он уже виден в десктопной версии и в кабинете пациента.')
                : tr('Протокол записан в демо-клинику и уже виден в кабинете пациента. С подключённым API MyDoc он уйдёт в МИС.'),
            textAlign: TextAlign.center,
          ),
          actionsPadding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
          actions: [FilledButton(onPressed: () => Navigator.pop(c), style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)), child: Text(tr('Готово')))],
        ),
      );
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (!mounted) return;
      if (e is ApiException && e.code == 'not_supported') {
        await showDialog<void>(
          context: context,
          builder: (c) => AlertDialog(
            title: Text(tr('MyDoc пока не принимает протоколы')),
            content: Text(tr('{0}\n\nЧерновик остался на экране, ничего не потеряно.', [errorText(e)])),
            actions: [TextButton(onPressed: () => Navigator.pop(c), child: Text(tr('Понятно')))],
          ),
        );
      } else {
        showMessage(context, errorText(e), error: true);
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final a = widget.appointment;
    return Scaffold(
      appBar: AppBar(
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(tr('Протокол приёма')),
          Text('${shortFio(widget.patientName)}, ${a.timeFrom}', style: T.caption),
        ]),
      ),
      body: FutureBuilder<List<ProtocolTemplate>>(
        future: _templates,
        builder: (context, snap) {
          if (snap.hasError) return ErrorView(error: snap.error!);
          if (!snap.hasData) return LoadingView(text: tr('Загружаем шаблоны…'));
          final templates = snap.data!;
          _templateId ??= _guessTemplate(templates);
          final t = templates.firstWhere((x) => x.id == _templateId);
          return Column(children: [
            Expanded(
              child: Form(
                key: _form,
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
                  children: [
                    Text(tr('Шаблон'), style: T.small),
                    const SizedBox(height: 8),
                    Wrap(spacing: 8, runSpacing: 8, children: [
                      for (final x in templates)
                        ChoiceChip(
                          label: Text(x.name, style: TextStyle(fontWeight: FontWeight.w700, color: x.id == _templateId ? Colors.white : Brand.graphite)),
                          selected: x.id == _templateId,
                          onSelected: (_) => setState(() => _templateId = x.id),
                        ),
                    ]),
                    for (final g in t.groups) ...[
                      const SizedBox(height: 16),
                      Panel(
                        padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(g.name, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5, color: Brand.primaryInk)),
                          const SizedBox(height: 12),
                          for (final f in g.fields) Padding(padding: const EdgeInsets.only(bottom: 12), child: _field(f)),
                        ]),
                      ),
                    ],
                    const SizedBox(height: 12),
                    Text(tr('Поля со звёздочкой обязательны.'), textAlign: TextAlign.center, style: T.small),
                  ],
                ),
              ),
            ),
            Container(
              color: Brand.bg,
              child: SafeArea(
                top: false,
                minimum: const EdgeInsets.only(bottom: 12),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(20, 8, 20, 4),
                  child: FilledButton.icon(
                    onPressed: _busy ? null : () => _save(t),
                    icon: _busy
                        ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white))
                        : const Icon(Icons.cloud_upload_outlined),
                    label: Text(tr('Сохранить в MyDoc')),
                  ),
                ),
              ),
            ),
          ]);
        },
      ),
    );
  }

  Widget _field(TemplateField f) {
    final label = f.required ? '${f.label} *' : f.label;
    String? requiredText(String? v) => f.required && (v == null || v.trim().isEmpty) ? tr('Обязательное поле') : null;
    switch (f.type) {
      case 'select':
        return FormField<String>(
          initialValue: _values[f.id] as String?,
          validator: (v) => f.required && v == null ? tr('Выберите вариант') : null,
          builder: (state) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(label, style: TextStyle(fontSize: 13.5, color: Brand.slate, fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            Wrap(spacing: 8, runSpacing: 8, children: [
              for (final o in f.options)
                ChoiceChip(
                  label: Text(o, style: TextStyle(fontWeight: FontWeight.w700, color: _values[f.id] == o ? Colors.white : Brand.graphite)),
                  backgroundColor: Brand.surfaceAlt,
                  selected: _values[f.id] == o,
                  onSelected: (on) {
                    setState(() => _values[f.id] = on ? o : null);
                    state.didChange(on ? o : null);
                  },
                ),
            ]),
            if (state.hasError)
              Padding(padding: const EdgeInsets.only(top: 6), child: Text(state.errorText!, style: const TextStyle(color: Brand.red, fontSize: 12.5, fontWeight: FontWeight.w600))),
          ]),
        );
      case 'checkbox':
        return SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: Text(f.label, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
          value: _values[f.id] == true,
          onChanged: (v) => setState(() => _values[f.id] = v),
        );
      case 'date':
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          TextFormField(
            controller: _ctrl(f.id),
            keyboardType: TextInputType.datetime,
            inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[\d.]')), LengthLimitingTextInputFormatter(10)],
            decoration: InputDecoration(labelText: label, hintText: tr('ДД.ММ.ГГГГ'), suffixIcon: Icon(Icons.event_outlined, color: Brand.slate)),
            validator: (v) {
              final r = requiredText(v);
              if (r != null) return r;
              if (v != null && v.trim().isNotEmpty && _isoDate(v) == null) return tr('Дата в формате ДД.ММ.ГГГГ');
              return null;
            },
          ),
          const SizedBox(height: 8),
          Wrap(spacing: 6, runSpacing: 6, children: [
            for (final (text, days) in [(tr('через неделю'), 7), (tr('через 2 недели'), 14), (tr('через месяц'), 30)])
              ActionChip(
                label: Text(text, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: Brand.primaryInk)),
                backgroundColor: Brand.primaryTint,
                onPressed: () {
                  final d = DateTime.now().add(Duration(days: days));
                  _ctrl(f.id).text = '${d.day.toString().padLeft(2, '0')}.${d.month.toString().padLeft(2, '0')}.${d.year}';
                },
              ),
          ]),
        ]);
      case 'number':
        return TextFormField(
          controller: _ctrl(f.id),
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[\d.,]'))],
          decoration: InputDecoration(labelText: label, suffixText: f.unit, hintText: f.hint),
          validator: (v) {
            final r = requiredText(v);
            if (r != null) return r;
            if (v != null && v.trim().isNotEmpty && double.tryParse(v.replaceAll(',', '.')) == null) return tr('Введите число');
            return null;
          },
        );
      case 'multiline':
        return TextFormField(
          controller: _ctrl(f.id),
          minLines: 2,
          maxLines: 8,
          textCapitalization: TextCapitalization.sentences,
          decoration: InputDecoration(labelText: label, hintText: f.hint, alignLabelWithHint: true),
          validator: requiredText,
        );
      default:
        return TextFormField(
          controller: _ctrl(f.id),
          textCapitalization: TextCapitalization.sentences,
          decoration: InputDecoration(labelText: label, hintText: f.hint, suffixText: f.unit),
          validator: requiredText,
        );
    }
  }
}
