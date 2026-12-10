import 'package:mydoc_app/l10n/l10n.dart';

// DTOs returned by the gateway. Field names follow the gateway JSON (camelCase).

typedef Json = Map<String, dynamic>;

num _num(dynamic v) => v is num ? v : num.tryParse('$v') ?? 0;
int _int(dynamic v) => v is int ? v : (v is num ? v.toInt() : int.tryParse('$v') ?? 0);
String? _str(dynamic v) => v is String && v.trim().isNotEmpty ? v : null;
List<String> _strings(dynamic v) => (v as List? ?? const []).map((e) => '$e').toList();
List<Json> _list(dynamic v) => v is List ? v.whereType<Map>().map((e) => Json.from(e)).toList() : const [];

class ClinicRef {
  ClinicRef({required this.id, required this.name, this.mode = 'live', this.hasCard = true});

  factory ClinicRef.fromJson(Json j) => ClinicRef(
        id: '${j['id']}',
        name: '${j['name']}',
        mode: '${j['mode'] ?? 'live'}',
        hasCard: j['hasCard'] != false,
      );

  final String id;
  final String name;
  final String mode;
  final bool hasCard;

  bool get isDemo => mode == 'demo';

  Json toJson() => {'id': id, 'name': name, 'mode': mode, 'hasCard': hasCard};
}

class Session {
  Session({required this.token, required this.role, required this.name, required this.clinics, required this.expiresAt});

  factory Session.fromJson(Json j) => Session(
        token: '${j['token']}',
        role: '${j['role']}',
        name: '${j['name']}',
        clinics: _list(j['clinics']).map(ClinicRef.fromJson).toList(),
        expiresAt: DateTime.tryParse('${j['expiresAt']}') ?? DateTime.now(),
      );

  final String token;
  final String role;
  final String name;
  final List<ClinicRef> clinics;
  final DateTime expiresAt;

  bool get isDoctor => role == 'doctor';
  bool get isManager => role == 'manager';

  /// Who is signed in, regardless of token refreshes.
  String get identity => '$role|$name';

  Json toJson() => {
        'token': token,
        'role': role,
        'name': name,
        'clinics': clinics.map((c) => c.toJson()).toList(),
        'expiresAt': expiresAt.toIso8601String(),
      };
}

class DemoAccount {
  DemoAccount(this.role, this.phone, this.password, this.label, [this.email]);

  factory DemoAccount.fromJson(Json j) => DemoAccount('${j['role']}', '${j['phone']}', '${j['password']}', '${j['label']}', _str(j['email']));

  final String role;
  final String phone;
  final String password;
  final String label;

  /// Doctors and clinic owners may sign in with it instead of the phone.
  final String? email;
}

class Meta {
  Meta({required this.demo, required this.delivery, required this.clinics, required this.demoAccounts});

  factory Meta.fromJson(Json j) => Meta(
        demo: j['demo'] == true,
        delivery: '${j['delivery']}',
        clinics: _list(j['clinics']).map(ClinicRef.fromJson).toList(),
        demoAccounts: _list(j['demoAccounts']).map(DemoAccount.fromJson).toList(),
      );

  final bool demo;
  final String delivery;
  final List<ClinicRef> clinics;
  final List<DemoAccount> demoAccounts;
}

class Branch {
  Branch(this.id, this.name, {this.demo = false, this.address, this.phone, this.whatsapp, this.hours, this.lat, this.lon});

  factory Branch.fromJson(Json j) => Branch(
        _int(j['id']),
        '${j['name']}',
        demo: j['demo'] == true,
        address: _str(j['address']),
        phone: _str(j['phone']),
        whatsapp: _str(j['whatsapp']),
        hours: _str(j['hours']),
        lat: j['lat'] == null ? null : _num(j['lat']).toDouble(),
        lon: j['lon'] == null ? null : _num(j['lon']).toDouble(),
      );

  final int id;
  final String name;

  /// A demo clinic's branch: the address and phone are made up.
  final bool demo;

  /// Contacts come from the clinic's settings in the gateway; any of them may be missing.
  final String? address;
  final String? phone;
  final String? whatsapp;
  final String? hours;
  final double? lat;
  final double? lon;

  bool get hasPoint => lat != null && lon != null;
}

class ServiceItem {
  ServiceItem({
    required this.id,
    required this.name,
    required this.categoryName,
    required this.price,
    required this.priceFrom,
    required this.priceTo,
    required this.durationMin,
    this.firstDate,
  });

  factory ServiceItem.fromJson(Json j) => ServiceItem(
        id: _int(j['id']),
        name: '${j['name']}',
        categoryName: '${j['categoryName'] ?? tr('Другое')}',
        price: _num(j['price']),
        priceFrom: _num(j['priceFrom'] ?? j['price']),
        priceTo: _num(j['priceTo'] ?? j['price']),
        durationMin: _int(j['durationMin']),
        firstDate: j['firstDate'] as String?,
      );

  final int id;
  final String name;
  final String categoryName;
  final num price;
  final num priceFrom;
  final num priceTo;
  final int durationMin;
  final String? firstDate;
}

class DoctorItem {
  DoctorItem({required this.id, required this.name, required this.position, this.photo, this.rating, this.reviewsCount = 0, this.price, this.durationMin});

  factory DoctorItem.fromJson(Json j) => DoctorItem(
        id: _int(j['id']),
        name: '${j['name']}',
        position: '${j['position'] ?? ''}',
        photo: (j['photo'] as String?)?.trim().isEmpty == true ? null : j['photo'] as String?,
        rating: j['rating'] == null ? null : _int(j['rating']),
        reviewsCount: _int(j['reviewsCount']),
        price: j['price'] == null ? null : _num(j['price']),
        durationMin: j['durationMin'] == null ? null : _int(j['durationMin']),
      );

  final int id;
  final String name;
  final String position;

  /// Photo URL from MyDoc (`/bookingstaff`), when the clinic uploaded one.
  final String? photo;
  final int? rating;
  final int reviewsCount;
  final num? price;
  final int? durationMin;
}

class Slots {
  Slots({this.date, required this.durationMin, required this.times, required this.availableDates, this.full = false});

  factory Slots.fromJson(Json j) => Slots(
        date: j['date'] as String?,
        durationMin: _int(j['durationMin']),
        times: (j['times'] as List? ?? const []).map((e) => '$e').toList(),
        availableDates: (j['availableDates'] as List? ?? const []).map((e) => '$e').toList(),
        full: j['full'] == true,
      );

  final String? date;
  final int durationMin;
  final List<String> times;
  final List<String> availableDates;

  /// No free time although the doctor works that day: the waiting list makes sense.
  final bool full;
}

class ApptService {
  ApptService(this.id, this.name, this.price);

  final int id;
  final String name;
  final num price;
}

class PatientBrief {
  PatientBrief(this.id, this.fio, this.age);

  final int id;
  final String fio;
  final int? age;

  /// "Серикова Айсулу Ерлановна" → "Айсулу".
  String get firstName => firstNameOf(fio);
}

String firstNameOf(String fio) {
  final parts = fio.trim().split(RegExp(r'\s+'));
  return parts.length > 1 ? parts[1] : fio;
}

/// A child whose card carries the parent's phone. [access] to the child's records: none, pending, confirmed, rejected.
class Child {
  Child({required this.clinicId, required this.clinicName, required this.id, required this.name, this.age, required this.access});

  factory Child.fromJson(Json j) => Child(
        clinicId: '${j['clinicId']}',
        clinicName: '${j['clinicName']}',
        id: _int(j['id']),
        name: '${j['name']}',
        age: j['age'] == null ? null : _int(j['age']),
        access: '${j['access']}',
      );

  final String clinicId;
  final String clinicName;
  final int id;
  final String name;
  final int? age;
  final String access;

  String get firstName => firstNameOf(name);
}

/// The owner's view of a parent's request to open a child's records. The phone comes masked.
class GuardianRequest {
  GuardianRequest({required this.id, required this.childName, this.childAge, required this.parentName, required this.parentPhone, required this.status, required this.requestedAt});

  factory GuardianRequest.fromJson(Json j) => GuardianRequest(
        id: _int(j['id']),
        childName: '${j['childName']}',
        childAge: j['childAge'] == null ? null : _int(j['childAge']),
        parentName: '${j['parentName']}',
        parentPhone: '${j['parentPhone']}',
        status: '${j['status']}',
        requestedAt: DateTime.tryParse('${j['requestedAt']}')?.toLocal() ?? DateTime.now(),
      );

  final int id;
  final String childName;
  final int? childAge;
  final String parentName;
  final String parentPhone;
  final String status;
  final DateTime requestedAt;
}

class Appointment {
  Appointment({
    required this.id,
    required this.clinicId,
    required this.clinicName,
    required this.branchId,
    required this.branchName,
    required this.date,
    required this.timeFrom,
    required this.timeTo,
    required this.doctorId,
    required this.doctorName,
    this.doctorPhoto,
    required this.services,
    required this.total,
    required this.status,
    required this.statusLabel,
    required this.isPast,
    required this.canChange,
    this.patient,
    this.review,
    this.canReview = false,
  });

  factory Appointment.fromJson(Json j) {
    final p = j['patient'];
    final r = j['review'];
    return Appointment(
      id: _int(j['id']),
      clinicId: '${j['clinicId']}',
      clinicName: '${j['clinicName']}',
      branchId: _int(j['branchId']),
      branchName: '${j['branchName']}',
      date: '${j['date']}',
      timeFrom: '${j['timeFrom']}',
      timeTo: '${j['timeTo']}',
      doctorId: _int(j['doctorId']),
      doctorName: '${j['doctorName']}',
      doctorPhoto: _str(j['doctorPhoto']),
      services: _list(j['services']).map((s) => ApptService(_int(s['id']), '${s['name']}', _num(s['price']))).toList(),
      total: _num(j['total']),
      status: '${j['status']}',
      statusLabel: '${j['statusLabel']}',
      isPast: j['isPast'] == true,
      canChange: j['canChange'] == true,
      patient: p is Map ? PatientBrief(_int(p['id']), '${p['fio']}', p['age'] == null ? null : _int(p['age'])) : null,
      review: r is Map ? VisitReview(_int(r['rating']), (r['tags'] as List? ?? const []).map((e) => '$e').toList(), '${r['comment'] ?? ''}') : null,
      canReview: j['canReview'] == true,
    );
  }

  final int id;
  final String clinicId;
  final String clinicName;
  final int branchId;
  final String branchName;
  final String date;
  final String timeFrom;
  final String timeTo;
  final int doctorId;
  final String doctorName;
  final String? doctorPhoto;
  final List<ApptService> services;
  final num total;
  final String status;
  final String statusLabel;
  final bool isPast;
  final bool canChange;
  final PatientBrief? patient;

  /// Past visits: the patient's own rating, and whether the visit can be rated (again).
  final VisitReview? review;
  final bool canReview;

  bool get isCancelled => status == 'cancelled';
  String get serviceNames => services.map((s) => s.name).join(', ');
}

class VisitSection {
  VisitSection(this.title, this.text);

  final String title;
  final String text;
}

class Visit {
  Visit({
    required this.id,
    required this.clinicName,
    required this.branchName,
    required this.date,
    required this.doctorName,
    required this.services,
    required this.sections,
    this.appointmentId,
    this.clinicId = '',
    this.demo = false,
  });

  factory Visit.fromJson(Json j) => Visit(
        id: _int(j['id']),
        clinicId: '${j['clinicId'] ?? ''}',
        demo: j['demo'] == true,
        clinicName: '${j['clinicName']}',
        branchName: '${j['branchName']}',
        date: '${j['date']}',
        doctorName: '${j['doctorName']}',
        appointmentId: j['appointmentId'] == null ? null : _int(j['appointmentId']),
        services: (j['services'] as List? ?? const []).map((e) => '$e').toList(),
        sections: _list(j['sections']).map((s) => VisitSection('${s['title']}', '${s['text']}')).toList(),
      );

  final int id;
  final String clinicId;

  /// From a fictional demo clinic: the PDF says so.
  final bool demo;
  final String clinicName;
  final String branchName;
  final String date;
  final String doctorName;
  final int? appointmentId;
  final List<String> services;
  final List<VisitSection> sections;
}

class PatientInfo {
  PatientInfo({required this.id, required this.fio, this.dob, this.age, this.sex, this.phone, this.iin});

  factory PatientInfo.fromJson(Json j) => PatientInfo(
        id: _int(j['id']),
        fio: '${j['fio']}',
        dob: j['dob'] as String?,
        age: j['age'] == null ? null : _int(j['age']),
        sex: j['sex'] as String?,
        phone: j['phone'] as String?,
        iin: j['iin'] as String?,
      );

  final int id;
  final String fio;
  final String? dob;
  final int? age;
  final String? sex;
  final String? phone;
  final String? iin;
}

class PatientCard {
  PatientCard(this.patient, this.appointments, this.visits);

  factory PatientCard.fromJson(Json j) => PatientCard(
        PatientInfo.fromJson(Json.from(j['patient'] as Map)),
        _list(j['appointments']).map(Appointment.fromJson).toList(),
        _list(j['visits']).map(Visit.fromJson).toList(),
      );

  final PatientInfo patient;
  final List<Appointment> appointments;
  final List<Visit> visits;
}

class DoctorClinic {
  DoctorClinic(this.id, this.name, this.mode, this.branches);

  factory DoctorClinic.fromJson(Json j) =>
      DoctorClinic('${j['id']}', '${j['name']}', '${j['mode']}', _list(j['branches']).map(Branch.fromJson).toList());

  final String id;
  final String name;
  final String mode;
  final List<Branch> branches;
}

class Schedule {
  Schedule(this.date, this.workHours, this.appointments);

  factory Schedule.fromJson(Json j) => Schedule(
        '${j['date']}',
        _list(j['workHours']).map((w) => '${w['from']}–${w['to']}').toList(),
        _list(j['appointments']).map(Appointment.fromJson).toList(),
      );

  final String date;
  final List<String> workHours;
  final List<Appointment> appointments;
}

class TemplateField {
  TemplateField({required this.id, required this.label, required this.type, this.required = false, this.options = const [], this.unit, this.hint});

  factory TemplateField.fromJson(Json j) => TemplateField(
        id: '${j['id']}',
        label: '${j['label']}',
        type: '${j['type']}',
        required: j['required'] == true,
        options: (j['options'] as List? ?? const []).map((e) => '$e').toList(),
        unit: j['unit'] as String?,
        hint: j['hint'] as String?,
      );

  final String id;
  final String label;
  final String type;
  final bool required;
  final List<String> options;
  final String? unit;
  final String? hint;
}

class TemplateGroup {
  TemplateGroup(this.number, this.name, this.fields);

  factory TemplateGroup.fromJson(Json j) =>
      TemplateGroup(_int(j['num']), '${j['name']}', _list(j['fields']).map(TemplateField.fromJson).toList());

  final int number;
  final String name;
  final List<TemplateField> fields;
}

class ProtocolTemplate {
  ProtocolTemplate(this.id, this.name, this.kind, this.groups);

  factory ProtocolTemplate.fromJson(Json j) =>
      ProtocolTemplate('${j['id']}', '${j['name']}', '${j['kind']}', _list(j['groups']).map(TemplateGroup.fromJson).toList());

  final String id;
  final String name;
  final String kind;
  final List<TemplateGroup> groups;
}


/// A repeat visit the doctor recommended in a protocol, with free times of that day: booking takes one tap.
class FollowUp {
  FollowUp({
    required this.id,
    required this.clinicId,
    required this.clinicName,
    required this.branchId,
    required this.branchName,
    required this.doctorId,
    required this.doctorName,
    required this.doctorPosition,
    this.doctorPhoto,
    required this.serviceId,
    required this.serviceName,
    required this.price,
    required this.durationMin,
    required this.visitDate,
    required this.recommendedDate,
    required this.overdue,
    required this.slotDate,
    required this.times,
  });

  factory FollowUp.fromJson(Json j) => FollowUp(
        id: '${j['id']}',
        clinicId: '${j['clinicId']}',
        clinicName: '${j['clinicName']}',
        branchId: _int(j['branchId']),
        branchName: '${j['branchName'] ?? ''}',
        doctorId: _int(j['doctorId']),
        doctorName: '${j['doctorName']}',
        doctorPosition: '${j['doctorPosition'] ?? ''}',
        doctorPhoto: _str(j['doctorPhoto']),
        serviceId: _int(j['serviceId']),
        serviceName: '${j['serviceName']}',
        price: _num(j['price']),
        durationMin: _int(j['durationMin']),
        visitDate: '${j['visitDate']}',
        recommendedDate: '${j['recommendedDate']}',
        overdue: j['overdue'] == true,
        slotDate: '${j['slotDate']}',
        times: _strings(j['times']),
      );

  final String id;
  final String clinicId;
  final String clinicName;
  final int branchId;
  final String branchName;
  final int doctorId;
  final String doctorName;
  final String doctorPosition;
  final String? doctorPhoto;
  final int serviceId;
  final String serviceName;
  final num price;
  final int durationMin;
  final String visitDate;
  final String recommendedDate;
  final bool overdue;
  final String slotDate;
  final List<String> times;

  DoctorItem get doctor => DoctorItem(id: doctorId, name: doctorName, position: doctorPosition, photo: doctorPhoto, price: price, durationMin: durationMin);
  ServiceItem get service => ServiceItem(
        id: serviceId,
        name: serviceName,
        categoryName: '',
        price: price,
        priceFrom: price,
        priceTo: price,
        durationMin: durationMin,
      );
}

/// A waiting-list request: the doctor's day was full; `offered` means time has freed up.
class WaitEntry {
  WaitEntry({
    required this.id,
    required this.clinicId,
    required this.clinicName,
    required this.branchId,
    required this.doctorId,
    required this.doctorName,
    required this.doctorPosition,
    this.doctorPhoto,
    required this.serviceId,
    required this.serviceName,
    this.price,
    this.durationMin,
    required this.date,
    required this.status,
    required this.times,
  });

  factory WaitEntry.fromJson(Json j) => WaitEntry(
        id: '${j['id']}',
        clinicId: '${j['clinicId']}',
        clinicName: '${j['clinicName']}',
        branchId: _int(j['branchId']),
        doctorId: _int(j['doctorId']),
        doctorName: '${j['doctorName']}',
        doctorPosition: '${j['doctorPosition'] ?? ''}',
        doctorPhoto: _str(j['doctorPhoto']),
        serviceId: _int(j['serviceId']),
        serviceName: '${j['serviceName']}',
        price: j['price'] == null ? null : _num(j['price']),
        durationMin: j['durationMin'] == null ? null : _int(j['durationMin']),
        date: '${j['date']}',
        status: '${j['status']}',
        times: _strings(j['times']),
      );

  final String id;
  final String clinicId;
  final String clinicName;
  final int branchId;
  final int doctorId;
  final String doctorName;
  final String doctorPosition;
  final String? doctorPhoto;
  final int serviceId;
  final String serviceName;
  final num? price;
  final int? durationMin;
  final String date;
  final String status;
  final List<String> times;

  bool get isOffered => status == 'offered' && times.isNotEmpty;
}

// ---------- clinic owner ----------

/// One event of the audit log: who did what. Patients appear only as numbers.
class AuditItem {
  AuditItem({required this.action, required this.time, required this.title, required this.actor, required this.actorRole, this.patientId});

  factory AuditItem.fromJson(Json j) => AuditItem(
        action: '${j['action']}',
        time: '${j['time']}',
        title: '${j['title']}',
        actor: '${j['actor']}',
        actorRole: '${j['actorRole']}',
        patientId: j['patientId'] == null ? null : _int(j['patientId']),
      );

  final String action;
  final String time;
  final String title;
  final String actor;
  final String actorRole;
  final int? patientId;
}

class ManagerClinic {
  ManagerClinic(this.id, this.name, this.mode, this.branches);

  factory ManagerClinic.fromJson(Json j) =>
      ManagerClinic('${j['id']}', '${j['name']}', '${j['mode']}', _list(j['branches']).map(Branch.fromJson).toList());

  final String id;
  final String name;
  final String mode;
  final List<Branch> branches;
}

class DoctorLoad {
  DoctorLoad({
    required this.id,
    required this.name,
    required this.position,
    this.photo,
    required this.workMin,
    required this.bookedMin,
    required this.freeMin,
    required this.visits,
    required this.revenue,
    required this.load,
  });

  factory DoctorLoad.fromJson(Json j) => DoctorLoad(
        id: _int(j['id']),
        name: '${j['name']}',
        position: '${j['position'] ?? ''}',
        photo: _str(j['photo']),
        workMin: _int(j['workMin']),
        bookedMin: _int(j['bookedMin']),
        freeMin: _int(j['freeMin']),
        visits: _int(j['visits']),
        revenue: _num(j['revenue']),
        load: _num(j['load']).toDouble(),
      );

  final int id;
  final String name;
  final String position;
  final String? photo;
  final int workMin;
  final int bookedMin;
  final int freeMin;
  final int visits;
  final num revenue;
  final double load;
}

class DayPulse {
  DayPulse({
    required this.date,
    required this.isToday,
    required this.load,
    required this.freeMin,
    required this.extraVisits,
    this.nextFreeDoctor,
    this.nextFreeTime,
    required this.revenueExpected,
    required this.counts,
    required this.doctors,
    required this.waitlist,
  });

  factory DayPulse.fromJson(Json j) {
    final next = j['nextFree'];
    return DayPulse(
      date: '${j['date']}',
      isToday: j['isToday'] == true,
      load: _num(j['load']).toDouble(),
      freeMin: _int(j['freeMin']),
      extraVisits: _int(j['extraVisits']),
      nextFreeDoctor: next is Map ? '${next['doctorName']}' : null,
      nextFreeTime: next is Map ? '${next['time']}' : null,
      revenueExpected: _num(j['revenueExpected']),
      counts: Map<String, int>.from((j['counts'] as Map? ?? const {}).map((k, v) => MapEntry('$k', _int(v)))),
      doctors: _list(j['doctors']).map(DoctorLoad.fromJson).toList(),
      waitlist: _int(j['waitlist']),
    );
  }

  final String date;
  final bool isToday;
  final double load;
  final int freeMin;
  final int extraVisits;
  final String? nextFreeDoctor;
  final String? nextFreeTime;
  final num revenueExpected;
  final Map<String, int> counts;
  final List<DoctorLoad> doctors;
  final int waitlist;

  int count(String k) => counts[k] ?? 0;
}

class WeekDay {
  WeekDay(this.date, this.visits, this.done, this.noShows, this.cancelled, this.revenue);

  factory WeekDay.fromJson(Json j) =>
      WeekDay('${j['date']}', _int(j['visits']), _int(j['done']), _int(j['noShows']), _int(j['cancelled']), _num(j['revenue']));

  final String date;
  final int visits;
  final int done;
  final int noShows;
  final int cancelled;
  final num revenue;
}

class TopService {
  TopService(this.name, this.count, this.revenue);

  final String name;
  final int count;
  final num revenue;
}

class WeekPulse {
  WeekPulse({
    required this.from,
    required this.to,
    required this.days,
    required this.visits,
    required this.done,
    required this.noShows,
    required this.cancelled,
    required this.revenue,
    required this.noShowRate,
    required this.avgCheck,
    required this.topServices,
    required this.topDoctors,
    required this.tips,
  });

  factory WeekPulse.fromJson(Json j) {
    final t = Json.from(j['totals'] as Map? ?? const {});
    return WeekPulse(
      from: '${j['from']}',
      to: '${j['to']}',
      days: _list(j['days']).map(WeekDay.fromJson).toList(),
      visits: _int(t['visits']),
      done: _int(t['done']),
      noShows: _int(t['noShows']),
      cancelled: _int(t['cancelled']),
      revenue: _num(t['revenue']),
      noShowRate: _num(t['noShowRate']).toDouble(),
      avgCheck: _num(t['avgCheck']),
      topServices: _list(j['topServices']).map((x) => TopService('${x['name']}', _int(x['count']), _num(x['revenue']))).toList(),
      topDoctors: _list(j['topDoctors'])
          .map((x) => DoctorLoad(
                id: _int(x['id']),
                name: '${x['name']}',
                position: '${x['position'] ?? ''}',
                photo: _str(x['photo']),
                workMin: 0,
                bookedMin: 0,
                freeMin: 0,
                visits: _int(x['visits']),
                revenue: _num(x['revenue']),
                load: 0,
              ))
          .toList(),
      tips: _strings(j['tips']),
    );
  }

  final String from;
  final String to;
  final List<WeekDay> days;
  final int visits;
  final int done;
  final int noShows;
  final int cancelled;
  final num revenue;
  final double noShowRate;
  final num avgCheck;
  final List<TopService> topServices;
  final List<DoctorLoad> topDoctors;
  final List<String> tips;
}

class VisitReview {
  VisitReview(this.rating, this.tags, this.comment);

  final int rating;
  final List<String> tags;
  final String comment;
}

/// The owner's view of reviews: no authors.
class ReviewSummary {
  ReviewSummary({required this.days, required this.count, this.average, required this.stars, required this.tags, required this.doctors, required this.latest});

  factory ReviewSummary.fromJson(Json j) => ReviewSummary(
        days: _int(j['days']),
        count: _int(j['count']),
        average: j['average'] == null ? null : _num(j['average']).toDouble(),
        stars: (j['stars'] as List? ?? const [0, 0, 0, 0, 0]).map((e) => _int(e)).toList(),
        tags: _list(j['tags']).map((t) => (tag: '${t['tag']}', count: _int(t['count']))).toList(),
        doctors: _list(j['doctors']).map((d) => (name: '${d['name']}', average: _num(d['average']).toDouble(), count: _int(d['count']))).toList(),
        latest: _list(j['latest'])
            .map((c) => (rating: _int(c['rating']), comment: '${c['comment']}', doctorName: '${c['doctorName']}', date: '${c['date']}'))
            .toList(),
      );

  final int days;
  final int count;
  final double? average;
  final List<int> stars;
  final List<({String tag, int count})> tags;
  final List<({String name, double average, int count})> doctors;
  final List<({int rating, String comment, String doctorName, String date})> latest;
}
