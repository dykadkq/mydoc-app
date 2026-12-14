/**
 * Demo clinics that survive across Edge Function isolates.
 *
 * Every isolate of a Supabase Edge Function has its own memory, so an in-memory demo clinic
 * would lose a booking as soon as the next request lands in another isolate. Here the whole
 * state of a demo clinic is one JSON snapshot in Postgres (table demo_state):
 * - reads use a short per-isolate cache;
 * - writes load the latest state, apply the change and save it only if nobody saved in between
 *   (optimistic version check), retrying a few times;
 * - a snapshot seeded on an earlier day is replaced by a fresh seed, so "today", "tomorrow"
 *   and "last week" in the demo always stay relative to the current date.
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
import type { ClinicSeed } from './fixtures.ts';
import { MockMyDoc, SNAPSHOT_VERSION } from './mock.ts';
import type { DemoSnapshot } from './mock.ts';
import { todayLocal } from '../time.ts';
import { Postgrest } from '../supabase.ts';
import type { SupabaseCreds } from '../supabase.ts';

export type StoredDemo = { snapshot: DemoSnapshot; version: number };

export interface DemoStateStore {
  load(clinicId: string): Promise<StoredDemo | null>;
  /** Saves only if the stored version still equals `expected` (null: the row must not exist yet). Returns false on a conflict. */
  save(clinicId: string, snapshot: DemoSnapshot, expected: number | null): Promise<boolean>;
}

export class MemoryDemoStateStore implements DemoStateStore {
  private rows = new Map<string, { state: string; version: number }>();

  async load(clinicId: string): Promise<StoredDemo | null> {
    const r = this.rows.get(clinicId);
    return r ? { snapshot: JSON.parse(r.state) as DemoSnapshot, version: r.version } : null;
  }

  async save(clinicId: string, snapshot: DemoSnapshot, expected: number | null): Promise<boolean> {
    const r = this.rows.get(clinicId);
    if (expected === null ? r !== undefined : r?.version !== expected) return false;
    this.rows.set(clinicId, { state: JSON.stringify(snapshot), version: (expected ?? 0) + 1 });
    return true;
  }
}

/** Table demo_state(clinic_id, state, version, updated_at), see gateway/sql/schema.sql. */
export class SupabaseDemoStateStore implements DemoStateStore {
  private db: Postgrest;

  constructor(creds: SupabaseCreds, fetchImpl?: typeof fetch) {
    this.db = new Postgrest(creds, fetchImpl);
  }

  async load(clinicId: string): Promise<StoredDemo | null> {
    const rows = (await this.db.call('GET', `/demo_state?clinic_id=eq.${encodeURIComponent(clinicId)}&select=state,version`)) as {
      state: DemoSnapshot;
      version: number;
    }[];
    return rows[0] ? { snapshot: rows[0].state, version: rows[0].version } : null;
  }

  async save(clinicId: string, snapshot: DemoSnapshot, expected: number | null): Promise<boolean> {
    const updated_at = new Date().toISOString();
    if (expected === null) {
      const r = await this.db.request('POST', '/demo_state', { clinic_id: clinicId, state: snapshot, version: 1, updated_at }, 'return=minimal');
      if (r.status === 409) return false; // another isolate inserted first
      if (r.status >= 300) throw new Error(`Supabase POST /demo_state: HTTP ${r.status}`);
      return true;
    }
    const r = await this.db.request(
      'PATCH',
      `/demo_state?clinic_id=eq.${encodeURIComponent(clinicId)}&version=eq.${expected}&select=version`,
      { state: snapshot, version: expected + 1, updated_at },
      'return=representation',
    );
    if (r.status >= 300) throw new Error(`Supabase PATCH /demo_state: HTTP ${r.status}`);
    return Array.isArray(r.data) && r.data.length === 1;
  }
}

type Loaded = { mock: MockMyDoc; version: number };

export class PersistentDemoMyDoc implements MyDocApi {
  readonly mode = 'demo' as const;
  private clinicId: string;
  private seed: ClinicSeed;
  private store: DemoStateStore;
  private now: () => number;
  private cacheMs: number;
  private cached: (Loaded & { at: number }) | null = null;
  private traffic: boolean;

  /** `traffic`: seed each day with the background patients of the clinic (see TrafficSeed). */
  constructor(clinicId: string, seed: ClinicSeed, store: DemoStateStore, now: () => number = Date.now, cacheMs = 2000, traffic = false) {
    this.clinicId = clinicId;
    this.seed = seed;
    this.store = store;
    this.now = now;
    this.cacheMs = cacheMs;
    this.traffic = traffic;
  }

  /** The stored state of today; a missing or outdated one is replaced by a fresh seed, saved at once so isolates agree. */
  private async current(): Promise<Loaded> {
    const today = todayLocal(this.now());
    for (let attempt = 0; attempt < 3; attempt++) {
      const row = await this.store.load(this.clinicId);
      if (row && row.snapshot.v === SNAPSHOT_VERSION && row.snapshot.seedDate === today) {
        return { mock: new MockMyDoc(this.seed, this.now, row.snapshot), version: row.version };
      }
      const fresh = new MockMyDoc(this.seed, this.now, undefined, this.traffic);
      const expected = row ? row.version : null;
      if (await this.store.save(this.clinicId, fresh.snapshot(), expected)) return { mock: fresh, version: (expected ?? 0) + 1 };
      // Another isolate saved first: read what it saved.
    }
    throw new MyDocError('Клиника временно недоступна. Повторите через секунду.', 503);
  }

  private async read<T>(fn: (m: MockMyDoc) => Promise<T>): Promise<T> {
    if (!this.cached || this.now() - this.cached.at > this.cacheMs) {
      this.cached = { ...(await this.current()), at: this.now() };
    }
    return fn(this.cached.mock);
  }

  private async write<T>(fn: (m: MockMyDoc) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 4; attempt++) {
      const s = await this.current();
      const result = await fn(s.mock); // a rejected booking throws here and nothing is saved
      if (await this.store.save(this.clinicId, s.mock.snapshot(), s.version)) {
        this.cached = { mock: s.mock, version: s.version + 1, at: this.now() };
        return result;
      }
    }
    this.cached = null;
    throw new MyDocError('Клиника сейчас занята другим запросом. Повторите через секунду.', 503);
  }

  branches(): Promise<RawBranch[]> {
    return this.read((m) => m.branches());
  }
  async patients(q: { id?: number; phone?: string; iin?: string; fio?: string; branch_id?: number }, fresh = false): Promise<RawPatient[]> {
    if (fresh) return (await this.current()).mock.patients(q);
    return this.read((m) => m.patients(q));
  }
  services(q: { branch_id?: number; id?: number }): Promise<RawService[]> {
    return this.read((m) => m.services(q));
  }
  bookingServices(q: { branch_id: number; staff_id?: number }): Promise<RawBookingServices> {
    return this.read((m) => m.bookingServices(q));
  }
  bookingStaff(q: { branch_id: number; service_ids?: string }): Promise<RawStaff[]> {
    return this.read((m) => m.bookingStaff(q));
  }
  async availability(q: { branch_id: number; service_ids: string; staff_id: number; datetime?: string }, fresh = false): Promise<RawAvailability> {
    if (fresh) return (await this.current()).mock.availability(q);
    return this.read((m) => m.availability(q));
  }
  async journal(q: { id?: number; patient_id?: number; master_id?: number; branch_id?: number; day?: string; rec_status?: number }, fresh = false): Promise<RawJournal[]> {
    if (fresh) return (await this.current()).mock.journal(q);
    return this.read((m) => m.journal(q));
  }
  patientSeeing(q: { id?: number; patient_id?: number; user_id?: number; branch_id?: number }): Promise<RawSeeing[]> {
    return this.read((m) => m.patientSeeing(q));
  }
  async users(q: { id?: number; branch_id?: number }, fresh = false): Promise<RawUser[]> {
    if (fresh) return (await this.current()).mock.users(q);
    return this.read((m) => m.users(q));
  }
  worktime(q: { branch_id?: number; doc_id?: number; day?: number }): Promise<RawWorktime[]> {
    return this.read((m) => m.worktime(q));
  }
  countries(): Promise<RawCountry[]> {
    return this.read((m) => m.countries());
  }
  patientSources(): Promise<RawSource[]> {
    return this.read((m) => m.patientSources());
  }
  createAppointment(body: CreateAppointmentBody): Promise<RawCreatedAppointment> {
    return this.write((m) => m.createAppointment(body));
  }
  cancelAppointment(id: number, q: { branch_id?: number; comment?: string }): Promise<RawCancelled> {
    return this.write((m) => m.cancelAppointment(id, q));
  }
  moveAppointment(id: number, body: MoveAppointmentBody): Promise<RawMovedAppointment> {
    return this.write((m) => m.moveAppointment(id, body));
  }
  saveProtocol(body: SaveProtocolBody): Promise<{ id: number }> {
    return this.write((m) => m.saveProtocol(body));
  }
}
