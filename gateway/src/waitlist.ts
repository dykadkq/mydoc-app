/**
 * Waiting list: a patient asks to be told when time frees up with a doctor on a given day.
 * It keeps booking intent only (phone, clinic, doctor, service, day), never medical data.
 * Table: gateway/sql/schema.sql → public.waitlist.
 */

import { Postgrest } from './supabase.ts';
import type { SupabaseCreds } from './supabase.ts';

export type WaitEntry = {
  id: string;
  phone: string;
  clinic_id: string;
  branch_id: number;
  doctor_id: number;
  service_id: number;
  /** YYYY-MM-DD, local (Asia/Almaty) */
  date: string;
  created_at: string;
  notified_at: string | null;
};

export type NewWaitEntry = Omit<WaitEntry, 'id' | 'created_at' | 'notified_at'>;

export interface WaitlistStore {
  /** Idempotent: the same patient, clinic, doctor, service and day give back the existing entry. */
  add(e: NewWaitEntry): Promise<WaitEntry>;
  byPhone(phone: string): Promise<WaitEntry[]>;
  byClinic(clinicId: string, fromDate: string): Promise<WaitEntry[]>;
  remove(phone: string, id: string): Promise<boolean>;
  markNotified(ids: string[], at: string): Promise<void>;
  purgeBefore(date: string): Promise<void>;
}

const sameKey = (a: NewWaitEntry, b: NewWaitEntry) =>
  a.phone === b.phone && a.clinic_id === b.clinic_id && a.doctor_id === b.doctor_id && a.service_id === b.service_id && a.date === b.date;

export class MemoryWaitlist implements WaitlistStore {
  private rows: WaitEntry[] = [];

  async add(e: NewWaitEntry) {
    const found = this.rows.find((r) => sameKey(r, e));
    if (found) return { ...found };
    const row: WaitEntry = { ...e, id: crypto.randomUUID(), created_at: new Date().toISOString(), notified_at: null };
    this.rows.push(row);
    return { ...row };
  }
  async byPhone(phone: string) {
    return this.rows.filter((r) => r.phone === phone).map((r) => ({ ...r }));
  }
  async byClinic(clinicId: string, fromDate: string) {
    return this.rows.filter((r) => r.clinic_id === clinicId && r.date >= fromDate).map((r) => ({ ...r }));
  }
  async remove(phone: string, id: string) {
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => !(r.id === id && r.phone === phone));
    return this.rows.length < before;
  }
  async markNotified(ids: string[], at: string) {
    for (const r of this.rows) if (ids.includes(r.id)) r.notified_at = at;
  }
  async purgeBefore(date: string) {
    this.rows = this.rows.filter((r) => r.date >= date);
  }
}

export class SupabaseWaitlist implements WaitlistStore {
  private db: Postgrest;

  constructor(creds: SupabaseCreds, fetchImpl?: typeof fetch) {
    this.db = new Postgrest(creds, fetchImpl);
  }

  async add(e: NewWaitEntry) {
    const rows = (await this.db.call(
      'POST',
      '/waitlist?on_conflict=phone,clinic_id,doctor_id,service_id,date',
      e,
      'resolution=merge-duplicates,return=representation',
    )) as WaitEntry[];
    return rows[0];
  }
  async byPhone(phone: string) {
    return (await this.db.call('GET', `/waitlist?phone=eq.${encodeURIComponent(phone)}&order=date.asc&select=*`)) as WaitEntry[];
  }
  async byClinic(clinicId: string, fromDate: string) {
    return (await this.db.call('GET', `/waitlist?clinic_id=eq.${encodeURIComponent(clinicId)}&date=gte.${fromDate}&select=*`)) as WaitEntry[];
  }
  async remove(phone: string, id: string) {
    const rows = (await this.db.call(
      'DELETE',
      `/waitlist?id=eq.${encodeURIComponent(id)}&phone=eq.${encodeURIComponent(phone)}`,
      undefined,
      'return=representation',
    )) as unknown[];
    return Array.isArray(rows) && rows.length > 0;
  }
  async markNotified(ids: string[], at: string) {
    if (!ids.length) return;
    await this.db.call('PATCH', `/waitlist?id=in.(${ids.map(encodeURIComponent).join(',')})`, { notified_at: at }, 'return=minimal');
  }
  async purgeBefore(date: string) {
    await this.db.call('DELETE', `/waitlist?date=lt.${date}`, undefined, 'return=minimal');
  }
}
