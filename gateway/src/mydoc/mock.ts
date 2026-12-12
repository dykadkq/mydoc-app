/**
 * In-memory stand-in for one MyDoc subscriber (clinic). It answers in the same shapes
 * and with the same error texts as the live API, so the app and the gateway logic
 * cannot tell the difference. Used for development, tests and as a demo fallback.
 */

import type {
  CreateAppointmentBody,
  MoveAppointmentBody,
  MyDocApi,
  RawAvailability,
  RawBookingService,
  RawBookingServices,
  RawBranch,
  RawCancelled,
  RawCountry,
  RawCreatedAppointment,
  RawJournal,
  RawMovedAppointment,
  RawPatient,
  RawSeeing,
  RawService,
  RawSource,
  RawStaff,
  RawUser,
  RawWorktime,
  SaveProtocolBody,
} from './api.ts';
import { MyDocError } from './api.ts';
import type { ClinicSeed, StaffSeed } from './fixtures.ts';
import { addDays, hhmmToSec, isDate, isTime, localDayStartTs, nowLocalSec, secToHHMM, todayLocal, tsToLocalDate, weekday } from '../time.ts';

const HORIZON_DAYS = 30;
type Interval = [number, number];

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** Deterministic pseudo-random numbers (mulberry32), so every isolate seeds the same demo for the same day. */
function rng(text: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SNAPSHOT_VERSION = 3;

/** Everything that changes while a demo clinic runs. The seed itself is code, so it is not stored. */
export type DemoSnapshot = {
  v: number;
  /** Local date (Asia/Almaty) the relative demo dates were built for. */
  seedDate: string;
  patients: RawPatient[];
  journal: RawJournal[];
  seeing: RawSeeing[];
  nextId: { patient: number; journal: number; seeing: number; detail: number };
};

export class MockMyDoc implements MyDocApi {
  readonly mode = 'demo' as const;
  readonly seedDate: string;
  private seed: ClinicSeed;
  private now: () => number;
  private patientsList: RawPatient[];
  private journalList: RawJournal[] = [];
  private seeingList: RawSeeing[] = [];
  private nextId = { patient: 9000, journal: 50000, seeing: 7000, detail: 1 };

  /**
   * Without a snapshot the clinic is seeded fresh for today; with one it continues from that state.
   * `traffic` adds the background patients of the seed (a lived-in schedule for demos; off in tests).
   */
  constructor(seed: ClinicSeed, now: () => number = Date.now, snapshot?: DemoSnapshot, traffic = false) {
    this.seed = seed;
    this.now = now;
    if (snapshot) {
      const s = clone(snapshot);
      this.seedDate = s.seedDate;
      this.patientsList = s.patients;
      this.journalList = s.journal;
      this.seeingList = s.seeing;
      this.nextId = s.nextId;
    } else {
      this.seedDate = todayLocal(now());
      this.patientsList = clone(seed.patients);
      this.buildJournal();
      if (traffic) this.buildTraffic();
    }
  }

  snapshot(): DemoSnapshot {
    return clone({
      v: SNAPSHOT_VERSION,
      seedDate: this.seedDate,
      patients: this.patientsList,
      journal: this.journalList,
      seeing: this.seeingList,
      nextId: this.nextId,
    });
  }

  // ---------- seeding ----------

  private staff(id: number): StaffSeed | undefined {
    return this.seed.staff.find((s) => s.id === id);
  }

  /** n-th working day of a master counted from today (0 = today or the next working day). */
  private workday(master: StaffSeed, n: number): string {
    let date = todayLocal(this.now());
    while (!master.days.includes(weekday(date))) date = addDays(date, 1);
    let left = Math.abs(n);
    const dir = n < 0 ? -1 : 1;
    while (left > 0) {
      date = addDays(date, dir);
      if (master.days.includes(weekday(date))) left--;
    }
    return date;
  }

  private buildJournal() {
    const created: RawJournal[] = [];
    for (const j of this.seed.journal) {
      const master = this.staff(j.master_id);
      if (!master) continue;
      const date = this.workday(master, j.workday);
      created.push(this.makeJournal(j.patient_id, j.master_id, j.branch_id, j.service_ids, date, hhmmToSec(j.time), j.status, j.rec_status ?? 1));
    }
    this.journalList = created;
    for (const s of this.seed.seeing) {
      const j = created[s.journal];
      if (!j) continue;
      this.seeingList.push({
        id: this.nextId.seeing++,
        patient_id: j.patient_id,
        user_id: j.master_id,
        create_date: j.timeto,
        status: 1,
        token: j.token ?? null,
        branch_id: j.branch_id,
        last_update_time: this.stamp(),
        details: this.sectionsWithNextVisit(s.sections, j.master_id, s.nextVisitWorkday).map(([group_name, data], i) => ({
          detail_id: this.nextId.detail++,
          group_num: i + 1,
          group_name,
          data,
        })),
      });
    }
  }

  /** Adds "Повторный приём: dd.mm.yyyy" the way the consultation template writes it. */
  private sectionsWithNextVisit(sections: [string, string][], masterId: number, workdayN?: number): [string, string][] {
    const master = this.staff(masterId);
    if (workdayN === undefined || !master) return sections;
    const [y, m, d] = this.workday(master, workdayN).split('-');
    const line = `Повторный приём: ${d}.${m}.${y}`;
    const out = sections.map(([t, v]) => [t, v] as [string, string]);
    const rec = out.find(([t]) => t === 'Назначения и рекомендации');
    if (rec) rec[1] = `${rec[1]}\n${line}`;
    else out.push(['Назначения и рекомендации', line]);
    return out;
  }

  /**
   * Fills the schedule with background patients around the seeded visits: past days mostly attended
   * (with some no-shows and cancellations), future days partly booked, `full` days booked out.
   */
  private buildTraffic() {
    const t = this.seed.traffic;
    if (!t) return;
    this.patientsList.push(...clone(t.patients));
    const today = this.seedDate;
    const nowSec = nowLocalSec(this.now());
    const full = new Set(
      (t.full ?? []).map((f) => {
        const m = this.staff(f.master_id);
        return m ? `${m.id}:${this.workday(m, f.workday)}` : '';
      }),
    );
    for (const m of this.seed.staff) {
      const branch = m.branch_ids[0];
      const services = m.service_ids.map((id) => this.service(branch, id)).filter((x): x is RawService => !!x);
      if (!services.length) continue;
      for (let offset = -t.daysBack; offset <= t.daysAhead; offset++) {
        const date = addDays(today, offset);
        if (!m.days.includes(weekday(date))) continue;
        const rand = rng(`${today}|${m.id}|${date}`);
        const bookedOut = full.has(`${m.id}:${date}`);
        const dayTs = localDayStartTs(date);
        const end = hhmmToSec(m.to);
        // Scripted visits of the day stay where they are; background visits fill the gaps between them.
        const busy = this.journalList
          .filter((j) => j.master_id === m.id && j.rec_status === 1 && tsToLocalDate(j.timefrom) === date)
          .map((j) => [j.timefrom - dayTs, j.timeto - dayTs] as Interval);
        let at = hhmmToSec(m.from);
        while (at < end) {
          const cover = busy.find(([a, b]) => a <= at && b > at);
          if (cover) {
            at = cover[1];
            continue;
          }
          const next = Math.min(end, ...busy.filter(([a]) => a > at).map(([a]) => a));
          const fits = services.filter((x) => x.duration * 60 <= next - at);
          if (!fits.length) {
            at = next;
            continue;
          }
          const svc = fits[Math.floor(rand() * fits.length)];
          const dur = svc.duration * 60;
          if (bookedOut || rand() < t.fill) {
            const started = date < today || (date === today && at <= nowSec);
            const r = rand();
            let status = [1, 1, 4, 4, 5][Math.floor(rand() * 5)];
            let rec = 1;
            if (started) {
              const finished = date < today || at + dur <= nowSec;
              if (finished && r < 0.07) status = 3; // no-show
              else if (finished && r < 0.14) rec = 0; // cancelled in advance
              else status = 2; // attended
            } else if (!bookedOut && r < 0.05) {
              rec = 0;
            }
            const patient = t.patients[Math.floor(rand() * t.patients.length)];
            this.journalList.push(this.makeJournal(patient.id, m.id, branch, [svc.id], date, at, status, rec));
            if (rec === 1) busy.push([at, at + dur]);
          }
          at += dur;
        }
      }
    }
    this.journalList.sort((a, b) => a.timefrom - b.timefrom || a.id - b.id);
  }

  private makeJournal(patient_id: number, master_id: number, branch_id: number, service_ids: number[], date: string, startSec: number, status: number, rec_status: number): RawJournal {
    const dayTs = localDayStartTs(date);
    const services = service_ids.map((id) => this.service(branch_id, id)).filter((s): s is RawService => !!s);
    const duration = services.reduce((a, s) => a + s.duration * 60, 0);
    const id = this.nextId.journal++;
    return {
      id,
      patient_id,
      dateadd: Math.floor(this.now() / 1000),
      day: dayTs,
      timefrom: dayTs + startSec,
      timeto: dayTs + startSec + duration,
      comment: 'Api',
      master_id,
      status,
      rec_status,
      // Deterministic, so every copy of the demo state links protocols to the same visit.
      token: `demo-${id}`,
      branch_id,
      last_update_time: this.stamp(),
      details: services.map((s) => ({
        detail_id: this.nextId.detail++,
        service_id: s.id,
        cost: Number(s.cost),
        serv_cost: Number(s.cost),
        duration: s.duration * 60,
        detail_status: 1,
      })),
    };
  }

  private stamp(): string {
    const ts = Math.floor(this.now() / 1000);
    return `${tsToLocalDate(ts)} ${secToHHMM(ts - localDayStartTs(tsToLocalDate(ts)))}:00`;
  }

  // ---------- helpers ----------

  private branch(id: number): RawBranch | undefined {
    return this.seed.branches.find((b) => b.id === id);
  }

  private service(branchId: number, id: number): RawService | undefined {
    return this.seed.services.find((s) => s.id === id && s.branch_id === branchId);
  }

  private requireBranch(id: number) {
    if (!this.branch(id)) throw new MyDocError('Нет прав на работу с этим филиалом.', 403);
  }

  private servicesFor(branchId: number, master: StaffSeed, ids: number[]): RawService[] {
    const list = ids.map((id) => this.service(branchId, id));
    if (!master.branch_ids.includes(branchId) || list.some((s) => !s || !master.service_ids.includes(s.id))) {
      throw new MyDocError('Одна или несколько услуг недоступны для выбранного мастера/филиала.', 409);
    }
    return list as RawService[];
  }

  private parseIds(csv: string): number[] {
    const ids = String(csv ?? '')
      .split(',')
      .map((x) => Number(x.trim()))
      .filter((x) => Number.isInteger(x) && x > 0);
    if (!ids.length) throw new MyDocError('Не переданы услуги (service_ids).', 400);
    return ids;
  }

  /** Free windows of a master on a date, in seconds from local midnight. */
  private windows(master: StaffSeed, date: string, excludeJournalId?: number): Interval[] {
    if (!master.days.includes(weekday(date))) return [];
    let free: Interval[] = [[hhmmToSec(master.from), hhmmToSec(master.to)]];
    const today = todayLocal(this.now());
    if (date < today) return [];
    if (date === today) {
      const nowSec = Math.ceil(nowLocalSec(this.now()) / 300) * 300;
      free = free.map(([a, b]) => [Math.max(a, nowSec), b] as Interval).filter(([a, b]) => b > a);
    }
    const dayTs = localDayStartTs(date);
    const busy = this.journalList
      .filter((j) => j.master_id === master.id && j.rec_status === 1 && j.id !== excludeJournalId && tsToLocalDate(j.timefrom) === date)
      .map((j) => [j.timefrom - dayTs, j.timeto - dayTs] as Interval);
    for (const [bs, be] of busy) {
      free = free.flatMap(([a, b]) => {
        if (be <= a || bs >= b) return [[a, b] as Interval];
        const parts: Interval[] = [];
        if (bs > a) parts.push([a, bs]);
        if (be < b) parts.push([be, b]);
        return parts;
      });
    }
    return free;
  }

  private availableDates(master: StaffSeed, duration: number): string[] {
    const out: string[] = [];
    let date = todayLocal(this.now());
    for (let i = 0; i < HORIZON_DAYS; i++, date = addDays(date, 1)) {
      if (this.windows(master, date).some(([a, b]) => b - a >= duration)) out.push(date);
    }
    return out;
  }

  private checkSlot(master: StaffSeed, date: string, start: number, duration: number, excludeId?: number) {
    if (!master.days.includes(weekday(date)) || start < hhmmToSec(master.from) || start + duration > hhmmToSec(master.to)) {
      throw new MyDocError('Выбранное время недоступно (нет подходящего окна).', 409);
    }
    const fits = this.windows(master, date, excludeId).some(([a, b]) => start >= a && start + duration <= b);
    if (!fits) {
      const past = date < todayLocal(this.now()) || (date === todayLocal(this.now()) && start < nowLocalSec(this.now()));
      throw new MyDocError(past ? 'Выбранное время недоступно (нет подходящего окна).' : 'Выбранное время уже занято. Выберите другое.', 409);
    }
  }

  // ---------- API ----------

  async branches(): Promise<RawBranch[]> {
    return clone(this.seed.branches);
  }

  async patients(q: { id?: number; phone?: string; iin?: string; fio?: string; branch_id?: number }): Promise<RawPatient[]> {
    const digits = (s: string | null) => String(s ?? '').replace(/\D/g, '');
    return clone(
      this.patientsList.filter(
        (p) =>
          (q.id === undefined || p.id === q.id) &&
          (q.branch_id === undefined || p.branch_id === q.branch_id) &&
          (!q.phone || digits(p.phone).includes(digits(q.phone))) &&
          (!q.iin || p.iin === q.iin) &&
          (!q.fio || p.fio.toLowerCase().includes(q.fio.toLowerCase())),
      ),
    );
  }

  async services(q: { branch_id?: number; id?: number }): Promise<RawService[]> {
    return clone(this.seed.services.filter((s) => (q.branch_id === undefined || s.branch_id === q.branch_id) && (q.id === undefined || s.id === q.id)));
  }

  async bookingServices(q: { branch_id: number; staff_id?: number }): Promise<RawBookingServices> {
    this.requireBranch(q.branch_id);
    const services: RawBookingService[] = [];
    for (const s of this.seed.services.filter((x) => x.branch_id === q.branch_id && x.isonline === 1)) {
      const masters = this.seed.staff.filter(
        (m) => m.branch_ids.includes(q.branch_id) && m.service_ids.includes(s.id) && (q.staff_id === undefined || m.id === q.staff_id),
      );
      const duration = s.duration * 60;
      let first: string | null = null;
      let slots = 0;
      let maxWindow = 0;
      for (const m of masters) {
        const dates = this.availableDates(m, duration);
        if (dates.length && (!first || dates[0] < first)) first = dates[0];
        for (const d of dates.slice(0, 7)) {
          for (const [a, b] of this.windows(m, d)) {
            slots += Math.floor((b - a) / duration);
            maxWindow = Math.max(maxWindow, b - a);
          }
        }
      }
      if (!first) continue;
      services.push({
        id: s.id,
        cat_id: s.cat_id,
        branch_id: s.branch_id,
        name: s.name,
        cost: Number(s.cost),
        minCost: Number(s.cost),
        maxCost: Number(s.cost),
        duration,
        isonline: 1,
        status: 1,
        slots_count: slots,
        max_window: maxWindow,
        first_date: first,
      });
    }
    const catIds = new Set(services.map((s) => s.cat_id));
    return { categories: clone(this.seed.categories.filter((c) => c.branch_id === q.branch_id && catIds.has(c.id))), services };
  }

  async bookingStaff(q: { branch_id: number; service_ids?: string }): Promise<RawStaff[]> {
    this.requireBranch(q.branch_id);
    const ids = q.service_ids ? this.parseIds(q.service_ids) : [];
    const list = this.seed.staff.filter((m) => m.branch_ids.includes(q.branch_id) && ids.every((id) => m.service_ids.includes(id)));
    return list
      .map((m) => {
        const svcs = ids.map((id) => this.service(q.branch_id, id)).filter((s): s is RawService => !!s);
        const duration = svcs.length ? svcs.reduce((a, s) => a + s.duration * 60, 0) : null;
        return {
          id: m.id,
          fullname: m.fullname,
          position: m.position,
          photo: m.photo ?? null,
          reviews_count: m.reviews_count,
          rating: m.rating,
          duration,
          cost: svcs.length ? svcs.reduce((a, s) => a + Number(s.cost), 0) : null,
          sort: null,
          _dates: duration ? this.availableDates(m, duration).length : 1,
        };
      })
      .filter((m) => m._dates > 0)
      .map(({ _dates, ...m }) => m);
  }

  async availability(q: { branch_id: number; service_ids: string; staff_id: number; datetime?: string }): Promise<RawAvailability> {
    this.requireBranch(q.branch_id);
    if (q.datetime && !isDate(q.datetime)) throw new MyDocError('datetime должен быть в формате YYYY-MM-DD.', 400);
    const master = this.staff(q.staff_id);
    if (!master) throw new MyDocError('Мастер не найден.', 404);
    const ids = this.parseIds(q.service_ids);
    const duration = this.servicesFor(q.branch_id, master, ids).reduce((a, s) => a + s.duration * 60, 0);
    const dates = this.availableDates(master, duration);
    const date = q.datetime ?? dates[0] ?? null;
    const slots = date
      ? this.windows(master, date)
          .filter(([a, b]) => b - a >= duration)
          .map(([from, to]) => ({ from, to, from_time: secToHHMM(from), to_time: secToHHMM(to) }))
      : [];
    return {
      date,
      date_ts: date ? localDayStartTs(date) : null,
      master_id: master.id,
      service_ids: ids,
      min_duration: duration,
      slots,
      available_dates: dates,
    };
  }

  async createAppointment(body: CreateAppointmentBody): Promise<RawCreatedAppointment> {
    this.requireBranch(body.branch_id);
    const master = this.staff(body.master_id);
    if (!master) throw new MyDocError('Мастер не найден.', 404);
    if (!isDate(body.day) || !isTime(body.time_from)) throw new MyDocError('Неверный формат day или time_from.', 400);
    const ids = this.parseIds(body.service_ids);
    const services = this.servicesFor(body.branch_id, master, ids);
    const duration = services.reduce((a, s) => a + s.duration * 60, 0);
    const start = hhmmToSec(body.time_from);
    this.checkSlot(master, body.day, start, duration);

    let patient: RawPatient | undefined;
    let isNew = false;
    if (body.cl_id) {
      patient = this.patientsList.find((p) => p.id === body.cl_id);
      if (!patient) throw new MyDocError(`Пациент с ID [${body.cl_id}] не найден или нет прав на его просмотр.`, 404);
      if (patient.online_access === 0) throw new MyDocError('У пациента нет доступа к онлайн-записи. Обратитесь к администратору.', 403);
    } else {
      const missing = ['cl_name', 'cl_dob', 'cl_sex', 'cl_phone'].filter((k) => !(body as Record<string, unknown>)[k]);
      if (body.cl_resident === 1 && !body.cl_iin) missing.push('cl_iin');
      if (missing.length) throw new MyDocError(`Отсутствуют обязательные параметры: ${missing.join(', ')}`, 400);
      if (body.cl_iin && !/^\d{12}$/.test(body.cl_iin)) throw new MyDocError('ИИН должен содержать 12 цифр.', 400);
      patient = body.cl_iin ? this.patientsList.find((p) => p.iin === body.cl_iin) : undefined;
      if (!patient) {
        const [d, m, y] = String(body.cl_dob).split('.');
        patient = {
          id: this.nextId.patient++,
          branch_id: body.branch_id,
          fio: String(body.cl_name),
          dob: `${y}-${m}-${d}`,
          sex: Number(body.cl_sex),
          phone: String(body.cl_phone),
          iin: body.cl_iin ?? null,
          resident: body.cl_resident ?? 1,
          online_access: 1,
          last_update_time: this.stamp(),
        };
        this.patientsList.push(patient);
        isNew = true;
      }
    }
    const j = this.makeJournal(patient.id, master.id, body.branch_id, ids, body.day, start, 1, 1);
    this.journalList.push(j);
    return {
      id: j.id,
      token: j.token ?? undefined,
      day: body.day,
      time_from: secToHHMM(start),
      time_to: secToHHMM(start + duration),
      master_id: master.id,
      patient_id: patient.id,
      is_new_patient: isNew,
      total_cost: services.reduce((a, s) => a + Number(s.cost), 0),
      duration,
    };
  }

  async cancelAppointment(id: number, q: { branch_id?: number; comment?: string }): Promise<RawCancelled> {
    const j = this.journalList.find((x) => x.id === id && (q.branch_id === undefined || x.branch_id === q.branch_id));
    if (!j) throw new MyDocError(`Запись с ID [${id}] не найдена или нет прав на её отмену.`, 404);
    if (j.rec_status === 1) {
      j.rec_status = 0;
      if (q.comment) j.comment = q.comment.slice(0, 255);
      j.last_update_time = this.stamp();
    }
    return { id: j.id, status: 0, comment: j.comment ?? null, cancelled_at: j.last_update_time ?? this.stamp() };
  }

  async moveAppointment(id: number, body: MoveAppointmentBody): Promise<RawMovedAppointment> {
    const j = this.journalList.find((x) => x.id === id);
    if (!j) throw new MyDocError(`Запись с ID [${id}] не найдена или нет прав на её просмотр.`, 404);
    if (j.rec_status !== 1) throw new MyDocError('Запись отменена, перенос невозможен.', 409);
    const master = this.staff(body.master_id);
    if (!master) throw new MyDocError('Мастер не найден.', 404);
    if (!isDate(body.day) || !isTime(body.time_from)) throw new MyDocError('Неверный формат day или time_from.', 400);
    const ids = this.parseIds(body.service_ids);
    const services = this.servicesFor(j.branch_id, master, ids);
    const duration = services.reduce((a, s) => a + s.duration * 60, 0);
    const start = hhmmToSec(body.time_from);
    this.checkSlot(master, body.day, start, duration, j.id);
    const moved = this.makeJournal(j.patient_id, master.id, j.branch_id, ids, body.day, start, j.status, 1);
    Object.assign(j, { day: moved.day, timefrom: moved.timefrom, timeto: moved.timeto, master_id: master.id, details: moved.details, last_update_time: this.stamp() });
    return {
      id: j.id,
      day: body.day,
      time_from: secToHHMM(start),
      time_to: secToHHMM(start + duration),
      master_id: master.id,
      patient_id: j.patient_id,
      duration,
      total_cost: services.reduce((a, s) => a + Number(s.cost), 0),
      updated_at: j.last_update_time,
    };
  }

  async journal(q: { id?: number; patient_id?: number; master_id?: number; branch_id?: number; day?: string; rec_status?: number }): Promise<RawJournal[]> {
    return clone(
      this.journalList
        .filter(
          (j) =>
            (q.id === undefined || j.id === q.id) &&
            (q.patient_id === undefined || j.patient_id === q.patient_id) &&
            (q.master_id === undefined || j.master_id === q.master_id) &&
            (q.branch_id === undefined || j.branch_id === q.branch_id) &&
            (q.rec_status === undefined || j.rec_status === q.rec_status) &&
            (q.day === undefined || tsToLocalDate(j.timefrom) === q.day),
        )
        .sort((a, b) => a.timefrom - b.timefrom),
    );
  }

  async patientSeeing(q: { id?: number; patient_id?: number; user_id?: number; branch_id?: number }): Promise<RawSeeing[]> {
    return clone(
      this.seeingList.filter(
        (s) =>
          (q.id === undefined || s.id === q.id) &&
          (q.patient_id === undefined || s.patient_id === q.patient_id) &&
          (q.user_id === undefined || s.user_id === q.user_id) &&
          (q.branch_id === undefined || s.branch_id === q.branch_id),
      ),
    );
  }

  async users(q: { id?: number; branch_id?: number }): Promise<RawUser[]> {
    return this.seed.staff
      .filter((m) => (q.id === undefined || m.id === q.id) && (q.branch_id === undefined || m.branch_ids.includes(q.branch_id)))
      .map((m) => ({ id: m.id, fullname: m.fullname, username: m.username }));
  }

  async worktime(q: { branch_id?: number; doc_id?: number; day?: number }): Promise<RawWorktime[]> {
    const date = tsToLocalDate(q.day ?? Math.floor(this.now() / 1000));
    const dayTs = localDayStartTs(date);
    return this.seed.staff
      .filter((m) => (q.doc_id === undefined || m.id === q.doc_id) && (q.branch_id === undefined || m.branch_ids.includes(q.branch_id)) && m.days.includes(weekday(date)))
      .map((m, i) => ({
        id: 100 + i,
        branch_id: q.branch_id ?? m.branch_ids[0],
        day: dayTs,
        doc_id: m.id,
        // As in the live clinic: user_id is whoever entered the shift (the administrator), doc_id is the doctor.
        user_id: 1,
        time_from: dayTs + hhmmToSec(m.from),
        time_to: dayTs + hhmmToSec(m.to),
        is_staff: 1,
      }));
  }

  async countries(): Promise<RawCountry[]> {
    return [{ id: 1, name: 'Казахстан', prefix: '7', code: 'KZ', mask: '999 999 9999' }];
  }

  async patientSources(): Promise<RawSource[]> {
    return [{ id: 21, name: 'Мобильное приложение' }];
  }

  async saveProtocol(body: SaveProtocolBody): Promise<{ id: number }> {
    const j = this.journalList.find((x) => x.id === body.journal_id);
    if (!j || j.patient_id !== body.patient_id || j.master_id !== body.user_id) {
      throw new MyDocError(`Запись с ID [${body.journal_id}] не найдена или нет прав на её просмотр.`, 404);
    }
    const details = body.details.map((d) => ({ detail_id: this.nextId.detail++, ...d }));
    const existing = this.seeingList.find((s) => s.token && s.token === j.token);
    if (existing) {
      existing.details = details;
      existing.last_update_time = this.stamp();
      return { id: existing.id };
    }
    const rec: RawSeeing = {
      id: this.nextId.seeing++,
      patient_id: j.patient_id,
      user_id: j.master_id,
      create_date: Math.floor(this.now() / 1000),
      status: 1,
      token: j.token ?? null,
      branch_id: j.branch_id,
      last_update_time: this.stamp(),
      details,
    };
    this.seeingList.push(rec);
    if ([1, 4, 5].includes(j.status)) j.status = 2;
    return { id: rec.id };
  }
}
