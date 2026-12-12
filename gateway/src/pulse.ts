/**
 * "Пульс клиники": numbers a clinic owner wants on the phone, computed only from MyDoc data
 * (/journal, /worktime, /services, /users). Pure functions, so they are easy to test.
 */

import type { RawJournal, RawService, RawWorktime } from './mydoc/api.ts';
import { tsToLocalTime } from './time.ts';

export type People = { names: Map<number, string>; positions: Map<number, string>; photos: Map<number, string | null> };

type Seg = [number, number];
type NextFree = { doctorId: number; doctorName: string; time: string; ts: number };

const isActive = (j: RawJournal) => j.rec_status === 1;
/** Takes up the doctor's time and brings money: active and not a no-show. */
const counts = (j: RawJournal) => isActive(j) && j.status !== 3;
const price = (j: RawJournal) => j.details.filter((d) => d.detail_status !== 0).reduce((a, d) => a + (Number(d.cost) || 0), 0);
/** 1 отмена, 2 отмены, 5 отмен */
export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

const length = (segs: Seg[]) => segs.reduce((a, [x, y]) => a + Math.max(0, y - x), 0);

function subtract(segs: Seg[], busy: Seg[]): Seg[] {
  let out = segs;
  for (const [bs, be] of busy) {
    out = out.flatMap(([a, b]): Seg[] => {
      if (be <= a || bs >= b) return [[a, b]];
      const parts: Seg[] = [];
      if (bs > a) parts.push([a, bs]);
      if (be < b) parts.push([be, b]);
      return parts;
    });
  }
  return out;
}

/**
 * One day of a clinic (or one branch): load per doctor, statuses, expected revenue,
 * and the free time left from `freeFromTs` on (now for today, the start of the day for future days).
 */
export function dayPulse(journal: RawJournal[], work: RawWorktime[], people: People, freeFromTs: number, avgVisitMin = 30) {
  const shifts = new Map<number, Seg[]>();
  for (const w of work) {
    // doc_id is the doctor; user_id is whoever typed the shift in (the administrator in the live clinic).
    const id = w.doc_id || w.user_id;
    shifts.set(id, [...(shifts.get(id) ?? []), [w.time_from, w.time_to]]);
  }
  const busy = new Map<number, { segs: Seg[]; visits: number; revenue: number }>();
  for (const j of journal.filter(counts)) {
    const b = busy.get(j.master_id) ?? { segs: [], visits: 0, revenue: 0 };
    b.segs.push([j.timefrom, j.timeto]);
    b.visits += 1;
    b.revenue += price(j);
    busy.set(j.master_id, b);
  }

  let nextFree: NextFree | null = null;
  const doctors = [...new Set([...shifts.keys(), ...busy.keys()])]
    .map((id) => {
      const shift = shifts.get(id) ?? [];
      const b = busy.get(id) ?? { segs: [], visits: 0, revenue: 0 };
      const bookedMin = Math.round(length(b.segs) / 60);
      const workMin = Math.max(Math.round(length(shift) / 60), bookedMin);
      const free = subtract(
        shift.map(([a, z]): Seg => [Math.max(a, freeFromTs), z]).filter(([a, z]) => z > a),
        b.segs,
      ).filter(([a, z]) => z - a >= avgVisitMin * 60);
      const name = people.names.get(id) ?? `Врач №${id}`;
      const first = free.reduce<Seg | null>((m, s) => (!m || s[0] < m[0] ? s : m), null);
      if (first && (!nextFree || first[0] < nextFree.ts)) nextFree = { doctorId: id, doctorName: name, time: tsToLocalTime(first[0]), ts: first[0] };
      return {
        id,
        name,
        position: people.positions.get(id) ?? '',
        photo: people.photos.get(id) ?? null,
        workMin,
        bookedMin,
        freeMin: Math.round(length(free) / 60),
        extraVisits: free.reduce((a, [x, y]) => a + Math.floor((y - x) / 60 / avgVisitMin), 0),
        visits: b.visits,
        revenue: b.revenue,
        load: workMin ? bookedMin / workMin : 0,
      };
    })
    .sort((a, b) => b.load - a.load || b.visits - a.visits);

  const workMin = doctors.reduce((a, d) => a + d.workMin, 0);
  const bookedMin = doctors.reduce((a, d) => a + d.bookedMin, 0);
  const active = journal.filter(isActive);
  const found = nextFree as NextFree | null;
  return {
    load: workMin ? bookedMin / workMin : 0,
    workMin,
    bookedMin,
    freeMin: doctors.reduce((a, d) => a + d.freeMin, 0),
    /** How many more average visits still fit into the free time. */
    extraVisits: doctors.reduce((a, d) => a + d.extraVisits, 0),
    nextFree: found ? { doctorId: found.doctorId, doctorName: found.doctorName, time: found.time } : null,
    revenueExpected: journal.filter(counts).reduce((a, j) => a + price(j), 0),
    counts: {
      total: active.length,
      waiting: active.filter((j) => j.status === 1).length,
      confirmed: active.filter((j) => j.status === 4).length,
      prepaid: active.filter((j) => j.status === 5).length,
      arrived: active.filter((j) => j.status === 2).length,
      noShow: active.filter((j) => j.status === 3).length,
      cancelled: journal.filter((j) => j.rec_status === 0).length,
      /** Still ahead: not attended, not a no-show, and not started yet. */
      upcoming: active.filter((j) => j.status !== 2 && j.status !== 3 && j.timefrom >= freeFromTs).length,
    },
    doctors,
  };
}

/** Several days: visits, no-shows, cancellations, revenue of attended visits, top services and doctors, plain-language tips. */
export function weekPulse(days: { date: string; journal: RawJournal[] }[], services: Map<number, RawService>, people: People, waitingCount: number) {
  const perDay = days.map(({ date, journal }) => ({
    date,
    visits: journal.filter(counts).length,
    done: journal.filter((j) => isActive(j) && j.status === 2).length,
    noShows: journal.filter((j) => isActive(j) && j.status === 3).length,
    cancelled: journal.filter((j) => j.rec_status === 0).length,
    revenue: journal.filter((j) => isActive(j) && j.status === 2).reduce((a, j) => a + price(j), 0),
  }));
  const sum = (k: 'visits' | 'done' | 'noShows' | 'cancelled' | 'revenue') => perDay.reduce((a, d) => a + d[k], 0);
  const done = sum('done');
  const noShows = sum('noShows');
  const totals = {
    visits: sum('visits'),
    done,
    noShows,
    cancelled: sum('cancelled'),
    revenue: sum('revenue'),
    noShowRate: done + noShows ? noShows / (done + noShows) : 0,
    avgCheck: done ? Math.round(sum('revenue') / done) : 0,
  };

  const bySvc = new Map<number, { count: number; revenue: number }>();
  const byDoc = new Map<number, { visits: number; revenue: number }>();
  for (const { journal } of days) {
    for (const j of journal.filter(counts)) {
      for (const d of j.details.filter((x) => x.detail_status !== 0)) {
        const s = bySvc.get(d.service_id) ?? { count: 0, revenue: 0 };
        s.count += 1;
        s.revenue += Number(d.cost) || 0;
        bySvc.set(d.service_id, s);
      }
      const doc = byDoc.get(j.master_id) ?? { visits: 0, revenue: 0 };
      doc.visits += 1;
      doc.revenue += price(j);
      byDoc.set(j.master_id, doc);
    }
  }
  const topServices = [...bySvc]
    .map(([id, v]) => ({ id, name: services.get(id)?.name ?? `Услуга №${id}`, ...v }))
    .sort((a, b) => b.count - a.count || b.revenue - a.revenue)
    .slice(0, 4);
  const topDoctors = [...byDoc]
    .map(([id, v]) => ({ id, name: people.names.get(id) ?? `Врач №${id}`, position: people.positions.get(id) ?? '', photo: people.photos.get(id) ?? null, ...v }))
    .sort((a, b) => b.visits - a.visits)
    .slice(0, 3);

  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const tips: string[] = [];
  if (totals.noShowRate >= 0.05) {
    tips.push(`Неявки — ${pct(totals.noShowRate)} визитов за 7 дней. Просите пациентов подтверждать запись в WhatsApp за 2 часа: так пустых окон становится меньше.`);
  }
  if (totals.cancelled > 0) {
    const n = totals.cancelled;
    tips.push(`${n} ${plural(n, 'отмена', 'отмены', 'отмен')} за неделю. Освободившееся время приложение само предлагает пациентам из листа ожидания.`);
  }
  if (waitingCount > 0) {
    const who = plural(waitingCount, 'пациент', 'пациента', 'пациентов');
    tips.push(`В листе ожидания ${waitingCount} ${who}: этот спрос не поместился в расписание. Можно открыть дополнительные часы.`);
  }
  const top = topServices[0];
  if (top) tips.push(`Самая востребованная услуга недели — «${top.name}»: ${top.count} ${plural(top.count, 'запись', 'записи', 'записей')}.`);

  return { from: days[0]?.date ?? '', to: days.at(-1)?.date ?? '', days: perDay, totals, topServices, topDoctors, tips };
}
