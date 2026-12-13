import type { Appointment, LabOrder, PatientCard, Visit } from '@/api/types';

export function sexLabel(sex: string | number | null | undefined) {
  if (sex === 'm' || sex === '1' || sex === 1) return 'мужской';
  if (sex === 'f' || sex === '0' || sex === 0) return 'женский';
  return '';
}

// Keep the clinician's original wording, including line breaks. Never derive a prescription from a diagnosis.
const planHeading = /^(?:назначени[ея]|рекомендации(?: по лечению)?|лечение|план лечения|назначенное лечение|тағайындаулар|ұсынымдар|ұсыныстар|емдеу жоспары)(?:\s+(?:и|мен)\s+(?:рекомендации|назначения|ұсынымдар|ұсыныстар))?\s*:?$/i;

export function prescriptionText(visit: Visit): string {
  const parts: string[] = [];
  for (const { title, text } of visit.sections) {
    if (planHeading.test(title.trim())) {
      if (text.trim()) parts.push(text.trim());
    } else if (/^(заключение|қорытынды)\s*:?$/i.test(title.trim())) {
      // The ultrasound template stores recommendations as the final field of its conclusion.
      const line = text.match(/^(?:рекомендации|назначения|ұсынымдар|ұсыныстар|тағайындаулар)\s*:\s*([\s\S]+)/im);
      if (line?.[1].trim()) parts.push(line[1].trim());
    }
  }
  return parts.join('\n\n');
}

export type HistoryEvent = { key: string; date: string; time: string } & (
  | { kind: 'appointment'; appointment: Appointment }
  | { kind: 'visit'; visit: Visit; appointment?: Appointment }
  | { kind: 'lab'; lab: LabOrder }
);

/** A protocol replaces its booking in the timeline. Do not guess links from dates or names. */
export function historyEvents(card: PatientCard) {
  const byId = new Map(card.appointments.map((a) => [`${a.clinicId}:${a.id}`, a]));
  const linked = new Set<Appointment>();
  const history: HistoryEvent[] = [];
  const upcoming: Appointment[] = [];
  for (const visit of card.visits) {
    const appointment = visit.appointmentId == null ? undefined : byId.get(`${visit.clinicId}:${visit.appointmentId}`);
    if (appointment) linked.add(appointment);
    history.push({
      kind: 'visit', key: `visit:${visit.clinicId}:${visit.id}`, visit, appointment,
      date: visit.date, time: appointment?.timeFrom ?? '',
    });
  }
  for (const appointment of card.appointments) {
    if (linked.has(appointment)) continue;
    if (!appointment.isPast && appointment.status !== 'cancelled') {
      upcoming.push(appointment);
    } else {
      history.push({
        kind: 'appointment', key: `appointment:${appointment.clinicId}:${appointment.id}`,
        appointment, date: appointment.date, time: appointment.timeFrom,
      });
    }
  }
  for (const lab of card.labs ?? []) {
    history.push({ kind: 'lab', key: `lab:${lab.id}`, date: lab.date, time: '', lab });
  }
  history.sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time));
  upcoming.sort((a, b) => a.date.localeCompare(b.date) || a.timeFrom.localeCompare(b.timeFrom));
  return { history, upcoming };
}
