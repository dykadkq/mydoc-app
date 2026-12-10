import 'package:material_ui/material_ui.dart';

import '../../api/api.dart';
import '../../api/models.dart';
import '../../state/app_state.dart';
import '../format.dart';
import '../motion.dart';
import '../theme.dart';
import '../widgets.dart';
import 'catalog.dart';
import 'package:mydoc_app/l10n/l10n.dart';

/// Booking in steps: clinic → branch → service → doctor → date and time → confirm.
/// Steps already known (from a doctor card, a direction tile or a repeat-visit card) are skipped.
/// With [move] set, only a new date and time are chosen and the visit is rescheduled.
class BookingFlow extends StatefulWidget {
  const BookingFlow({super.key, this.move, this.clinic, this.branch, this.doctor, this.category, this.service, this.date, this.forChild});

  final Appointment? move;

  /// Booking a child: the clinic is the child's and the visit goes to the child's card.
  final Child? forChild;
  final ClinicRef? clinic;
  final Branch? branch;
  final DoctorItem? doctor;
  final String? category;

  /// With [doctor] also set, the flow opens right at the date and time.
  final ServiceItem? service;
  final String? date;

  @override
  State<BookingFlow> createState() => _BookingFlowState();
}

enum _Step { clinic, branch, service, doctor, time, confirm, done }

class _BookingFlowState extends State<BookingFlow> {
  final List<_Step> _history = [];
  late _Step _step;

  ClinicRef? _clinic;
  Branch? _branch;
  ServiceItem? _service;
  DoctorItem? _doctor;
  late final bool _doctorPreset = widget.doctor != null;
  String? _date;
  String? _time;
  Appointment? _result;
  bool _busy = false;
  String _idemKey = Api.newIdempotencyKey();

  /// Who the visit is for: null is the patient, otherwise a child's card id.
  late int? _forPatientId = widget.forChild?.id;
  late final Future<List<Child>> _children = _loadChildren();

  Future<List<Child>> _loadChildren() async {
    try {
      return ((await _api.get('/patient/children')) as List).map((e) => Child.fromJson(Json.from(e as Map))).toList();
    } catch (_) {
      return const [];
    }
  }

  Api get _api => AppScope.read(context).api;
  bool get _isMove => widget.move != null;

  @override
  void initState() {
    super.initState();
    final m = widget.move;
    if (m != null) {
      _clinic = ClinicRef(id: m.clinicId, name: m.clinicName);
      _branch = Branch(m.branchId, m.branchName);
      final s = m.services.first;
      _service = ServiceItem(id: s.id, name: m.serviceNames, categoryName: '', price: m.total, priceFrom: m.total, priceTo: m.total, durationMin: 0);
      _doctor = DoctorItem(id: m.doctorId, name: m.doctorName, position: '');
      _step = _Step.time;
      return;
    }
    _clinic = widget.clinic;
    _branch = widget.branch;
    _doctor = widget.doctor;
    _service = widget.doctor == null ? null : widget.service;
    _date = widget.date;
    if (_clinic == null && widget.forChild != null) _clinic = ClinicRef(id: widget.forChild!.clinicId, name: widget.forChild!.clinicName);
    _step = _clinic == null
        ? _Step.clinic
        : _branch == null
            ? _Step.branch
            : _service == null
                ? _Step.service
                : _Step.time;
  }

  void _go(_Step next, {bool remember = true}) {
    setState(() {
      if (remember) _history.add(_step);
      _step = next;
    });
  }

  bool _back() {
    if (_step == _Step.done || _history.isEmpty) return false;
    setState(() => _step = _history.removeLast());
    return true;
  }

  String get _title => switch (_step) {
        _Step.clinic => tr('Клиника'),
        _Step.branch => tr('Филиал'),
        _Step.service => _doctorPreset ? tr('Услуга у врача') : tr('Услуга'),
        _Step.doctor => tr('Врач'),
        _Step.time => _isMove ? tr('Новое время') : tr('Дата и время'),
        _Step.confirm => _isMove ? tr('Перенос записи') : tr('Проверьте запись'),
        _Step.done => '',
      };

  Future<void> _submit() async {
    setState(() => _busy = true);
    try {
      if (_isMove) {
        final m = widget.move!;
        final r = await _api.patch('/patient/clinics/${m.clinicId}/appointments/${m.id}', {'date': _date, 'time': _time});
        _result = Appointment.fromJson(Json.from(r as Map));
      } else {
        final app = AppScope.read(context);
        final r = Json.from(await _api.post(
          '/patient/clinics/${_clinic!.id}/appointments',
          {'branchId': _branch!.id, 'serviceId': _service!.id, 'doctorId': _doctor!.id, 'date': _date, 'time': _time, 'patientId': ?_forPatientId},
          {'Idempotency-Key': _idemKey},
        ) as Map);
        _result = Appointment.fromJson(Json.from(r['appointment'] as Map));
        if (r['session'] != null) await app.replaceSession(r['session']);
      }
      if (!mounted) return;
      _history.clear();
      setState(() => _step = _Step.done);
    } catch (e) {
      if (!mounted) return;
      showMessage(context, errorText(e), error: true);
      if (e is ApiException && e.status == 409) {
        // The slot was taken meanwhile: back to the time grid with fresh data.
        setState(() {
          _time = null;
          _idemKey = Api.newIdempotencyKey();
          _step = _Step.time;
          _history.removeWhere((s) => s == _Step.time || s == _Step.confirm);
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final done = _step == _Step.done;
    return PopScope(
      canPop: _history.isEmpty || done,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _back();
      },
      child: Scaffold(
        backgroundColor: done ? Brand.surface : Brand.bg,
        appBar: done
            ? null
            : AppBar(
                title: Text(_title),
                leading: IconButton(
                  icon: const Icon(Icons.arrow_back_rounded),
                  onPressed: () {
                    if (!_back()) Navigator.pop(context);
                  },
                ),
              ),
        body: AnimatedSwitcher(
          duration: const Duration(milliseconds: 220),
          child: KeyedSubtree(key: ValueKey(_step), child: _body()),
        ),
      ),
    );
  }

  Widget _body() {
    switch (_step) {
      case _Step.clinic:
        return _clinicStep();
      case _Step.branch:
        return _branchStep();
      case _Step.service:
        return _ServiceStep(
          initialCategory: widget.category,
          load: () async => ((await _api.get('/clinics/${_clinic!.id}/branches/${_branch!.id}/services',
                  query: {'doctorId': _doctorPreset ? '${_doctor!.id}' : null})) as List)
              .map((e) => ServiceItem.fromJson(Json.from(e as Map)))
              .toList(),
          onPick: (s) {
            _service = s;
            _date = null;
            if (_doctorPreset) {
              _go(_Step.time);
            } else {
              _doctor = null;
              _go(_Step.doctor);
            }
          },
        );
      case _Step.doctor:
        return _doctorStep();
      case _Step.time:
        return _TimeStep(
          key: ValueKey('${_doctor!.id}-${_service!.id}'),
          doctor: _doctor!,
          service: _service!,
          isMove: _isMove,
          initialDate: _date,
          onWait: _isMove
              ? null
              : (date) => _api.post('/patient/waitlist', {
                    'clinicId': _clinic!.id,
                    'branchId': _branch!.id,
                    'doctorId': _doctor!.id,
                    'serviceId': _service!.id,
                    'date': date,
                  }),
          load: (date) async => Slots.fromJson(Json.from(await _api.get(
            '/clinics/${_clinic!.id}/branches/${_branch!.id}/slots',
            query: {'serviceId': '${_service!.id}', 'doctorId': '${_doctor!.id}', 'date': date},
          ) as Map)),
          onPick: (date, time) {
            _date = date;
            _time = time;
            _idemKey = Api.newIdempotencyKey();
            _go(_Step.confirm);
          },
        );
      case _Step.confirm:
        return _confirmStep();
      case _Step.done:
        return _doneStep();
    }
  }

  Widget _clinicStep() {
    return Loadable<List<ClinicRef>>(
      load: () async => ((await _api.get('/patient/clinics')) as List).map((e) => ClinicRef.fromJson(Json.from(e as Map))).toList(),
      loadingText: tr('Загружаем клиники…'),
      builder: (context, list, _) => ListView(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
        children: [
          Text(tr('Все клиники, подключённые к MyDoc'), style: T.caption.copyWith(fontSize: 14)),
          const SizedBox(height: 14),
          for (final (i, c) in list.indexed) ...[
            Panel(
              onTap: () {
                _clinic = c;
                _branch = null;
                _go(_Step.branch);
              },
              child: Row(children: [
                TintIcon(Icons.local_hospital_outlined, tint: tintAt(i).$1, color: tintAt(i).$2, size: 50, round: false),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      Flexible(child: Text(c.name, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5))),
                      if (c.isDemo) ...[const SizedBox(width: 6), const DemoBadge()],
                    ]),
                    const SizedBox(height: 2),
                    Text(c.hasCard ? tr('У вас есть карточка') : tr('Первая запись: карточка создастся по ИИН'), style: T.caption),
                  ]),
                ),
                Icon(Icons.chevron_right_rounded, color: Brand.mist),
              ]),
            ),
            const SizedBox(height: 12),
          ],
        ],
      ),
    );
  }

  Widget _branchStep() {
    return Loadable<List<Branch>>(
      load: () async => ((await _api.get('/clinics/${_clinic!.id}/branches')) as List).map((e) => Branch.fromJson(Json.from(e as Map))).toList(),
      loadingText: tr('Загружаем филиалы…'),
      builder: (context, list, _) {
        if (list.length == 1) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted && _step == _Step.branch) {
              _branch = list.first;
              _go(_Step.service, remember: false);
            }
          });
          return const LoadingView();
        }
        if (list.isEmpty) return EmptyState(icon: Icons.store_mall_directory_outlined, title: tr('Нет доступных филиалов'));
        return ListView(
          padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
          children: [
            for (final b in list) ...[
              Panel(
                onTap: () {
                  _branch = b;
                  _go(_Step.service);
                },
                child: Row(children: [
                  const TintIcon(Icons.place_outlined, size: 46, round: false),
                  const SizedBox(width: 14),
                  Expanded(child: Text(b.name, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5))),
                  Icon(Icons.chevron_right_rounded, color: Brand.mist),
                ]),
              ),
              const SizedBox(height: 12),
            ],
          ],
        );
      },
    );
  }

  Widget _doctorStep() {
    return Loadable<List<DoctorItem>>(
      load: () async => ((await _api.get('/clinics/${_clinic!.id}/branches/${_branch!.id}/doctors', query: {'serviceId': '${_service!.id}'})) as List)
          .map((e) => DoctorItem.fromJson(Json.from(e as Map)))
          .toList(),
      loadingText: tr('Ищем врачей со свободным временем…'),
      builder: (context, list, _) {
        if (list.isEmpty) {
          return EmptyState(icon: Icons.event_busy_outlined, title: tr('Свободного времени нет'), subtitle: tr('Попробуйте другую услугу или филиал.'));
        }
        return ListView.separated(
          padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
          itemCount: list.length,
          separatorBuilder: (_, _) => const SizedBox(height: 12),
          itemBuilder: (_, i) => DoctorCard(
            d: list[i],
            buttonLabel: tr('Выбрать время'),
            onBook: () {
              _doctor = list[i];
              _date = null;
              _go(_Step.time);
            },
          ),
        );
      },
    );
  }

  Widget _summary() {
    Widget line(IconData icon, String title, String text) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 7),
          child: Row(children: [
            TintIcon(icon, size: 40, round: false),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: T.small),
                Text(text, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, height: 1.3)),
              ]),
            ),
          ]),
        );
    return Panel(
      padding: const EdgeInsets.all(18),
      child: Column(children: [
        Row(children: [
          Avatar(name: _doctor!.name, photo: _doctor!.photo, size: 56, radius: 18),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(_doctor!.name, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5)),
              if (_doctor!.position.isNotEmpty) Text(_doctor!.position, style: T.caption),
            ]),
          ),
        ]),
        const SizedBox(height: 12),
        const Divider(),
        const SizedBox(height: 6),
        line(Icons.event_outlined, tr('Когда'), '${longDate(_date!)}, $_time'),
        line(Icons.medical_services_outlined, tr('Услуга'), _service!.name),
        line(Icons.place_outlined, tr('Где'), '${_clinic!.name}, ${_branch!.name}'),
        if (!_isMove) line(Icons.payments_outlined, tr('Стоимость'), money(_doctor!.price ?? _service!.price)),
      ]),
    );
  }

  Widget _confirmStep() {
    return Column(children: [
      Expanded(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 4, 20, 16),
          children: [
            if (_isMove) ...[
              InfoBanner(text: tr('Было: {0}, {1}. Старое время освободится.', [relativeDay(widget.move!.date), widget.move!.timeFrom]), icon: Icons.history_rounded),
              const SizedBox(height: 12),
            ],
            _summary(),
            const SizedBox(height: 12),
            if (!_isMove)
              FutureBuilder<List<Child>>(
                future: _children,
                builder: (context, snap) {
                  final kids = (snap.data ?? const <Child>[]).where((c) => c.clinicId == _clinic!.id).toList();
                  if (kids.isEmpty) return const SizedBox.shrink();
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: Panel(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(tr('Для кого запись'), style: T.bodyStrong),
                        const SizedBox(height: 10),
                        Wrap(spacing: 8, runSpacing: 8, children: [
                          ChoiceChip(
                            label: Text(tr('Для себя'), style: TextStyle(fontWeight: FontWeight.w700, color: _forPatientId == null ? Colors.white : Brand.graphite)),
                            selected: _forPatientId == null,
                            onSelected: (_) => setState(() => _forPatientId = null),
                          ),
                          for (final k in kids)
                            ChoiceChip(
                              avatar: Icon(Icons.child_care_rounded, size: 18, color: _forPatientId == k.id ? Colors.white : Brand.primaryInk),
                              label: Text(
                                k.age == null ? k.firstName : '${k.firstName}, ${plural(k.age!, tr('год'), tr('года'), tr('лет'))}',
                                style: TextStyle(fontWeight: FontWeight.w700, color: _forPatientId == k.id ? Colors.white : Brand.graphite),
                              ),
                              selected: _forPatientId == k.id,
                              onSelected: (_) => setState(() => _forPatientId = k.id),
                            ),
                        ]),
                      ]),
                    ),
                  );
                },
              ),
            if (!_isMove && !_clinic!.hasCard && _forPatientId == null) ...[
              InfoBanner(
                text: tr('В этой клинике у вас ещё нет карточки. Мы создадим её по данным вашей карточки из другой клиники. MyDoc сверяет ИИН, дубликата не будет.'),
                icon: Icons.badge_outlined,
                tint: Brand.amberTint,
                ink: Brand.amberInk,
              ),
              const SizedBox(height: 12),
            ],
            InfoBanner(text: tr('Клиника пришлёт подтверждение и напомнит о приёме в WhatsApp за 48 и за 2 часа.'), icon: Icons.chat_bubble_outline_rounded),
          ],
        ),
      ),
      _BottomBar(
        child: FilledButton(
          onPressed: _busy ? null : _submit,
          child: _busy
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.6, color: Colors.white))
              : Text(_isMove ? tr('Перенести запись') : tr('Записаться')),
        ),
      ),
    ]);
  }

  Widget _doneStep() {
    final a = _result!;
    return SafeArea(
      child: ListView(
        padding: const EdgeInsets.fromLTRB(24, 48, 24, 24),
        children: [
          Center(
            child: PopIn(
              child: Container(
                width: 96,
                height: 96,
                decoration: BoxDecoration(color: Brand.emeraldTint, shape: BoxShape.circle),
                child: const PopIn(delay: Duration(milliseconds: 180), child: Icon(Icons.check_rounded, size: 54, color: Brand.emerald)),
              ),
            ),
          ),
          const SizedBox(height: 22),
          Text(
            _isMove ? tr('Запись перенесена') : (a.patient != null ? tr('{0}: запись готова', [a.patient!.firstName]) : tr('Вы записаны')),
            textAlign: TextAlign.center,
            style: T.display.copyWith(fontSize: 28),
          ),
          const SizedBox(height: 6),
          Text('${longDate(a.date)}, ${a.timeFrom}', textAlign: TextAlign.center, style: T.caption.copyWith(fontSize: 16)),
          const SizedBox(height: 26),
          Panel(
            color: Brand.bg,
            child: Row(children: [
              Avatar(name: a.doctorName, photo: _doctor?.photo, size: 52, radius: 16),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(a.serviceNames, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                  Text(a.doctorName, style: T.caption),
                  Text('${a.clinicName}, ${a.branchName}', style: T.small),
                ]),
              ),
            ]),
          ),
          const SizedBox(height: 12),
          InfoBanner(text: tr('Запись уже в журнале клиники MyDoc: администратор видит её на компьютере.'), icon: Icons.sync_rounded),
          const SizedBox(height: 28),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: Text(tr('Готово'))),
        ],
      ),
    );
  }
}

class _BottomBar extends StatelessWidget {
  const _BottomBar({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      color: Brand.bg,
      child: SafeArea(top: false, minimum: const EdgeInsets.only(bottom: 12), child: Padding(padding: const EdgeInsets.fromLTRB(20, 8, 20, 4), child: child)),
    );
  }
}

class _ServiceStep extends StatefulWidget {
  const _ServiceStep({required this.load, required this.onPick, this.initialCategory});

  final Future<List<ServiceItem>> Function() load;
  final void Function(ServiceItem) onPick;
  final String? initialCategory;

  @override
  State<_ServiceStep> createState() => _ServiceStepState();
}

class _ServiceStepState extends State<_ServiceStep> {
  String _q = '';
  late String? _cat = widget.initialCategory;

  @override
  Widget build(BuildContext context) {
    return Loadable<List<ServiceItem>>(
      load: widget.load,
      loadingText: tr('Загружаем услуги…'),
      builder: (context, all, _) {
        final cats = <String>[];
        for (final s in all) {
          if (!cats.contains(s.categoryName)) cats.add(s.categoryName);
        }
        final list = all
            .where((s) => (_cat == null || s.categoryName == _cat) && (_q.isEmpty || s.name.toLowerCase().contains(_q.toLowerCase())))
            .toList();
        final groups = <String, List<ServiceItem>>{};
        for (final s in list) {
          groups.putIfAbsent(s.categoryName, () => []).add(s);
        }
        return ListView(
          padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
          children: [
            TextField(
              decoration: InputDecoration(prefixIcon: Icon(Icons.search_rounded), hintText: tr('Поиск услуги'), fillColor: Brand.surface),
              onChanged: (v) => setState(() => _q = v.trim()),
            ),
            if (cats.length > 1) ...[
              const SizedBox(height: 12),
              SizedBox(
                height: 44,
                child: ListView(scrollDirection: Axis.horizontal, children: [
                  for (final c in [null, ...cats])
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(label: Text(c ?? tr('Все')), selected: _cat == c, onSelected: (_) => setState(() => _cat = c)),
                    ),
                ]),
              ),
            ],
            if (all.isEmpty) EmptyState(icon: Icons.search_off_rounded, title: tr('Нет услуг для онлайн-записи')),
            for (final (gi, g) in groups.entries.indexed) ...[
              SectionHeader(g.key, padding: const EdgeInsets.fromLTRB(2, 20, 2, 10)),
              Panel(
                padding: EdgeInsets.zero,
                child: Column(children: [
                  for (var i = 0; i < g.value.length; i++) ...[
                    if (i > 0) const Divider(indent: 72, endIndent: 16),
                    InkWell(
                      onTap: () => widget.onPick(g.value[i]),
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(14, 14, 16, 14),
                        child: Row(children: [
                          CategoryBadge(name: g.key, index: gi, size: 44),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Text(g.value[i].name, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                              const SizedBox(height: 2),
                              Text(
                                [
                                  tr('{0} мин', [g.value[i].durationMin]),
                                  if (g.value[i].firstDate != null) tr('ближайшее {0}', [relativeDay(g.value[i].firstDate!).toLowerCase()]),
                                ].join(', '),
                                style: T.small,
                              ),
                            ]),
                          ),
                          const SizedBox(width: 8),
                          Text(
                            g.value[i].priceFrom != g.value[i].priceTo ? tr('от {0}', [money(g.value[i].priceFrom)]) : money(g.value[i].price),
                            style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14.5),
                          ),
                        ]),
                      ),
                    ),
                  ],
                ]),
              ),
            ],
          ],
        );
      },
    );
  }
}

class _TimeStep extends StatefulWidget {
  const _TimeStep({
    super.key,
    required this.load,
    required this.onPick,
    required this.doctor,
    required this.service,
    required this.isMove,
    this.initialDate,
    this.onWait,
  });

  final Future<Slots> Function(String? date) load;
  final void Function(String date, String time) onPick;

  /// Joins the waiting list for a booked-out day; null where it makes no sense (moving a visit).
  final Future<void> Function(String date)? onWait;
  final DoctorItem doctor;
  final ServiceItem service;
  final bool isMove;
  final String? initialDate;

  @override
  State<_TimeStep> createState() => _TimeStepState();
}

class _TimeStepState extends State<_TimeStep> {
  /// Day asked from the gateway; null = the first day with free time.
  late String? _requested = widget.initialDate;
  String? _shown;
  String? _time;
  List<String> _available = const [];
  final _days = List.generate(21, (i) => ymd(DateTime.now().add(Duration(days: i))));
  final Set<String> _joined = {};
  bool _joining = false;

  Future<void> _join(String day) async {
    setState(() => _joining = true);
    try {
      await widget.onWait!(day);
      if (mounted) setState(() => _joined.add(day));
    } catch (e) {
      if (mounted) showMessage(context, errorText(e), error: true);
    } finally {
      if (mounted) setState(() => _joining = false);
    }
  }

  Widget _waitPanel(String day) {
    final joined = _joined.contains(day);
    return Panel(
      padding: const EdgeInsets.all(18),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          TintIcon(Icons.event_busy_rounded, tint: Brand.coralTint, color: Brand.coralInk, size: 46, round: false),
          const SizedBox(width: 14),
          Expanded(child: Text(tr('{0} всё занято', [relativeDay(day)]), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16.5))),
        ]),
        const SizedBox(height: 12),
        Text(
          joined
              ? tr('Вы в листе ожидания. Если кто-то отменит запись, пришлём сообщение в WhatsApp, а свободное время появится на главном экране.')
              : tr('Встаньте в лист ожидания: если кто-то отменит запись, мы сразу сообщим в WhatsApp.'),
          style: T.caption.copyWith(height: 1.4),
        ),
        const SizedBox(height: 16),
        AnimatedSwitcher(
          duration: const Duration(milliseconds: 320),
          switchInCurve: Curves.easeOutBack,
          transitionBuilder: (child, a) => FadeTransition(
            opacity: a,
            child: ScaleTransition(scale: Tween(begin: 0.92, end: 1.0).animate(a), child: child),
          ),
          child: joined
              ? FilledButton.icon(
                  key: const ValueKey('joined'),
                  onPressed: null,
                  style: FilledButton.styleFrom(disabledBackgroundColor: Brand.emeraldTint, disabledForegroundColor: Brand.emeraldInk),
                  icon: const Icon(Icons.check_rounded),
                  label: Text(tr('Вы в листе ожидания')),
                )
              : FilledButton.icon(
                  key: const ValueKey('join'),
                  onPressed: _joining ? null : () => _join(day),
                  style: FilledButton.styleFrom(
                    backgroundColor: Brand.coral,
                    disabledBackgroundColor: Brand.coral.withValues(alpha: 0.75),
                    disabledForegroundColor: Colors.white,
                  ),
                  icon: _joining
                      ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white))
                      : const Icon(Icons.notifications_active_outlined),
                  label: Text(tr('Сообщить, если освободится')),
                ),
        ),
      ]),
    );
  }

  Future<Slots> _load() async {
    final s = await widget.load(_requested);
    if (mounted) {
      setState(() {
        if (s.availableDates.isNotEmpty) _available = s.availableDates;
        _shown = s.date ?? _requested;
      });
    }
    return s;
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.doctor;
    return Column(children: [
      Expanded(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(0, 4, 0, 16),
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: Panel(
                padding: const EdgeInsets.all(12),
                child: Row(children: [
                  Avatar(name: d.name, photo: d.photo, size: 72, radius: 20),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        Expanded(child: Text(shortFio(d.name), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
                        if (d.rating != null) ...[
                          const Icon(Icons.star_rounded, size: 18, color: Color(0xFFF5B301)),
                          Text(' ${d.rating}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5)),
                        ],
                      ]),
                      if (d.position.isNotEmpty) Text(d.position, style: T.caption),
                      const SizedBox(height: 4),
                      Text(widget.service.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w700, color: Brand.primaryInk, fontSize: 13.5)),
                    ]),
                  ),
                ]),
              ),
            ),
            SectionHeader(
              tr('Дата'),
              padding: const EdgeInsets.fromLTRB(22, 22, 22, 12),
              trailing: Text(_shown == null ? '' : monthYear(_shown!), style: T.small),
            ),
            DateStrip(
              days: _days,
              selected: _shown,
              enabled: _available.isEmpty ? <String>{} : _available.toSet(),
              dimOnly: widget.onWait != null,
              initialIndex: (_requested == null ? 0 : _days.indexOf(_requested!)).clamp(0, 20),
              onPick: (day) => setState(() {
                _requested = day;
                _shown = day;
                _time = null;
              }),
            ),
            SectionHeader(tr('Время'), padding: EdgeInsets.fromLTRB(22, 22, 22, 12)),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: Loadable<Slots>(
                key: ValueKey(_requested),
                compact: true,
                load: _load,
                builder: (context, s, _) {
                  if (s.times.isEmpty) {
                    final day = _shown;
                    if (s.full && widget.onWait != null && day != null) return _waitPanel(day);
                    if (_available.isEmpty) {
                      return EmptyState(icon: Icons.event_busy_outlined, title: tr('Свободного времени нет'), subtitle: tr('Выберите другого врача.'));
                    }
                    return EmptyState(
                      icon: Icons.schedule_rounded,
                      title: s.full ? tr('На этот день мест нет') : tr('Врач не принимает в этот день'),
                      subtitle: tr('Выберите другую дату.'),
                    );
                  }
                  final groups = [
                    (tr('Утро'), s.times.where((t) => t.compareTo('12:00') < 0).toList()),
                    (tr('День'), s.times.where((t) => t.compareTo('12:00') >= 0 && t.compareTo('17:00') < 0).toList()),
                    (tr('Вечер'), s.times.where((t) => t.compareTo('17:00') >= 0).toList()),
                  ];
                  return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(tr('Приём {0} мин', [s.durationMin]), style: T.small),
                    for (final (label, times) in groups)
                      if (times.isNotEmpty) ...[
                        const SizedBox(height: 14),
                        Text(label, style: TextStyle(fontWeight: FontWeight.w700, color: Brand.slate, fontSize: 13)),
                        const SizedBox(height: 8),
                        Wrap(spacing: 8, runSpacing: 8, children: [
                          for (final t in times)
                            ChoiceChip(
                              label: Text(t, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: _time == t ? Colors.white : Brand.graphite)),
                              selected: _time == t,
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                              onSelected: (_) => setState(() => _time = t),
                            ),
                        ]),
                      ],
                  ]);
                },
              ),
            ),
          ],
        ),
      ),
      _BottomBar(
        child: FilledButton(
          onPressed: _time == null || _shown == null ? null : () => widget.onPick(_shown!, _time!),
          child: Text(_time == null ? tr('Выберите время') : (widget.isMove ? tr('Перенести на {0}', [_time]) : tr('Записаться на {0}', [_time]))),
        ),
      ),
    ]);
  }
}
