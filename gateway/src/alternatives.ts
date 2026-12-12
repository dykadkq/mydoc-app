import { checkBooking } from './booking.ts';
import type { ClinicRuntime } from './service.ts';
import type { RawJournal, RawService } from './mydoc/api.ts';
import type { OutageRow } from './outages.ts';
import { todayLocal, tsToLocalDate, tsToLocalTime } from './time.ts';
import { signToken } from './crypto.ts';
import { HttpError } from './http.ts';

export type Choice = {
  branchId: number; doctorId: number; serviceIds: number[]; date: string; time: string;
  price: number | null; exp: number;
};

export function changed() {
  return new HttpError(409, 'Вариант устарел. Обновите список и выберите другое время.', 'offer_changed');
}

export function outageHits(o: OutageRow, clinicId: string, branchId: number, serviceIds: number[], date: string) {
  return o.clinic_id === clinicId && o.branch_id === branchId && date >= o.date_from && date <= o.date_to && serviceIds.some((id) => o.service_ids.includes(id));
}

export function servicesOf(j: RawJournal) {
  return j.details.filter((x) => x.detail_status !== 0).map((x) => x.service_id);
}

export function incidents(c: ClinicRuntime, j: RawJournal, outages: OutageRow[]) {
  return outages.filter((o) => outageHits(o, c.id, j.branch_id, servicesOf(j), tsToLocalDate(j.timefrom))).map((o) => o.id);
}

/** Service ids are branch-local. Never substitute a similar procedure or drop part of a visit. */
async function matchServices(c: ClinicRuntime, j: RawJournal, branchId: number, source: RawService[]) {
  const catalog = branchId === j.branch_id ? source : await c.api.services({ branch_id: branchId });
  const key = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  const ids: number[] = [];
  for (const id of servicesOf(j)) {
    const origin = source.find((x) => x.branch_id === j.branch_id && x.id === id);
    if (!origin || !key(origin.name)) return [];
    const matches = catalog.filter((x) => x.branch_id === branchId && x.status !== 0 && x.isonline !== 0 &&
      (branchId === j.branch_id ? x.id === id : key(x.name) === key(origin.name)));
    if (matches.length !== 1 || ids.includes(matches[0].id)) return [];
    ids.push(matches[0].id);
  }
  return ids;
}

function distance(c: ClinicRuntime, from: number, to: number) {
  const a = c.contacts?.[from], b = c.contacts?.[to];
  if (from === to || a?.lat == null || a.lon == null || b?.lat == null || b.lon == null) return null;
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
  return Math.round(127420 * Math.asin(Math.min(1, Math.sqrt(h)))) / 10;
}

const priceOf = (cost: number | null) => cost != null && Number.isFinite(Number(cost)) && Number(cost) >= 0 ? Number(cost) : null;

export async function confirmServices(c: ClinicRuntime, j: RawJournal, choice: Choice) {
  const ids = await matchServices(c, j, choice.branchId, await c.api.services({ branch_id: j.branch_id }));
  if (!ids.length || ids.join() !== choice.serviceIds.join() || (choice.branchId !== j.branch_id && j.status === 5)) throw changed();
  const staff = await c.api.bookingStaff({ branch_id: choice.branchId, service_ids: ids.join() });
  const doctor = staff.find((d) => d.id === choice.doctorId);
  if (!doctor || priceOf(doctor.cost) !== choice.price) throw changed();
}

type Context = {
  c: ClinicRuntime; j: RawJournal; now: number; outages: OutageRow[]; secret: string;
  clinics: ClinicRuntime[]; patients: Record<string, number>; linked: (doctorId: number) => Record<string, number>;
};

export async function alternatives({ c, j, now, outages, secret, clinics, patients, linked }: Context) {
  const today = todayLocal(now);
  const originalTime = tsToLocalTime(j.timefrom);
  const repairEnd = outages.filter((o) => outageHits(o, c.id, j.branch_id, servicesOf(j), tsToLocalDate(j.timefrom)))
    .map((o) => o.date_to).sort().at(-1) ?? '';
  const [source, branches] = await Promise.all([c.api.services({ branch_id: j.branch_id }), c.api.branches()]);
  const candidates = branches.filter((b) => b.id === j.branch_id || j.status !== 5)
    .map((b) => ({ ...b, km: distance(c, j.branch_id, b.id) }))
    .sort((a, b) => Number(b.id === j.branch_id) - Number(a.id === j.branch_id) || (a.km ?? Infinity) - (b.km ?? Infinity));
  const options = [];
  // Bound cold MyDoc requests. Keep at least one opportunity for the patient's own branch.
  let budget = c.api.mode === 'demo' ? 12 : 4;
  for (const branch of candidates.slice(0, c.api.mode === 'demo' ? 10 : 3)) {
    const ids = await matchServices(c, j, branch.id, source);
    if (!ids.length) continue;
    const staff = await c.api.bookingStaff({ branch_id: branch.id, service_ids: ids.join() });
    staff.sort((a, b) => Number(b.id === j.master_id) - Number(a.id === j.master_id));
    const open = (day: string) => day >= today && (branch.id !== j.branch_id || day > repairEnd) && !outages.some((o) => outageHits(o, c.id, branch.id, ids, day));
    for (const doctor of staff.slice(0, 2)) {
      if (budget-- <= 0) break;
      const query = { branch_id: branch.id, service_ids: ids.join(), staff_id: doctor.id };
      const first = await c.api.availability(query);
      const days = [...new Set([...(first.date ? [first.date] : []), ...first.available_dates])].filter(open).sort();
      for (const date of days.slice(0, c.api.mode === 'demo' ? 4 : 2)) {
        const slots = first.date === date ? first : await c.api.availability({ ...query, datetime: date });
        const proposal = { clinic: c, branchId: branch.id, doctorId: doctor.id, serviceIds: ids, date, time: originalTime, original: j, travelMin: 15 };
        const free = await checkBooking(proposal, clinics, patients, linked(doctor.id), now, false, open, { slots });
        if (!free.length) continue;
        const choice: Choice = { branchId: branch.id, doctorId: doctor.id, serviceIds: ids, ...free[0],
          price: priceOf(doctor.cost), exp: Math.floor(now / 1000) + 600 };
        options.push({
          branchId: branch.id, branchName: branch.name, distanceKm: branch.km,
          doctorId: doctor.id, doctorName: doctor.fullname, date, time: choice.time, price: choice.price,
          offer: await signToken(choice, secret),
        });
        break;
      }
    }
    if (budget <= 0) break;
  }
  options.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const original = options.find((o) => o.branchId === j.branch_id && o.doctorId === j.master_id);
  const other = options.find((o) => o.branchId !== j.branch_id);
  const alternate = options.find((o) => o.doctorId !== j.master_id && o !== other);
  const featured = new Set([original, other, alternate].filter((x) => x != null));
  for (const o of options) if (featured.size < 3) featured.add(o);
  return options.filter((o) => featured.has(o));
}

/** PATCH /appointments cannot change branch. Verify the replacement before touching the original.
 * A lost response is not proof of failure. Never reverse the replacement if the original may be gone. */
export async function replaceBranch(c: ClinicRuntime, j: RawJournal, choice: Choice, source?: number) {
  const uncertain = () => new HttpError(409, 'Проверьте обе записи в приложении и свяжитесь с клиникой. Не повторяйте перенос.', 'transfer_uncertain');
  const created = await c.api.createAppointment({
    branch_id: choice.branchId, master_id: choice.doctorId, service_ids: choice.serviceIds.join(),
    day: choice.date, time_from: choice.time, cl_id: j.patient_id, country_id: c.countryId, source,
  }).catch((e) => {
    if (e.status >= 400 && e.status < 500) throw e;
    throw uncertain();
  });
  if (!created?.id || created.id === j.id || created.patient_id !== j.patient_id) throw uncertain();

  const rollback = async (): Promise<never> => {
    const result = await c.api.cancelAppointment(created.id, {
      branch_id: choice.branchId, comment: 'Не удалось подтвердить перенос между филиалами',
    }).catch(() => null);
    if (!result || result.status !== 0) throw uncertain();
    throw new HttpError(409, 'Перенос не состоялся. Исходная запись сохранена.', 'transfer_reverted');
  };
  const [replacement] = await c.api.journal({ id: created.id }, true).catch(() => []);
  if (!replacement || replacement.id !== created.id || replacement.patient_id !== j.patient_id || replacement.branch_id !== choice.branchId) throw uncertain();
  if (replacement.rec_status !== 1 || replacement.master_id !== choice.doctorId ||
      tsToLocalDate(replacement.timefrom) !== choice.date || tsToLocalTime(replacement.timefrom) !== choice.time ||
      servicesOf(replacement).sort().join() !== [...choice.serviceIds].sort().join() ||
      (choice.price !== null && created.total_cost !== choice.price)) return rollback();

  // A receptionist may have edited the visit during the cross-branch request.
  const [sourceVisit] = await c.api.journal({ id: j.id }, true).catch(() => []);
  if (!sourceVisit || sourceVisit.id !== j.id || sourceVisit.patient_id !== j.patient_id || sourceVisit.rec_status !== 1) throw uncertain();
  if (sourceVisit.timefrom !== j.timefrom || sourceVisit.master_id !== j.master_id || sourceVisit.branch_id !== j.branch_id ||
      sourceVisit.status !== j.status || servicesOf(sourceVisit).join() !== servicesOf(j).join()) return rollback();
  const result = await c.api.cancelAppointment(j.id, { branch_id: j.branch_id, comment: 'Перенос в другой филиал из-за ремонта' }).catch(() => null);
  if (result?.status !== 0) {
    const [previous] = await c.api.journal({ id: j.id }, true).catch(() => []);
    if (!previous || previous.id !== j.id || previous.patient_id !== j.patient_id) throw uncertain();
    if (previous.rec_status === 1) return rollback();
    if (previous.rec_status !== 0) throw uncertain();
  }
  return replacement;
}
