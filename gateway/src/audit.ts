/**
 * Who did what with patient data: signed in, opened a patient card, saved a protocol, booked, moved or
 * cancelled a visit. Rows are only added. Clinic owners read their clinics' events, with patient numbers
 * instead of names. Table: gateway/sql/schema.sql → public.audit_log.
 */

import { Postgrest } from './supabase.ts';
import type { SupabaseCreds } from './supabase.ts';

export type AuditAction =
  | 'login'
  | 'registered'
  | 'login_locked'
  | 'card_opened'
  | 'protocol_saved'
  | 'protocol_drafted'
  | 'outage_announced'
  | 'outage_resolved'
  | 'appointment_booked'
  | 'appointment_cancelled'
  | 'appointment_moved'
  | 'guardian_confirmed'
  | 'family_added'
  | 'family_confirmed'
  | 'family_removed'
  | 'screening_shared'
  | 'patients_searched'
  | 'guardian_rejected';

export type AuditEvent = {
  /** ISO time; the gateway passes its own clock. */
  at: string;
  action: AuditAction;
  actor_role: string;
  actor_phone: string;
  actor_name: string;
  clinic_id: string | null;
  patient_id: number | null;
  details: Record<string, unknown>;
};

export type AuditRow = AuditEvent & { id: number };

export type Movement = Pick<AuditRow, 'id' | 'action' | 'details'>;
const impactActions: AuditAction[] = ['outage_announced', 'appointment_moved', 'appointment_cancelled'];

export interface AuditLog {
  movements(clinicId: string, fromIso: string): Promise<Movement[]>;
  add(e: AuditEvent): Promise<void>;
  /** Events of a clinic between two ISO times, newest first. */
  byClinic(clinicId: string, fromIso: string, toIso: string, limit?: number): Promise<AuditRow[]>;
}

export class MemoryAudit implements AuditLog {
  rows: AuditRow[] = [];
  private id = 0;

  async movements(clinicId: string, fromIso: string) {
    return this.rows.filter((r) => r.clinic_id === clinicId && r.at >= fromIso && impactActions.includes(r.action))
      .map(({ id, action, details }) => ({ id, action, details }));
  }

  async add(e: AuditEvent) {
    this.rows.push({ ...e, details: { ...e.details }, id: ++this.id });
  }
  async byClinic(clinicId: string, fromIso: string, toIso: string, limit = 200) {
    return this.rows
      .filter((r) => r.clinic_id === clinicId && r.at >= fromIso && r.at < toIso)
      .sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id)
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }
}

export class SupabaseAudit implements AuditLog {
  private db: Postgrest;

  async movements(clinicId: string, fromIso: string) {
    const rows: Movement[] = [];
    let cursor = 0;
    for (;;) {
      const page = await this.db.call('GET', '/audit_log?clinic_id=eq.' + encodeURIComponent(clinicId)
        + '&at=gte.' + encodeURIComponent(fromIso) + '&action=in.(' + impactActions.join(',')
        + ')&id=gt.' + cursor + '&order=id.asc&limit=500&select=id,action,details') as Movement[];
      rows.push(...page);
      if (page.length < 500) return rows;
      cursor = page[page.length - 1].id;
    }
  }

  constructor(creds: SupabaseCreds, fetchImpl?: typeof fetch) {
    this.db = new Postgrest(creds, fetchImpl);
  }

  async add(e: AuditEvent) {
    await this.db.call('POST', '/audit_log', e, 'return=minimal');
  }
  async byClinic(clinicId: string, fromIso: string, toIso: string, limit = 200) {
    return (await this.db.call(
      'GET',
      `/audit_log?clinic_id=eq.${encodeURIComponent(clinicId)}&at=gte.${encodeURIComponent(fromIso)}&at=lt.${encodeURIComponent(toIso)}` +
        `&order=at.desc,id.desc&limit=${limit}&select=*`,
    )) as AuditRow[];
  }
}
