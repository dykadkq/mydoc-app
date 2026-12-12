/**
 * Protocols MyDoc cannot store yet. Its API answers 501 Not Implemented to POST and PUT /patientseeing (checked on
 * 12.12.2026) and has no template methods, and the organizers allowed implementing missing methods on the team's
 * side. So a protocol a doctor fills in for a live clinic is kept here and shown to the patient and the doctor next
 * to MyDoc's own records, marked as kept in the app, until MyDoc can take it.
 *
 * Like the chats, this is medical data outside MyDoc: rows are only added and read, never edited or deleted, and
 * only the gateway reaches the table (gateway/sql/schema.sql → public.protocols).
 */
import { Postgrest } from './supabase.ts';
import type { SupabaseCreds } from './supabase.ts';

export type ProtocolDetail = { group_num: number; group_name: string; data: string };

export type ProtocolRow = {
  id?: number;
  clinic_id: string;
  branch_id: number;
  patient_id: number;
  doctor_id: number;
  /** The appointment the protocol belongs to, and its MyDoc token, which ties it to the visit in the journal. */
  journal_id: number;
  journal_token: string | null;
  template_id: string;
  details: ProtocolDetail[];
  created_at?: string;
};

export interface ProtocolStore {
  add(r: ProtocolRow): Promise<ProtocolRow>;
  /** One patient's protocols in one clinic, newest first. */
  byPatient(clinicId: string, patientId: number): Promise<ProtocolRow[]>;
}

export class MemoryProtocols implements ProtocolStore {
  rows: ProtocolRow[] = [];
  private id = 0;
  private now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }
  async add(r: ProtocolRow) {
    const row = { ...r, id: ++this.id, created_at: new Date(this.now()).toISOString() };
    this.rows.push(row);
    return structuredClone(row);
  }
  async byPatient(clinicId: string, patientId: number) {
    return this.rows
      .filter((r) => r.clinic_id === clinicId && r.patient_id === patientId)
      .sort((a, b) => (b.id ?? 0) - (a.id ?? 0))
      .map((r) => structuredClone(r));
  }
}

export class SupabaseProtocols implements ProtocolStore {
  private db: Postgrest;

  constructor(creds: SupabaseCreds, fetchImpl?: typeof fetch) {
    this.db = new Postgrest(creds, fetchImpl);
  }
  async add(r: ProtocolRow) {
    const rows = (await this.db.call('POST', '/protocols', r, 'return=representation')) as ProtocolRow[];
    return rows[0];
  }
  async byPatient(clinicId: string, patientId: number) {
    return (await this.db.call(
      'GET',
      `/protocols?clinic_id=eq.${encodeURIComponent(clinicId)}&patient_id=eq.${Math.trunc(patientId)}&order=id.desc&limit=200&select=*`,
    )) as ProtocolRow[];
  }
}
