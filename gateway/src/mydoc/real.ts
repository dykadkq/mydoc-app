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
  '/bookingstaff': 120,
  '/patients': 120,
  '/worktime': 300,
  '/bookingavailability': 15,
  '/journal': 10,
  '/patient-seeing': 30,
};

const MAX_PAGES = 4;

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

  constructor(opts: RealOptions) {
    this.baseUrl = (opts.baseUrl ?? 'https://api.my-doc.kz/api').replace(/\/+$/, '');
    this.token = opts.token;
    this.fetchImpl = opts.fetchImpl ?? ((input, init) => fetch(input, init));
    this.now = opts.now ?? Date.now;
    const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    this.limiter = new Limiter(opts.minIntervalMs ?? 2100, this.now, sleep);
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
      env = (await res.json()) as Envelope;
    } catch {
      env = { IsSuccess: false, Error: `MyDoc вернул не JSON (HTTP ${res.status}).` };
    }
    return { status: res.status, env };
  }

  private fail(status: number, env: Envelope): never {
    const msg = env.Error || `Ошибка MyDoc API (HTTP ${status}).`;
    if (status === 401) throw new MyDocError('Шлюз не авторизован в MyDoc: проверьте токен клиники.', 502);
    throw new MyDocError(msg, status >= 400 ? status : 409);
  }

  /** GET with cache, one retry on network/5xx/429, pagination; 404 on a list means "nothing found". */
  private async list<T>(path: string, q: Query = {}): Promise<T[]> {
    const first = this.url(path, q);
    const hit = this.cache.get(first);
    if (hit && hit.exp > this.now()) return hit.value as T[];

    const out: T[] = [];
    let query: Query = { ...q };
    for (let page = 0; page < MAX_PAGES; page++) {
      const { status, env } = await this.getWithRetry(this.url(path, query));
      if (status === 404 || (env.IsSuccess === false && status === 200 && /не найден/i.test(env.Error ?? ''))) break;
      if (status >= 400 || env.IsSuccess === false) this.fail(status, env);
      const data = env.Data;
      if (Array.isArray(data)) out.push(...(data as T[]));
      else if (data) out.push(data as T);
      const p = env.Pagination;
      if (p?.HasMore && p.NextCursor) query = { ...q, cursor: p.NextCursor };
      else if (p?.Page && p?.TotalPages && p.Page < p.TotalPages) query = { ...q, page: p.Page + 1 };
      else break;
    }
    this.cache.set(first, { exp: this.now() + (TTL[path] ?? 30) * 1000, value: out });
    return out;
  }

  private async one<T>(path: string, q: Query): Promise<T> {
    const url = this.url(path, q);
    const hit = this.cache.get(url);
    if (hit && hit.exp > this.now()) return hit.value as T;
    const { status, env } = await this.getWithRetry(url);
    if (status >= 400 || env.IsSuccess === false) this.fail(status, env);
    this.cache.set(url, { exp: this.now() + (TTL[path] ?? 30) * 1000, value: env.Data });
    return env.Data as T;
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
    this.invalidate(['/journal', '/bookingavailability', '/bookingservices', '/bookingstaff', '/patients']);
    return r.env.Data as T;
  }

  private invalidate(prefixes: string[]) {
    for (const key of this.cache.keys()) {
      const path = new URL(key).pathname.replace(new URL(this.baseUrl).pathname, '');
      if (prefixes.some((p) => path.startsWith(p))) this.cache.delete(key);
    }
  }

  branches() {
    return this.list<RawBranch>('/branches', { limit: 100 });
  }
  patients(q: { id?: number; phone?: string; iin?: string; fio?: string; branch_id?: number }) {
    return this.list<RawPatient>('/patients', { ...q, limit: 50 });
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
  availability(q: { branch_id: number; service_ids: string; staff_id: number; datetime?: string }) {
    return this.one<RawAvailability>('/bookingavailability', q);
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
  async journal(q: { id?: number; patient_id?: number; master_id?: number; branch_id?: number; day?: string; rec_status?: number }) {
    const rows = await this.list<RawJournal>('/journal', { ...q, limit: 100 });
    return rows.map((j) => withAbsoluteTimes(j, j.day, ['timefrom', 'timeto']));
  }
  patientSeeing(q: { id?: number; patient_id?: number; user_id?: number; branch_id?: number }) {
    return this.list<RawSeeing>('/patient-seeing', { ...q, limit: 100 });
  }
  users(q: { id?: number; branch_id?: number }) {
    // The live API calls this filter `branche_id` and rejects `branch_id` with HTTP 400.
    const { branch_id, ...rest } = q;
    return this.list<RawUser>('/users', { ...rest, ...(branch_id === undefined ? {} : { branche_id: branch_id }), limit: 200 });
  }
  async worktime(q: { branch_id?: number; user_id?: number; day?: number }) {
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
