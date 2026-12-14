/**
 * Client for the live MyDoc API.
 *
 * - The subscriber token never leaves the gateway.
 * - All calls of one token go through a queue spaced by `minIntervalMs`
 *   (the API allows one request per 2 seconds).
 * - Reference data is cached; bookings invalidate the cached journal and slots.
 * - Only GET requests are retried; writes are never repeated automatically,
 *   so a network glitch cannot create a second appointment.
 */

import { todayLocal } from '../time.ts';
import type { SharedCache } from './sharedcache.ts';
import { tidy } from './tidy.ts';
import type {
  CreateAppointmentBody,
  MoveAppointmentBody,
  MyDocApi,
  RawAvailability,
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

type Query = Record<string, string | number | undefined>;

type Envelope = {
  IsSuccess?: boolean;
  Error?: string | null;
  Data?: unknown;
  Pagination?: { NextCursor?: string | null; HasMore?: boolean; Page?: number; TotalPages?: number } | null;
};

export type RealOptions = {
  baseUrl?: string;
  token: string;
  minIntervalMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Answers kept between gateway workers (a cloud worker lives for seconds). */
  shared?: SharedCache;
};

/** Serialises calls so that two requests never start closer than `intervalMs`. */
export class Limiter {
  private chain: Promise<void> = Promise.resolve();
  private last = 0;
  private interval: number;
  private now: () => number;
  private sleep: (ms: number) => Promise<void>;

  constructor(intervalMs: number, now: () => number, sleep: (ms: number) => Promise<void>) {
    this.interval = intervalMs;
    this.now = now;
    this.sleep = sleep;
  }

  run<T>(fn: () => Promise<T>): Promise<T> {
    const turn = this.chain.then(async () => {
      const wait = this.last + this.interval - this.now();
      if (wait > 0) await this.sleep(wait);
      this.last = this.now();
    });
    this.chain = turn.catch(() => undefined);
    return turn.then(fn);
  }
}

const TTL: Record<string, number> = {
  '/branches': 1800,
  '/users': 1800,
  '/services': 1800,
  '/countries': 86400,
  '/patientsources': 86400,
  '/bookingservices': 120,
  // Who takes online bookings changes rarely, and the chat list asks for it on every poll.
  '/bookingstaff': 600,
  '/patients': 120,
  '/worktime': 300,
  '/bookingavailability': 15,
  '/journal': 10,
  '/patientseeing': 30,
};

const MAX_PAGES = 4;

/**
 * How long past its TTL an answer is still shown while the fresh one loads in the background (seconds). MyDoc takes one
 * request in 2 s, so waiting for every expired answer made each screen slow. Absent paths always wait: free slots and
 * patient lookups by phone, IIN or name. Bookings, moves and access checks read with `fresh` and never see these.
 */
const STALE: Record<string, number> = {
  '/branches': 43200,
  '/users': 43200,
  '/services': 43200,
  '/bookingservices': 43200,
  '/bookingstaff': 43200,
  '/countries': 86400,
  '/patientsources': 86400,
  '/worktime': 21600,
  '/journal': 7200,
  '/patientseeing': 7200,
};
/** A card read by its number, for the name and age on a schedule. */
const STALE_PATIENT_BY_ID = 21600;

/** A finished day's journal changes rarely, and our own writes clear the cache anyway: the owner's week is 7 such reads. */
const PAST_JOURNAL_TTL = 600;

/** MyDoc's answer to a path it does not have, sent with HTTP 200: "Ресурс [/api/patient-seeing] не найден." */
const NO_ROUTE = /^Ресурс \[[^\]]*\] не найден/;

/**
 * The live API sends visit and shift times as seconds from the start of `day` (local midnight), e.g. 32400 = 09:00.
 * The gateway works with absolute Unix timestamps, so such offsets are added to `day`. Absolute values pass through.
 */
export function withAbsoluteTimes<T>(row: T, day: number, fields: (keyof T)[]): T {
  const out = { ...row };
  for (const f of fields) {
    const v = out[f];
    if (typeof v === 'number' && v >= 0 && v < 3 * 86400 && typeof day === 'number' && day > 86400) {
      (out as Record<keyof T, unknown>)[f] = day + v;
    }
  }
  return out;
}

export class RealMyDoc implements MyDocApi {
  readonly mode = 'live' as const;
  private baseUrl: string;
  private token: string;
  private fetchImpl: typeof fetch;
  private now: () => number;
  private limiter: Limiter;
  private cache = new Map<string, { exp: number; value: unknown }>();
  private store?: SharedCache;
  /**
   * GETs still on their way. Screens of the app ask for the same lists at once (upcoming and past visits, chats),
   * and with one request per 2 s every duplicate costs a whole slot: a later caller joins the request in flight.
   */
  private inflight = new Map<string, Promise<unknown>>();
  /** Bumped by every write: a GET that started before it must not put pre-write data into the cache. */
  private generation = 0;

  constructor(opts: RealOptions) {
    this.baseUrl = (opts.baseUrl ?? 'https://api.my-doc.kz/api').replace(/\/+$/, '');
    this.token = opts.token;
    this.fetchImpl = opts.fetchImpl ?? ((input, init) => fetch(input, init));
    this.now = opts.now ?? Date.now;
    const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    this.limiter = new Limiter(opts.minIntervalMs ?? 2100, this.now, sleep);
    this.store = opts.shared;
  }

  private url(path: string, q?: Query): string {
    const u = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(q ?? {})) {
      if (v !== undefined && v !== '') u.searchParams.set(k, String(v));
    }
    return u.toString();
  }

  private async send(method: string, url: string, body?: unknown): Promise<{ status: number; env: Envelope }> {
    const res = await this.limiter.run(() =>
      this.fetchImpl(url, {
        method,
        headers: {
          Authorization: this.token,
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      }),
    );
    let env: Envelope = {};
    try {
      env = tidy((await res.json()) as Envelope);
    } catch {
      env = { IsSuccess: false, Error: `MyDoc вернул не JSON (HTTP ${res.status}).` };
    }
    return { status: res.status, env };
  }

  private fail(status: number, env: Envelope): never {
    const msg = env.Error || `Ошибка MyDoc API (HTTP ${status}).`;
    if (status === 401) throw new MyDocError('Шлюз не авторизован в MyDoc: проверьте токен клиники.', 502);
    if (NO_ROUTE.test(msg)) throw new MyDocError(`Шлюз обратился к MyDoc по неверному адресу (${msg}). Нужна правка шлюза.`, 502);
    throw new MyDocError(msg, status >= 400 ? status : 409);
  }

  /**
   * A cached answer, the request already in flight for this URL, or a new one whose answer is cached for `ttl` seconds.
   * An answer up to `stale` seconds past its TTL comes back at once, and a fresh read starts behind it.
   */
  private shared<T>(url: string, ttl: number, load: () => Promise<T>, stale = 0): Promise<T> {
    const hit = this.cache.get(url);
    const now = this.now();
    if (hit && hit.exp > now) return Promise.resolve(hit.value as T);
    const running = this.inflight.get(url);
    if (hit && hit.exp + stale * 1000 > now) {
      // A failed refresh keeps the old answer; the next caller tries again.
      if (!running) this.start(url, ttl, load).catch(() => undefined);
      return Promise.resolve(hit.value as T);
    }
    if (running) return running as Promise<T>;
    // Only answers that may be shown late are worth sharing: free slots and lookups by phone always ask MyDoc.
    if (this.store && stale > 0) return this.fromStore(url, ttl, load, stale);
    return this.start(url, ttl, load, stale);
  }

  /** Another worker may already have read this: look in the shared store before spending MyDoc's 2 seconds. */
  private fromStore<T>(url: string, ttl: number, load: () => Promise<T>, stale: number): Promise<T> {
    const gen = this.generation;
    const self: { p?: Promise<T> } = {};
    const p: Promise<T> = (async () => {
      const row = await this.store!.get(url).catch(() => null);
      const now = this.now();
      if (row && gen === this.generation && row.staleUntil > now) {
        this.cache.set(url, { exp: row.exp, value: row.value });
        if (row.exp <= now) this.start(url, ttl, load, stale).catch(() => undefined);
        return row.value as T;
      }
      if (this.inflight.get(url) === self.p) this.inflight.delete(url);
      return this.start(url, ttl, load, stale);
    })();
    self.p = p;
    this.inflight.set(url, p);
    void p.finally(() => {
      if (this.inflight.get(url) === p) this.inflight.delete(url);
    }).catch(() => undefined);
    return p;
  }

  private start<T>(url: string, ttl: number, load: () => Promise<T>, stale = 0): Promise<T> {
    const gen = this.generation;
    const p = load()
      .then(async (value) => {
        if (gen !== this.generation) return value;
        const exp = this.now() + ttl * 1000;
        this.cache.set(url, { exp, value });
        if (this.store && stale > 0) {
          // Waited for, so a worker that stops right after answering still leaves the answer behind.
          await this.store.set(url, this.pathOf(url), value, exp, exp + stale * 1000).catch(() => undefined);
        }
        return value;
      })
      .finally(() => {
        if (this.inflight.get(url) === p) this.inflight.delete(url);
      });
    this.inflight.set(url, p);
    return p;
  }

  private pathOf(url: string): string {
    return new URL(url).pathname.replace(new URL(this.baseUrl).pathname, '');
  }

  /** GET with cache, one retry on network/5xx/429, pagination; 404 on a list means "nothing found". */
  private list<T>(path: string, q: Query = {}, fresh = false, ttl = TTL[path] ?? 30): Promise<T[]> {
    const load = async () => {
      const out: T[] = [];
      let query: Query = { ...q };
      for (let page = 0; page < MAX_PAGES; page++) {
        const { status, env } = await this.getWithRetry(this.url(path, query));
        // "Ресурс [/api/x] не найден" means the path itself is wrong: that is a bug to surface, not an empty list.
        const noRoute = NO_ROUTE.test(env.Error ?? '');
        if (!noRoute && (status === 404 || (env.IsSuccess === false && status === 200 && /не найден/i.test(env.Error ?? '')))) break;
        if (status >= 400 || env.IsSuccess === false) this.fail(status, env);
        const data = env.Data;
        if (Array.isArray(data)) out.push(...(data as T[]));
        else if (data) out.push(data as T);
        const p = env.Pagination;
        if (p?.HasMore && p.NextCursor) query = { ...q, cursor: p.NextCursor };
        else if (p?.Page && p?.TotalPages && p.Page < p.TotalPages) query = { ...q, page: p.Page + 1 };
        else break;
      }
      return out;
    };
    const byIdOnly = q.id !== undefined && Object.keys(q).every((k) => k === 'id' || k === 'limit');
    const stale = path === '/patients' ? (byIdOnly ? STALE_PATIENT_BY_ID : 0) : (STALE[path] ?? 0);
    return fresh ? load() : this.shared(this.url(path, q), ttl, load, stale);
  }

  private one<T>(path: string, q: Query, fresh = false): Promise<T> {
    const url = this.url(path, q);
    const load = async () => {
      const { status, env } = await this.getWithRetry(url);
      if (status >= 400 || env.IsSuccess === false) this.fail(status, env);
      return env.Data as T;
    };
    return fresh ? load() : this.shared(url, TTL[path] ?? 30, load, STALE[path] ?? 0);
  }

  private async getWithRetry(url: string): Promise<{ status: number; env: Envelope }> {
    try {
      const r = await this.send('GET', url);
      if (r.status === 429 || r.status >= 500) return await this.send('GET', url);
      return r;
    } catch {
      try {
        return await this.send('GET', url);
      } catch {
        throw new MyDocError('MyDoc API недоступен. Проверьте соединение и попробуйте ещё раз.', 503);
      }
    }
  }

  private async write<T>(method: string, path: string, body?: unknown, q?: Query): Promise<T> {
    let r: { status: number; env: Envelope };
    try {
      r = await this.send(method, this.url(path, q), body);
    } catch {
      throw new MyDocError('Нет связи с MyDoc. Запись не изменена — проверьте её в списке и попробуйте снова.', 503);
    }
    if (r.status >= 400 || r.env.IsSuccess === false) this.fail(r.status, r.env);
    await this.invalidate(['/journal', '/bookingavailability', '/bookingservices', '/bookingstaff', '/patients']);
    return r.env.Data as T;
  }

  /** Forgets these paths here and, before the write returns, in the shared store: no worker shows the old journal. */
  private async invalidate(prefixes: string[]) {
    this.generation++;
    const base = new URL(this.baseUrl).pathname;
    for (const map of [this.cache, this.inflight] as Map<string, unknown>[]) {
      for (const key of map.keys()) {
        const path = new URL(key).pathname.replace(base, '');
        if (prefixes.some((p) => path.startsWith(p))) map.delete(key);
      }
    }
    if (this.store) await this.store.drop(prefixes).catch(() => undefined);
  }

  branches() {
    return this.list<RawBranch>('/branches', { limit: 100 });
  }
  patients(q: { id?: number; phone?: string; iin?: string; fio?: string; branch_id?: number }, fresh = false) {
    return this.list<RawPatient>('/patients', { ...q, limit: 50 }, fresh);
  }
  services(q: { branch_id?: number; id?: number }) {
    return this.list<RawService>('/services', { ...q, limit: 200 });
  }
  bookingServices(q: { branch_id: number; staff_id?: number }) {
    return this.one<RawBookingServices>('/bookingservices', q);
  }
  bookingStaff(q: { branch_id: number; service_ids?: string }) {
    return this.list<RawStaff>('/bookingstaff', q);
  }
  availability(q: { branch_id: number; service_ids: string; staff_id: number; datetime?: string }, fresh = false) {
    return this.one<RawAvailability>('/bookingavailability', q, fresh);
  }
  createAppointment(body: CreateAppointmentBody) {
    return this.write<RawCreatedAppointment>('POST', '/appointments', body);
  }
  cancelAppointment(id: number, q: { branch_id?: number; comment?: string }) {
    return this.write<RawCancelled>('DELETE', `/appointments/${id}`, undefined, q);
  }
  moveAppointment(id: number, body: MoveAppointmentBody) {
    return this.write<RawMovedAppointment>('PATCH', `/appointments/${id}`, body);
  }
  async journal(q: { id?: number; patient_id?: number; master_id?: number; branch_id?: number; day?: string; rec_status?: number }, fresh = false) {
    const past = q.day !== undefined && q.day < todayLocal(this.now());
    const rows = await this.list<RawJournal>('/journal', { ...q, limit: 100 }, fresh, past ? PAST_JOURNAL_TTL : TTL['/journal']);
    return rows.map((j) => withAbsoluteTimes(j, j.day, ['timefrom', 'timeto']));
  }
  async patientSeeing(q: { id?: number; patient_id?: number; user_id?: number; branch_id?: number }) {
    // MyDoc's answer in the hackathon chat (11.12.2026): use only records with status = 1. The live API spells the
    // path without a hyphen and lists its filters on a bad one: id, patient_id, user_id, branch_id, status, ...
    const rows = await this.list<RawSeeing>('/patientseeing', { ...q, status: 1, limit: 100 });
    return rows.filter((r) => r.status === 1);
  }
  users(q: { id?: number; branch_id?: number }, fresh = false) {
    // The live API calls this filter `branche_id` and rejects `branch_id` with HTTP 400.
    const { branch_id, ...rest } = q;
    return this.list<RawUser>('/users', { ...rest, ...(branch_id === undefined ? {} : { branche_id: branch_id }), limit: 200 }, fresh);
  }
  async worktime(q: { branch_id?: number; doc_id?: number; day?: number }) {
    const rows = await this.list<RawWorktime>('/worktime', { ...q, limit: 100 });
    return rows.map((w) => withAbsoluteTimes(w, w.day, ['time_from', 'time_to']));
  }
  countries() {
    return this.list<RawCountry>('/countries', { limit: 300 });
  }
  patientSources() {
    return this.list<RawSource>('/patientsources', { limit: 100 });
  }
  saveProtocol(_body: SaveProtocolBody): Promise<{ id: number }> {
    return Promise.reject(
      new MyDocError(
        'В MyDoc API v1.1 нет метода сохранения протоколов. Протокол не отправлен; функция заработает, когда MyDoc откроет метод.',
        501,
      ),
    );
  }
}
