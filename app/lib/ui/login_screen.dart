import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../api/models.dart';
import '../state/app_state.dart';
import 'format.dart';
import 'theme.dart';
import 'widgets.dart';

/// Formats 10 digits after +7 as "XXX XXX XX XX".
class PhoneFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    var d = newValue.text.replaceAll(RegExp(r'\D'), '');
    if (d.length == 11 && (d.startsWith('7') || d.startsWith('8'))) d = d.substring(1);
    if (d.length > 10) d = d.substring(0, 10);
    final b = StringBuffer();
    for (var i = 0; i < d.length; i++) {
      if (i == 3 || i == 6 || i == 8) b.write(' ');
      b.write(d[i]);
    }
    final t = b.toString();
    return TextEditingValue(text: t, selection: TextSelection.collapsed(offset: t.length));
  }
}

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key, this.initialRole = 'patient'});

  final String initialRole;

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  late String _role = widget.initialRole;
  bool _byCode = false;
  bool _codeSent = false;
  bool _busy = false;
  bool _showPassword = false;
  String? _error;
  final _phone = TextEditingController();
  final _password = TextEditingController();
  final _code = TextEditingController();

  String get _phoneDigits => '7${_phone.text.replaceAll(RegExp(r'\D'), '')}';
  bool get _phoneOk => _phoneDigits.length == 11;
  bool get _isDoctor => _role == 'doctor';
  bool get _isManager => _role == 'manager';

  @override
  void dispose() {
    _phone.dispose();
    _password.dispose();
    _code.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() action) async {
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action();
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submit() async {
    final app = AppScope.read(context);
    if (!_phoneOk) {
      setState(() => _error = 'Введите номер полностью: 10 цифр после +7.');
      return;
    }
    if (_isDoctor && _byCode) {
      if (!_codeSent) {
        await _run(() async {
          final demoCode = await app.requestDoctorCode(_phoneDigits);
          setState(() => _codeSent = true);
          if (!mounted) return;
          if (demoCode != null) {
            _code.text = demoCode;
            showMessage(context, 'Демо-режим: код $demoCode подставлен. В рабочем режиме он приходит в WhatsApp.');
          } else {
            showMessage(context, 'Код отправлен в WhatsApp');
          }
        });
        return;
      }
      await _run(() => app.verifyDoctorCode(_phoneDigits, _code.text.trim()));
      return;
    }
    if (_password.text.isEmpty) {
      setState(() => _error = 'Введите пароль.');
      return;
    }
    await _run(() => _isManager
        ? app.loginManager(_phoneDigits, _password.text)
        : _isDoctor
            ? app.loginDoctor(_phoneDigits, _password.text)
            : app.loginPatient(_phoneDigits, _password.text));
  }

  Future<void> _forgotPassword() async {
    if (!_phoneOk) {
      setState(() => _error = 'Сначала введите номер телефона.');
      return;
    }
    final app = AppScope.read(context);
    await _run(() async {
      final demo = await app.requestPassword(_phoneDigits);
      if (!mounted) return;
      if (demo != null) {
        _password.text = demo;
        await showDialog<void>(
          context: context,
          builder: (c) => AlertDialog(
            title: const Text('Пароль для входа'),
            content: Text('Демо-режим: пароль показан здесь и уже подставлен в поле.\n\n$demo\n\nВ рабочем режиме он приходит только в WhatsApp на этот номер.'),
            actionsPadding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
            actions: [FilledButton(onPressed: () => Navigator.pop(c), style: FilledButton.styleFrom(minimumSize: const Size(0, 46)), child: const Text('Понятно'))],
          ),
        );
      } else {
        showMessage(context, 'Если номер есть в базе клиники, пароль придёт в WhatsApp');
      }
    });
  }

  void _fillDemo(DemoAccount a) {
    setState(() {
      _role = a.role;
      _byCode = false;
      _codeSent = false;
      _error = null;
      _phone.text = PhoneFormatter().formatEditUpdate(TextEditingValue.empty, TextEditingValue(text: a.phone)).text;
      _password.text = a.password;
    });
  }

  void _switchRole() => setState(() {
        _role = _role == 'patient' ? 'doctor' : 'patient';
        _byCode = false;
        _codeSent = false;
        _error = null;
        _password.clear();
      });

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final meta = app.meta;
    final demo = meta != null && meta.demo ? meta.demoAccounts.where((a) => a.role == _role).toList() : const <DemoAccount>[];

    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(backgroundColor: Colors.white, automaticallyImplyLeading: Navigator.of(context).canPop()),
      body: SafeArea(
        top: false,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: ListView(
              padding: const EdgeInsets.fromLTRB(24, 4, 24, 24),
              children: [
                Align(
                  alignment: Alignment.centerLeft,
                  child: switch (_role) {
                    'doctor' => const TintIcon(Icons.medical_services_outlined, size: 56, tint: Brand.coralTint, color: Brand.coralInk, round: false),
                    'manager' => const TintIcon(Icons.insights_rounded, size: 56, tint: Brand.emeraldTint, color: Brand.emeraldInk, round: false),
                    _ => const TintIcon(Icons.person_outline_rounded, size: 56, round: false),
                  },
                ),
                const SizedBox(height: 18),
                Text(
                  switch (_role) { 'doctor' => 'Вход для врача', 'manager' => 'Вход для руководителя', _ => 'Вход для пациента' },
                  style: T.title.copyWith(fontSize: 28),
                ),
                const SizedBox(height: 6),
                Text(
                  switch (_role) {
                    'doctor' => 'Номер WhatsApp, который клиника указала в MyDoc.',
                    'manager' => 'Загрузка врачей, выручка и неявки ваших клиник. Карточки пациентов здесь не открываются.',
                    _ => 'Номер WhatsApp, который вы оставляли в клинике.',
                  },
                  style: T.caption.copyWith(fontSize: 14.5),
                ),
                const SizedBox(height: 24),
                TextField(
                  controller: _phone,
                  keyboardType: TextInputType.phone,
                  inputFormatters: [PhoneFormatter()],
                  autofillHints: const [AutofillHints.telephoneNumber],
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                  decoration: const InputDecoration(labelText: 'Номер телефона', prefixText: '+7 ', hintText: '700 000 00 01'),
                  onChanged: (_) => setState(() => _codeSent = false),
                ),
                const SizedBox(height: 12),
                if (_isDoctor) ...[
                  SegmentedButton<bool>(
                    segments: const [
                      ButtonSegment(value: false, label: Text('Пароль')),
                      ButtonSegment(value: true, label: Text('Код в WhatsApp')),
                    ],
                    selected: {_byCode},
                    showSelectedIcon: false,
                    onSelectionChanged: (s) => setState(() {
                      _byCode = s.first;
                      _codeSent = false;
                      _error = null;
                    }),
                  ),
                  const SizedBox(height: 12),
                ],
                if (_isDoctor && _byCode)
                  (_codeSent
                      ? TextField(
                          controller: _code,
                          keyboardType: TextInputType.number,
                          maxLength: 6,
                          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                          style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, letterSpacing: 6),
                          decoration: const InputDecoration(labelText: 'Код из WhatsApp', counterText: ''),
                          onSubmitted: (_) => _submit(),
                        )
                      : const InfoBanner(text: 'Пришлём одноразовый код в WhatsApp. Он действует 5 минут.', icon: Icons.chat_bubble_outline_rounded))
                else
                  TextField(
                    controller: _password,
                    obscureText: !_showPassword,
                    autofillHints: const [AutofillHints.password],
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                    decoration: InputDecoration(
                      labelText: 'Пароль',
                      suffixIcon: IconButton(
                        icon: Icon(_showPassword ? Icons.visibility_off_outlined : Icons.visibility_outlined, color: Brand.slate),
                        onPressed: () => setState(() => _showPassword = !_showPassword),
                      ),
                    ),
                    onSubmitted: (_) => _submit(),
                  ),
                if (_error != null) ...[
                  const SizedBox(height: 12),
                  Text(_error!, style: const TextStyle(color: Brand.coralInk, fontWeight: FontWeight.w600)),
                ],
                const SizedBox(height: 22),
                FilledButton(
                  onPressed: _busy ? null : _submit,
                  child: _busy
                      ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.6, color: Colors.white))
                      : Text(_isDoctor && _byCode && !_codeSent ? 'Получить код' : 'Войти'),
                ),
                if (_role == 'patient') ...[
                  const SizedBox(height: 6),
                  TextButton.icon(
                    onPressed: _busy ? null : _forgotPassword,
                    icon: const Icon(Icons.chat_bubble_outline_rounded, size: 18),
                    label: const Text('Получить пароль в WhatsApp'),
                  ),
                  Text(
                    'Пароль создаётся при первой записи в клинику. Ещё не были у нас? Запишитесь по телефону клиники.',
                    textAlign: TextAlign.center,
                    style: T.small.copyWith(fontWeight: FontWeight.w500, height: 1.4),
                  ),
                ],
                const SizedBox(height: 8),
                TextButton(onPressed: _switchRole, child: Text(_role == 'patient' ? 'Я врач' : 'Я пациент')),
                if (demo.isNotEmpty) ...[
                  const SizedBox(height: 14),
                  _DemoAccounts(accounts: demo, onPick: _fillDemo),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _DemoAccounts extends StatelessWidget {
  const _DemoAccounts({required this.accounts, required this.onPick});

  final List<DemoAccount> accounts;
  final void Function(DemoAccount) onPick;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
      decoration: BoxDecoration(color: Brand.bg, borderRadius: BorderRadius.circular(20)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Row(children: [
            DemoBadge(),
            SizedBox(width: 8),
            Expanded(child: Text('Тестовые входы, данные вымышленные', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5))),
          ]),
          const SizedBox(height: 6),
          for (final a in accounts)
            ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              title: Text(a.label, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
              subtitle: Text('${prettyPhone(a.phone)}, пароль ${a.password}'),
              trailing: const Icon(Icons.arrow_outward_rounded, size: 18, color: Brand.turquoiseInk),
              onTap: () => onPick(a),
            ),
        ],
      ),
    );
  }
}
