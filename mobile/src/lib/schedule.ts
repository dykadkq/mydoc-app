import type { Appointment, Schedule } from '@/api/types';

export const visitKey = (a: Appointment) => `${a.clinicId}:${a.id}`;

/** What a visit overlaps with, said the way a doctor reads it: «Медцентр «Береке», 11:00». */
export type Overlap = { key: string; clinicName: string; branchName: string; timeFrom: string; otherClinic: boolean };

export const overlapText = (o: Overlap) => `${o.otherClinic ? o.clinicName : o.branchName}, ${o.timeFrom}`;

/**
 * Each response belongs to the same doctor and local day. Visit ids are unique only within a clinic.
 * `conflicts` maps a visit to the visits it overlaps, so the card can say with what and when, not just «overlap».
 */
export function mergeSchedules(schedules: Schedule[]) {
  const appointments = schedules.flatMap((s) => s.appointments)
    .sort((a, b) => a.timeFrom.localeCompare(b.timeFrom) || a.clinicId.localeCompare(b.clinicId));
  const active = appointments.filter((a) => a.status !== 'cancelled' && a.status !== 'no_show');
  const conflicts = new Map<string, Overlap[]>();
  const note = (a: Appointment, b: Appointment) => {
    const list = conflicts.get(visitKey(a)) ?? [];
    list.push({ key: visitKey(b), clinicName: b.clinicName, branchName: b.branchName, timeFrom: b.timeFrom, otherClinic: a.clinicId !== b.clinicId });
    conflicts.set(visitKey(a), list);
  };
  for (let i = 0; i < active.length; i++) {
    const a = active[i];
    for (let j = i + 1; j < active.length && active[j].timeFrom < a.timeTo; j++) {
      note(a, active[j]);
      note(active[j], a);
    }
  }
  return { appointments, count: active.length, conflicts };
}
