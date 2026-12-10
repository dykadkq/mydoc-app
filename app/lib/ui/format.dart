import 'package:intl/intl.dart';

final _money = NumberFormat.decimalPattern('ru');

String money(num v) => '${_money.format(v)} ₸';

DateTime parseYmd(String ymd) => DateTime.parse(ymd);

String ymd(DateTime d) => DateFormat('yyyy-MM-dd').format(d);

String todayYmd() => ymd(DateTime.now());

/// "12 декабря"
String dayMonth(String date) => DateFormat('d MMMM', 'ru').format(parseYmd(date));

/// "пт"
String weekdayShort(String date) => DateFormat('EE', 'ru').format(parseYmd(date));

/// "пятница, 12 декабря"
String longDate(String date) => DateFormat('EEEE, d MMMM', 'ru').format(parseYmd(date));

/// "Сегодня", "Завтра" or "12 декабря"
String relativeDay(String date) {
  final today = DateTime.now();
  final d = parseYmd(date);
  final diff = DateTime(d.year, d.month, d.day).difference(DateTime(today.year, today.month, today.day)).inDays;
  if (diff == 0) return 'Сегодня';
  if (diff == 1) return 'Завтра';
  if (diff == -1) return 'Вчера';
  return dayMonth(date);
}

/// 1 пациент, 2 пациента, 5 пациентов
String plural(int n, String one, String few, String many) {
  final m10 = n % 10, m100 = n % 100;
  if (m10 == 1 && m100 != 11) return '$n $one';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return '$n $few';
  return '$n $many';
}

/// "77011234567" → "+7 701 123 45 67"
String prettyPhone(String digits) {
  final d = digits.replaceAll(RegExp(r'\D'), '');
  if (d.length != 11) return digits;
  return '+${d[0]} ${d.substring(1, 4)} ${d.substring(4, 7)} ${d.substring(7, 9)} ${d.substring(9)}';
}

String initials(String fio) {
  final parts = fio.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
  if (parts.isEmpty) return '?';
  return parts.take(2).map((p) => p[0].toUpperCase()).join();
}

/// "Серикова Алия Каиратовна" → "Серикова А. К."
String shortFio(String fio) {
  final p = fio.trim().split(RegExp(r'\s+'));
  if (p.length < 2) return fio;
  return '${p[0]} ${p.skip(1).map((x) => '${x[0]}.').join(' ')}';
}

/// "декабрь 2026"
String monthYear(String date) => DateFormat('LLLL yyyy', 'ru').format(parseYmd(date));
