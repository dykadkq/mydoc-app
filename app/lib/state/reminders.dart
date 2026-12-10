import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart' show Color;
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:timezone/data/latest_all.dart' as tzdata;
import 'package:timezone/timezone.dart' as tz;

import '../api/models.dart';
import '../ui/format.dart';
import 'package:mydoc_app/l10n/l10n.dart';

/// Appointment reminders made by the phone itself: the evening before a visit and two hours before it.
/// No push service or server is involved: the app schedules them whenever it loads the upcoming visits,
/// so a moved or cancelled visit simply drops its reminders on the next load.
class Reminders {
  Reminders._();
  static final instance = Reminders._();

  final _plugin = FlutterLocalNotificationsPlugin();
  bool _ready = false;

  static NotificationDetails get _details => NotificationDetails(
    android: AndroidNotificationDetails(
      'visits',
      tr('Напоминания о приёме'),
      channelDescription: tr('Накануне вечером и за 2 часа до визита'),
      importance: Importance.high,
      priority: Priority.high,
      color: Color(0xFF6B5FD3),
      icon: 'ic_stat_mydoc',
    ),
    iOS: DarwinNotificationDetails(),
  );

  Future<bool> _init() async {
    if (kIsWeb) return false;
    if (_ready) return true;
    try {
      tzdata.initializeTimeZones();
      // Visit times are clinic time, Kazakhstan time (one zone, UTC+5, since March 2024), whatever the phone's zone.
      tz.setLocalLocation(tz.getLocation('Asia/Almaty'));
      await _plugin.initialize(
        settings: const InitializationSettings(
          android: AndroidInitializationSettings('ic_stat_mydoc'),
          iOS: DarwinInitializationSettings(requestAlertPermission: false, requestBadgePermission: false, requestSoundPermission: false),
        ),
      );
      _ready = true;
    } catch (_) {
      _ready = false;
    }
    return _ready;
  }

  /// Asks the phone for permission to show notifications. True when they can be shown.
  Future<bool> requestPermission() async {
    if (!await _init()) return false;
    final ios = _plugin.resolvePlatformSpecificImplementation<IOSFlutterLocalNotificationsPlugin>();
    if (ios != null) return await ios.requestPermissions(alert: true, sound: true) ?? false;
    final android = _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    if (android != null) return await android.requestNotificationsPermission() ?? false;
    return false;
  }

  /// Replaces every scheduled reminder with ones for these visits. Returns how many were scheduled.
  Future<int> schedule(List<Appointment> upcoming) async {
    if (!await _init()) return 0;
    await _plugin.cancelAll();
    final now = tz.TZDateTime.now(tz.local);
    var count = 0;
    var id = 0;
    for (final a in upcoming.where((a) => !a.isCancelled && !a.isPast).take(30)) {
      final d = parseYmd(a.date);
      final hm = a.timeFrom.split(':').map(int.parse).toList();
      final start = tz.TZDateTime(tz.local, d.year, d.month, d.day, hm[0], hm[1]);
      final where = '${a.clinicName}, ${a.branchName}';
      final who = '${shortFio(a.doctorName)}, ${a.serviceNames}';
      // A child's visit says whose it is: "Айсулу: завтра в 10:00 приём".
      final whose = a.patient == null ? '' : '${a.patient!.firstName}: ';
      final plan = [
        (tz.TZDateTime(tz.local, d.year, d.month, d.day - 1, 19), tr('{0}завтра в {1} приём', [whose, a.timeFrom]), '$who. $where.'),
        (start.subtract(const Duration(hours: 2)), tr('{0}через 2 часа приём', [whose]), '$who. $where.'),
      ];
      for (final (at, title, body) in plan) {
        id++;
        if (!at.isAfter(now)) continue;
        await _plugin.zonedSchedule(
          id: id,
          scheduledDate: at,
          notificationDetails: _details,
          androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
          title: title,
          body: body,
        );
        count++;
      }
    }
    return count;
  }

  /// A sample right now, so the user sees what a reminder looks like.
  Future<void> showSample() async {
    if (!await _init()) return;
    await _plugin.show(
      id: 999,
      title: tr('Так будет выглядеть напоминание'),
      body: tr('Накануне вечером и за 2 часа до приёма: врач, время и адрес клиники.'),
      notificationDetails: _details,
    );
  }

  Future<void> cancelAll() async {
    if (await _init()) await _plugin.cancelAll();
  }
}
