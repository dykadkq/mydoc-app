/**
 * Parents and their children. A child's card in the clinic carries the parent's phone, so the parent can
 * book the child right away. The child's medical records open only after the clinic confirms the parent
 * is the legal representative (checked at the front desk with the birth certificate) and the owner
 * presses "confirm" in the app. Table: gateway/sql/schema.sql → public.guardians.
 */

import { Postgrest } from './supabase.ts';
import type { SupabaseCreds } from './supabase.ts';

export type GuardianStatus = 'pending' | 'confirmed' | 'rejected';

export type GuardianRow = {
  id?: number;
  clinic_id: string;
  child_id: number;
  child_name: string;
  child_age: number | null;
  parent_phone: string;
  parent_name: string;
  status: GuardianStatus;
  /** ISO times; the gateway passes its own clock. */
  requested_at: string;
  decided_at: string | null;
  decided_by: string | null;
};

export interface GuardianStore {
  get(clinicId: string, childId: number, parentPhone: string): Promise<GuardianRow | null>;
  /** A new request, or a rejected one sent again: back to pending. A confirmed one stays confirmed. */
  request(r: GuardianRow): Promise<GuardianRow>;
  byClinic(clinicId: string, limit?: number): Promise<GuardianRow[]>;
  decide(clinicId: string, id: number, status: 'confirmed' | 'rejected', by: string, at: string): Promise<GuardianRow | null>;
}

export class MemoryGuardians implements GuardianStore {
  rows: GuardianRow[] = [];
  private id = 0;

  async get(clinicId: string, childId: number, parentPhone: string) {
    const r = this.rows.find((x) => x.clinic_id === clinicId && x.child_id === childId && x.parent_phone === parentPhone);
    return r ? { ...r } : null;
  }
  async request(r: GuardianRow) {
    const old = this.rows.find((x) => x.clinic_id === r.clinic_id && x.child_id === r.child_id && x.parent_phone === r.parent_phone);
    if (old) {
      if (old.status === 'rejected') Object.assign(old, { status: 'pending', requested_at: r.requested_at, decided_at: null, decided_by: null });
      return { ...old };
    }
    const row = { ...r, id: ++this.id };
    this.rows.push(row);
    return { ...row };
  }
  async byClinic(clinicId: string, limit = 100) {
    return this.rows
      .filter((r) => r.clinic_id === clinicId)
      .sort((a, b) => b.requested_at.localeCompare(a.requested_at))
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }
  async decide(clinicId: string, id: number, status: 'confirmed' | 'rejected', by: string, at: string) {
    const r = this.rows.find((x) => x.clinic_id === clinicId && x.id === id);
    if (!r) return null;
    Object.assign(r, { status, decided_by: by, decided_at: at });
    return { ...r };
  }
}

export class SupabaseGuardians implements GuardianStore {
  private db: Postgrest;

  constructor(creds: SupabaseCreds, fetchImpl?: typeof fetch) {
    this.db = new Postgrest(creds, fetchImpl);
  }

  private key(clinicId: string, childId: number, parentPhone: string) {
    return `clinic_id=eq.${encodeURIComponent(clinicId)}&child_id=eq.${Math.trunc(childId)}&parent_phone=eq.${encodeURIComponent(parentPhone)}`;
  }

  async get(clinicId: string, childId: number, parentPhone: string) {
    const rows = (await this.db.call('GET', `/guardians?${this.key(clinicId, childId, parentPhone)}&select=*`)) as GuardianRow[];
    return rows[0] ?? null;
  }
  async request(r: GuardianRow) {
    const old = await this.get(r.clinic_id, r.child_id, r.parent_phone);
    if (old?.status === 'rejected') {
      const rows = (await this.db.call(
        'PATCH',
        `/guardians?${this.key(r.clinic_id, r.child_id, r.parent_phone)}`,
        { status: 'pending', requested_at: r.requested_at, decided_at: null, decided_by: null },
        'return=representation',
      )) as GuardianRow[];
      return rows[0];
    }
    if (old) return old;
    const rows = (await this.db.call('POST', '/guardians', r, 'return=representation')) as GuardianRow[];
    return rows[0];
  }
  async byClinic(clinicId: string, limit = 100) {
    return (await this.db.call('GET', `/guardians?clinic_id=eq.${encodeURIComponent(clinicId)}&order=requested_at.desc&limit=${limit}&select=*`)) as GuardianRow[];
  }
  async decide(clinicId: string, id: number, status: 'confirmed' | 'rejected', by: string, at: string) {
    const rows = (await this.db.call(
      'PATCH',
      `/guardians?clinic_id=eq.${encodeURIComponent(clinicId)}&id=eq.${Math.trunc(id)}`,
      { status, decided_by: by, decided_at: at },
      'return=representation',
    )) as GuardianRow[];
    return rows[0] ?? null;
  }
}
