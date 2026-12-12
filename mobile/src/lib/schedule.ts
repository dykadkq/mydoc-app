import type { Appointment, Schedule } from '@/api/types';

export const visitKey = (a: Appointment) => `${a.clinicId}:${a.id}`;

/** Each response belongs to the same doctor and local day. Visit ids are unique only within a clinic. */
export function mergeSchedules(schedules: Schedule[]) {
  const appointments = schedules.flatMap((s) => s.appointments)
    .sort((a, b) => a.timeFrom.localeCompare(b.timeFrom) || a.clinicId.localeCompare(b.clinicId));
  const active = appointments.filter((a) => a.status !== 'cancelled' && a.status !== 'no_show');
  const conflicts = new Set<string>();
  for (let i = 0; i < active.length; i++) {
    const a = active[i];
    for (let j = i + 1; j < active.length && active[j].timeFrom < a.timeTo; j++) {
      conflicts.add(visitKey(a));
      conflicts.add(visitKey(active[j]));
    }
  }
  return { appointments, count: active.length, conflicts };
}
