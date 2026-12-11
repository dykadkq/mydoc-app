/** Puts a visit into the phone's own calendar, with an alert two hours before. Asks for calendar access the first time. */
import * as Calendar from 'expo-calendar/legacy';
import { Platform } from 'react-native';

import { tr } from '@/i18n';
import { shortFio } from '@/lib/format';

export type CalendarVisit = { doctorName: string; services?: string; date: string; timeFrom: string; timeTo?: string; place: string };

export async function addVisitToCalendar(v: CalendarVisit): Promise<'added' | 'denied' | 'failed'> {
  try {
    const { status } = await Calendar.requestCalendarPermissionsAsync();
    if (status !== 'granted') return 'denied';
    let calendarId: string | undefined;
    if (Platform.OS === 'ios') {
      calendarId = (await Calendar.getDefaultCalendarAsync()).id;
    } else {
      const list = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
      calendarId = (list.find((c) => c.isPrimary && c.allowsModifications) ?? list.find((c) => c.allowsModifications))?.id;
    }
    if (!calendarId) return 'failed';
    const start = new Date(`${v.date}T${v.timeFrom}:00`);
    let end = v.timeTo ? new Date(`${v.date}T${v.timeTo}:00`) : new Date(start.getTime() + 30 * 60_000);
    if (end <= start) end = new Date(start.getTime() + 30 * 60_000);
    await Calendar.createEventAsync(calendarId, {
      title: tr('Приём: {0}', shortFio(v.doctorName)),
      startDate: start,
      endDate: end,
      location: v.place,
      notes: v.services ? `${v.services}\nMyDoc` : 'MyDoc',
      alarms: [{ relativeOffset: -120 }],
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    return 'added';
  } catch {
    return 'failed';
  }
}
