/**
 * Gateway-only data: login credentials and one-time codes. No medical data is stored here:
 * patient cards, appointments and protocols always live in MyDoc.
 */

import { Postgrest } from './supabase.ts';
import type { SupabaseCreds } from './supabase.ts';

export type Role = 'patient' | 'doctor' | 'manager';

export type Account = {
  phone: string;
  role: Role;
  password_hash: string | null;
  /** clinicId → MyDoc user id (doctors). Patients are matched by phone at every login. */
  links: Record<string, number>;
  display_name: string | null;
  /** Doctors and clinic owners may also sign in with e-mail (stored lower-case). */
  email?: string | null;
};

export type OtpRow = { phone: string; code_hash: string; expires_at: number; attempts: number };

export interface AccountStore {
  readonly kind: string;
  get(phone: string, role: Role): Promise<Account | null>;
  /** Accounts with this e-mail (lower-case), any role. */
  byEmail(email: string): Promise<Account[]>;
  put(a: Account): Promise<void>;
  putOtp(o: OtpRow): Promise<void>;
  getOtp(phone: string): Promise<OtpRow | null>;
  /** Only mutate the exact code version that was verified, even across gateway instances. */
  updateOtp(expected: OtpRow, action: 'consume' | 'increment'): Promise<boolean>;
}

export class MemoryStore implements AccountStore {
  readonly kind = 'memory';
  private accounts = new Map<string, Account>();
  private otps = new Map<string, OtpRow>();

  async get(phone: string, role: Role) {
    const a = this.accounts.get(`${role}:${phone}`);
    return a ? { ...a, links: { ...a.links } } : null;
  }
  async byEmail(email: string) {
    return [...this.accounts.values()].filter((a) => a.email === email).map((a) => ({ ...a, links: { ...a.links } }));
  }
  async put(a: Account) {
    this.accounts.set(`${a.role}:${a.phone}`, { ...a, links: { ...a.links } });
  }
  async putOtp(o: OtpRow) {
    this.otps.set(o.phone, { ...o });
  }
  async getOtp(phone: string) {
    const o = this.otps.get(phone);
    return o ? { ...o } : null;
  }
  async updateOtp(expected: OtpRow, action: 'consume' | 'increment') {
    const row = this.otps.get(expected.phone);
    if (!row || row.attempts !== expected.attempts || row.expires_at !== expected.expires_at || row.code_hash !== expected.code_hash) return false;
    if (action === 'consume') this.otps.delete(expected.phone);
    else row.attempts++;
    return true;
  }
}

/** Supabase Postgres through the Data API with the project's secret key (server side only). Tables: gateway/sql/schema.sql. */
export class SupabaseStore implements AccountStore {
  readonly kind = 'supabase';
  private db: Postgrest;

  constructor(creds: SupabaseCreds, fetchImpl?: typeof fetch) {
    this.db = new Postgrest(creds, fetchImpl);
  }

  async get(phone: string, role: Role) {
    const rows = (await this.db.call(
      'GET',
      `/app_accounts?phone=eq.${encodeURIComponent(phone)}&role=eq.${role}&select=phone,role,password_hash,links,display_name,email`,
    )) as Account[];
    return rows[0] ? { ...rows[0], links: rows[0].links ?? {} } : null;
  }
  async byEmail(email: string) {
    const rows = (await this.db.call(
      'GET',
      `/app_accounts?email=eq.${encodeURIComponent(email)}&select=phone,role,password_hash,links,display_name,email`,
    )) as Account[];
    return rows.map((r) => ({ ...r, links: r.links ?? {} }));
  }
  async put(a: Account) {
    await this.db.call('POST', '/app_accounts?on_conflict=phone,role', { ...a, updated_at: new Date().toISOString() }, 'resolution=merge-duplicates,return=minimal');
  }
  async putOtp(o: OtpRow) {
    await this.db.call(
      'POST',
      '/app_otp?on_conflict=phone',
      { phone: o.phone, code_hash: o.code_hash, expires_at: new Date(o.expires_at).toISOString(), attempts: o.attempts },
      'resolution=merge-duplicates,return=minimal',
    );
  }
  async getOtp(phone: string) {
    const rows = (await this.db.call('GET', `/app_otp?phone=eq.${encodeURIComponent(phone)}&select=phone,code_hash,expires_at,attempts`)) as {
      phone: string;
      code_hash: string;
      expires_at: string;
      attempts: number;
    }[];
    const r = rows[0];
    return r ? { phone: r.phone, code_hash: r.code_hash, expires_at: Date.parse(r.expires_at), attempts: r.attempts } : null;
  }
  async updateOtp(expected: OtpRow, action: 'consume' | 'increment') {
    const filter = new URLSearchParams({
      phone: 'eq.' + expected.phone,
      attempts: 'eq.' + expected.attempts,
      expires_at: 'eq.' + new Date(expected.expires_at).toISOString(),
      code_hash: 'eq.' + expected.code_hash,
      select: 'attempts',
    });
    const consume = action === 'consume';
    const rows = (await this.db.call(
      consume ? 'DELETE' : 'PATCH',
      '/app_otp?' + filter,
      consume ? undefined : { attempts: expected.attempts + 1 },
      'return=representation',
    )) as unknown[];
    return rows.length === 1;
  }
}
