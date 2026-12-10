import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../api/models.dart';
import '../state/app_state.dart';
import 'format.dart';
import 'theme.dart';
import 'widgets.dart';
import 'package:mydoc_app/l10n/l10n.dart';

/// One sign-in for patients, doctors and clinic owners. Nobody picks a role: the gateway finds the account
/// by the phone (or a staff e-mail) and the password, or by a one-time code sent to WhatsApp.
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  /// The login field takes an e-mail instead of a phone number.
  bool _email = false;
  bool _byCode = false;
  bool _codeSent = false;
  bool _busy = false;
  bool _showPassword = false;
  String? _error;
  final _login = TextEditingController();
  final _password = TextEditingController();
  final _code = TextEditingController();

  String get _loginValue => _login.text.trim();

  /// The gateway accepts +7…, 8… or 10 digits, so only the length is checked here.
  String? get _loginProblem {
    final v = _loginValue;
    if (v.isEmpty) return _email ? tr('Введите почту.') : tr('Введите номер телефона.');
    if (_email || v.contains('@')) {
      return RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(v) ? null : tr('Проверьте адрес почты.');
    }
    final d = v.replaceAll(RegExp(r'\D'), '');
    final ok = d.length == 10 || (d.length == 11 && (d.startsWith('7') || d.startsWith('8')));
    return ok ? null : tr('Номер: 10 цифр после +7.');
  }

  @override
  void dispose() {
    _login.dispose();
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
    final problem = _loginProblem;
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }
    if (_byCode && !_codeSent) {
      await _run(() async {
        final demoCode = await app.requestCode(_loginValue);
        if (!mounted) return;
        setState(() => _codeSent = true);
        if (demoCode != null) {
          _code.text = demoCode;
          showMessage(context, tr('Демо-режим: код {0} подставлен. В рабочем режиме он приходит в WhatsApp.', [demoCode]));
        } else {
          showMessage(context, tr('Если номер есть в клинике, код придёт в WhatsApp.'));
        }
      });
      return;
    }
    if (_byCode) {
      if (_code.text.trim().length < 6) {
        setState(() => _error = tr('Введите код из WhatsApp.'));
        return;
      }
      await _run(() => app.verifyCode(_loginValue, _code.text.trim()));
      return;
    }
    if (_password.text.isEmpty) {
      setState(() => _error = tr('Введите пароль.'));
      return;
    }
    await _run(() => app.login(_loginValue, _password.text));
  }

  /// Staff demo logins fill the e-mail, patients the phone: both ways get shown.
  void _fillDemo(DemoAccount a) {
    setState(() {
      _email = a.email != null;
      _byCode = false;
      _codeSent = false;
      _error = null;
      _login.text = a.email ?? prettyPhone(a.phone);
      _password.text = a.password;
    });
  }

  void _toggleEmail() => setState(() {
        _email = !_email;
        _login.clear();
        _codeSent = false;
        _error = null;
      });

  void _setByCode(bool v) => setState(() {
        _byCode = v;
        _codeSent = false;
        _error = null;
      });

  @override
  Widget build(BuildContext context) {
    final meta = AppScope.of(context).meta;
    final demo = meta != null && meta.demo ? meta.demoAccounts : const <DemoAccount>[];

    return Scaffold(
      backgroundColor: Brand.surface,
      appBar: AppBar(backgroundColor: Brand.surface, automaticallyImplyLeading: Navigator.of(context).canPop()),
      body: SafeArea(
        top: false,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: ListView(
              padding: const EdgeInsets.fromLTRB(24, 4, 24, 24),
              children: [
                const Align(alignment: Alignment.centerLeft, child: BrandMark(size: 52)),
                const SizedBox(height: 18),
                Text(tr('Вход'), style: T.title.copyWith(fontSize: 30)),
                const SizedBox(height: 6),
                Text(
                  tr('Для пациентов, врачей и руководителей клиник. Выбирать роль не нужно: приложение узнает вас по номеру или почте.'),
                  style: T.caption.copyWith(fontSize: 14.5, height: 1.4),
                ),
                const SizedBox(height: 24),
                TextField(
                  // A new field when the mode changes, so the phone or e-mail keyboard opens.
                  key: ValueKey(_email),
                  controller: _login,
                  keyboardType: _email ? TextInputType.emailAddress : TextInputType.phone,
                  autocorrect: false,
                  enableSuggestions: !_email,
                  inputFormatters: _email ? null : [FilteringTextInputFormatter.allow(RegExp(r'[0-9+ ()-]'))],
                  autofillHints: [_email ? AutofillHints.email : AutofillHints.telephoneNumber],
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                  decoration: InputDecoration(
                    labelText: _email ? tr('Почта') : tr('Номер телефона'),
                    hintText: _email ? 'name@clinic.kz' : '+7 700 000 00 01',
                    suffixIcon: Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: TextButton(
                        onPressed: _toggleEmail,
                        style: TextButton.styleFrom(foregroundColor: Brand.primaryInk, padding: const EdgeInsets.symmetric(horizontal: 10)),
                        child: Text(_email ? tr('Телефон') : tr('Почта')),
                      ),
                    ),
                  ),
                  onChanged: (_) => setState(() {
                    _codeSent = false;
                    _error = null;
                  }),
                ),
                const SizedBox(height: 12),
                SegmentedButton<bool>(
                  segments: [
                    ButtonSegment(value: false, label: Text(tr('Пароль'))),
                    ButtonSegment(value: true, label: Text(tr('Код в WhatsApp'))),
                  ],
                  selected: {_byCode},
                  showSelectedIcon: false,
                  onSelectionChanged: (s) => _setByCode(s.first),
                ),
                const SizedBox(height: 12),
                if (_byCode)
                  (_codeSent
                      ? TextField(
                          controller: _code,
                          keyboardType: TextInputType.number,
                          maxLength: 6,
                          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                          style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, letterSpacing: 6),
                          decoration: InputDecoration(labelText: tr('Код из WhatsApp'), counterText: ''),
                          onSubmitted: (_) => _submit(),
                        )
                      : InfoBanner(
                          text: tr('Пришлём одноразовый код в WhatsApp на номер, который знает клиника. Он действует 5 минут.'),
                          icon: Icons.chat_bubble_outline_rounded,
                        ))
                else
                  TextField(
                    controller: _password,
                    obscureText: !_showPassword,
                    autofillHints: const [AutofillHints.password],
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                    decoration: InputDecoration(
                      labelText: tr('Пароль'),
                      suffixIcon: IconButton(
                        icon: Icon(_showPassword ? Icons.visibility_off_outlined : Icons.visibility_outlined, color: Brand.slate),
                        onPressed: () => setState(() => _showPassword = !_showPassword),
                      ),
                    ),
                    onSubmitted: (_) => _submit(),
                  ),
                if (_error != null) ...[
                  const SizedBox(height: 12),
                  Text(_error!, style: TextStyle(color: Brand.coralInk, fontWeight: FontWeight.w600)),
                ],
                const SizedBox(height: 22),
                FilledButton(
                  onPressed: _busy ? null : _submit,
                  child: _busy
                      ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.6, color: Colors.white))
                      : Text(_byCode && !_codeSent ? tr('Получить код') : tr('Войти')),
                ),
                if (!_byCode) ...[
                  const SizedBox(height: 6),
                  TextButton(onPressed: _busy ? null : () => _setByCode(true), child: Text(tr('Нет пароля или забыли? Войти по коду'))),
                ],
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

  static String _role(String r) => switch (r) { 'doctor' => tr('Врач'), 'manager' => tr('Руководитель'), _ => tr('Пациент') };

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
      decoration: BoxDecoration(color: Brand.bg, borderRadius: BorderRadius.circular(20)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            DemoBadge(),
            SizedBox(width: 8),
            Expanded(child: Text(tr('Тестовые входы, данные вымышленные'), style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5))),
          ]),
          const SizedBox(height: 6),
          for (final a in accounts)
            ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              title: Text('${_role(a.role)}: ${a.label}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
              subtitle: Text(tr('{0}{1}, пароль {2}', [a.email != null ? tr('{0} или ', [a.email]) : '', prettyPhone(a.phone), a.password])),
              trailing: Icon(Icons.arrow_outward_rounded, size: 18, color: Brand.primaryInk),
              onTap: () => onPick(a),
            ),
        ],
      ),
    );
  }
}
