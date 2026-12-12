import type { ClinicRuntime } from './service.ts';
import type { RawAvailability, RawJournal, RawSlot } from './mydoc/api.ts';
import { HttpError } from './http.ts';
import { hhmmToSec, localDayStartTs, nowLocalSec, secToHHMM, todayLocal, tsToLocalTime } from './time.ts';

export type Proposal = {
  clinic: ClinicRuntime;
  branchId: number;
  doctorId: number;
  serviceIds: number[];
  date: string;
  time: string;
  travelMin?: number;
  original?: RawJournal;
};

type Busy = { clinic: ClinicRuntime; visit: RawJournal; patient: boolean };

export function startTimes(slots: RawSlot[], durationSec: number, minStartSec: number): string[] {
  const out: string[] = [];
  for (const w of slots) {
    let t = Math.ceil(Math.max(w.from, minStartSec) / 300) * 300;
    while (t + durationSec <= w.to) {
      out.push(secToHHMM(t));
      t += 15 * 60;
    }
  }
  return [...new Set(out)].sort();
}

/** The client never supplies links. Patient cards and staff ids are scoped to their own clinics. */
export async function checkBooking(
  request: Proposal,
  clinics: ClinicRuntime[],
  patients: Record<string, number>,
  doctors: Record<string, number>,
  now: number,
  fresh: boolean,
  open: (day: string) => boolean,
  // A recommendation must fit an actual free interval, including on final confirmation.
  search?: { slots: RawAvailability; confirm?: boolean },
) {
  const { clinic, branchId, serviceIds, doctorId, date, time, original, travelMin = 0 } = request;
  const availability = (day: string) => clinic.api.availability({
    branch_id: branchId, service_ids: serviceIds.join(','), staff_id: doctorId, datetime: day,
  });
  const busyOn = async (day: string) => {
    const fetchBusy = async (c: ClinicRuntime, patient: boolean): Promise<Busy[]> => {
      const id = (patient ? patients : doctors)[c.id];
      if (id === undefined) return [];
      const rows = await c.api.journal(patient ? { patient_id: id, day } : { master_id: id, day }, fresh);
      return rows.filter((v) =>
        (patient ? v.patient_id : v.master_id) === id && v.rec_status === 1 && v.status !== 3 &&
        !(c.id === clinic.id && original?.id === v.id),
      ).map((visit) => ({ clinic: c, visit, patient }));
    };
    // Prefer the patient's own visit if both calendars describe the same conflict.
    return (await Promise.all([true, false].flatMap((patient) => clinics.map((c) => fetchBusy(c, patient))))).flat();
  };
  const [slots, busy] = await Promise.all([search?.slots ?? availability(date), busyOn(date)]);
  let duration = slots.min_duration || (original && original.timeto - original.timefrom) || 0;
  if (duration <= 0) {
    const services = await clinic.api.services({ branch_id: branchId });
    const minutes = serviceIds.map((id) => services.find((s) => s.id === id)?.duration ?? 0);
    if (!minutes.length || minutes.some((n) => n <= 0)) {
      throw new HttpError(503, 'Не удалось узнать длительность приёма. Попробуйте ещё раз.', 'duration_unknown');
    }
    duration = minutes.reduce((a, b) => a + b, 0) * 60;
  }
  const conflict = (rows: Busy[], start: number) => rows.find(({ clinic: c, visit: v, patient }) => {
    const travel = patient && (c.id !== clinic.id || v.branch_id !== branchId) ? travelMin * 60 : 0;
    // Half-open intervals. A visit ending at the new start is fine with no travel time.
    return start < v.timeto + travel && v.timefrom < start + duration + travel;
  });
  const start = localDayStartTs(date) + hhmmToSec(time);
  const hit = conflict(busy, start);
  if (!search && !hit) return [];

  const today = todayLocal(now);
  const suggestions = (day: string, free: typeof slots, rows: Busy[]) => {
    if (free.date !== day || day < today) return [];
    const midnight = localDayStartTs(day);
    const minStart = day === today ? nowLocalSec(now) + 15 * 60 : 0;
    return startTimes(free.slots, duration, minStart)
      .filter((t) => !conflict(rows, midnight + hhmmToSec(t)))
      .sort((a, b) => Math.abs(hhmmToSec(a) - hhmmToSec(time)) - Math.abs(hhmmToSec(b) - hhmmToSec(time)))
      .map((t) => ({ date: day, time: t }));
  };
  const free = suggestions(date, slots, busy);
  if (search) {
    if (search.confirm && !free.some((slot) => slot.time === time)) {
      throw new HttpError(409, 'Это время уже недоступно. Выберите другой вариант.', 'slot_changed');
    }
    return free;
  }
  if (!hit) return [];
  const closest = (times: typeof free) => times.slice(0, 3).sort((a, b) => a.time.localeCompare(b.time));
  let alternatives = closest(free);
  // Limit extra requests to MyDoc. A failure to look ahead must not hide the original conflict.
  const nextDays = slots.available_dates.filter((d) => d > date && d >= today && open(d)).sort().slice(0, 2);
  for (const next of nextDays) {
    if (alternatives.length) break;
    try {
      const [free, rows] = await Promise.all([availability(next), busyOn(next)]);
      alternatives = closest(suggestions(next, free, rows));
    } catch {
      // The patient can still choose another day manually.
      break;
    }
  }
  const v = hit.visit;
  const travel = hit.patient && (start >= v.timeto || start + duration <= v.timefrom);
  const reason = !hit.patient ? 'doctor' : travel ? 'travel' : 'patient';
  const message = {
    patient: 'На это время уже есть запись.',
    travel: 'Между приёмами мало времени на дорогу.',
    doctor: 'Врач уже занят в это время.',
  }[reason];
  throw new HttpError(409, message, 'booking_overlap', {
    reason,
    ...(hit.patient ? { clinicName: hit.clinic.name, from: tsToLocalTime(v.timefrom), to: tsToLocalTime(v.timeto) } : {}),
    alternatives,
  });
}
