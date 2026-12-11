/**
 * Visit reminders set by the phone itself: the evening before at 19:00 and 2 hours before the visit.
 * No push server is needed. Every fresh look at the visits re-plans them, so moved or cancelled visits drop theirs.
 */
import * as Notifications from 'expo-notifications';

import type { Appointment } from '@/api/types';
import { tr } from '@/i18n';
import { dayMonth, shortFio } from '@/lib/format';

let handlerSet = false;

function ensureHandler() {
  if (handlerSet) return;
  handlerSet = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
}

/** Asks for permission; false when the user declined. */
export async function enableReminders(): Promise<boolean> {
  try {
    ensureHandler();
    const r = await Notifications.requestPermissionsAsync();
    return r.granted;
  } catch {
    return false;
  }
}

export async function disableReminders() {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
  } catch {
    // Nothing scheduled or not supported here.
  }
}

export async function scheduleReminders(list: Appointment[]) {
  try {
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return;
    ensureHandler();
    await Notifications.cancelAllScheduledNotificationsAsync();
    const now = Date.now();
    for (const a of list.filter((x) => !x.isPast && x.status !== 'cancelled').slice(0, 20)) {
      const start = new Date(`${a.date}T${a.timeFrom}:00`);
      const eve = new Date(start);
      eve.setDate(eve.getDate() - 1);
      eve.setHours(19, 0, 0, 0);
      const before = new Date(start.getTime() - 2 * 3600 * 1000);
      const who = shortFio(a.doctorName);
      const plan: [Date, string, string][] = [
        [eve, tr('Завтра приём'), tr('{0} в {1}, {2}', who, a.timeFrom, a.branchName)],
        [before, tr('Приём через 2 часа'), tr('{0}, {1} в {2}. {3}', who, dayMonth(a.date), a.timeFrom, a.branchName)],
      ];
      for (const [when, title, body] of plan) {
        if (when.getTime() <= now) continue;
        await Notifications.scheduleNotificationAsync({
          content: { title, body },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when },
        });
      }
    }
  } catch {
    // Reminders are a convenience: a failure here must never break the screen.
  }
}
