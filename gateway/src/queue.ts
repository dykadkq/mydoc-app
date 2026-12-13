/** A separate operational queue. Never overwrite the clinic's journal or mark a medical service as delivered. */
import { hmac, safeEqual } from './crypto.ts';
import { HttpError } from './http.ts';
import type { RawJournal } from './mydoc/api.ts';
import { Postgrest, type SupabaseCreds } from './supabase.ts';
import { addDays, isDate, todayLocal, tsToLocalDate, tsToLocalTime } from './time.ts';

export type QueueKey = { clinic: string; branch: number; doctor: number; date: string };
/**
 * `called`: the doctor pressed «Пригласить», the patient's card says to come in. `skipped`: the patient did not come
 * when the queue reached them. Both live only in this operational queue: the clinic's journal is never changed,
 * because MyDoc API v1.1 has no method to set a visit's status.
 */
export type QueueRow = {
  scope: string; slot: string; day: string;
  state: 'settings' | 'here' | 'called' | 'skipped' | 'done'; delay: number; room: string;
};
export interface QueueStore {
  read(scope: string): Promise<QueueRow[]>;
  save(row: QueueRow): Promise<void>;
}
export class MemoryQueue implements QueueStore {
  private rows = new Map<string, QueueRow>();
  async read(scope: string) {
    return [...this.rows.values()].filter(r => r.scope === scope);
  }
  async save(row: QueueRow) {
    this.rows.set(row.scope + '/' + row.slot, row);
  }
}
export class SupabaseQueue implements QueueStore {
  private db: Postgrest;
  constructor(creds: SupabaseCreds, fetchImpl?: typeof fetch) {
    this.db = new Postgrest(creds, fetchImpl);
  }
  async read(scope: string) {
    return await this.db.call('GET', '/visit_queue?scope=eq.' + encodeURIComponent(scope) + '&select=*') as QueueRow[];
  }
  async save(row: QueueRow) {
    await this.db.call('POST', '/visit_queue?on_conflict=scope,slot', row, 'resolution=merge-duplicates,return=minimal');
  }
}

export function queueScope(k: QueueKey) {
  return [k.clinic, k.branch, k.doctor, k.date].join(':');
}
export function queueRow(k: QueueKey, state: QueueRow['state'], j?: RawJournal): QueueRow {
  return { scope: queueScope(k), slot: j ? slot(j) : 'settings', day: k.date, state, delay: 0, room: '' };
}
const slot = (j: RawJournal) => j.id + ':' + j.timefrom;
export const eligible = (j: RawJournal) => j.rec_status === 1 && [1, 4, 5].includes(j.status);

export function checkQueueDate(date: string, now: number, demo: boolean) {
  const today = todayLocal(now);
  if (!isDate(date) || date < today || date > (demo ? addDays(today, 7) : today)) {
    throw new HttpError(409, 'Очередь доступна в день приёма.', 'queue_date');
  }
  return date !== today;
}

export function line(k: QueueKey, journal: RawJournal[], marks: QueueRow[]) {
  const settings = marks.find(r => r.state === 'settings');
  const states = new Map(marks.map(r => [r.slot, r.state]));
  const visits = journal.filter(j => j.master_id === k.doctor && j.branch_id === k.branch &&
    tsToLocalDate(j.timefrom) === k.date && eligible(j))
    .sort((a, b) => a.timefrom - b.timefrom || a.id - b.id)
    .map(j => ({ j, state: states.get(slot(j)) ?? 'waiting' }));
  return { visits, delay: settings?.delay ?? 0, room: settings?.room ?? '' };
}

export function patientView(data: ReturnType<typeof line>, id: number, now: number, preview: boolean) {
  const { visits, delay, room } = data;
  const index = visits.findIndex(v => v.j.id === id);
  if (index < 0) throw new HttpError(409, 'Запись больше не в очереди.', 'queue_closed');
  const { j, state } = visits[index];
  const clock = Math.floor(now / 1000);
  // Someone invited is still in front; someone who did not come is not.
  const ahead = visits.slice(0, index).filter(v => v.state !== 'done' && v.state !== 'skipped' &&
    (v.state === 'here' || v.state === 'called' || v.j.timeto + delay * 60 > clock));
  // A scheduled time is a lower bound. Do not promise an earlier appointment after a cancellation.
  const expected = Math.max(j.timefrom + delay * 60, clock + ahead.reduce((s, v) =>
    s + Math.max(0, v.j.timeto - Math.max(v.j.timefrom, clock - delay * 60)), 0));
  return {
    state, delay, room, preview, ahead: state === 'done' ? 0 : ahead.length, totalBefore: index,
    expected: tsToLocalTime(expected), nextDay: tsToLocalDate(expected) !== tsToLocalDate(j.timefrom),
    minutes: Math.max(0, Math.ceil((expected - clock) / 60)),
  };
}

// The screen rotates every 90 s. A short overlap covers scanning just as the code changes.
// Same code throughout a branch; no patient, doctor, session or appointment data on the display.
const PERIOD = 90_000;
async function digits(k: QueueKey, bucket: number, secret: string) {
  const mac = await hmac(secret, JSON.stringify(['mydoc-arrival-v1', k.clinic, k.branch, k.date, bucket]));
  return String(new DataView(mac.buffer, mac.byteOffset).getUint32(0) % 100_000_000).padStart(8, '0');
}
export async function branchCode(k: QueueKey, now: number, secret: string) {
  const bucket = Math.floor(now / PERIOD);
  return { code: await digits(k, bucket, secret), refreshIn: PERIOD - now % PERIOD };
}
export async function matchesCode(k: QueueKey, input: unknown, now: number, secret: string) {
  if (typeof input !== 'string' || !/^\d{8}$/.test(input)) return false;
  const enc = new TextEncoder();
  const match = async (bucket: number) => safeEqual(enc.encode(input), enc.encode(await digits(k, bucket, secret)));
  const current = Math.floor(now / PERIOD);
  return await match(current) || (now % PERIOD < 30_000 && await match(current - 1));
}
