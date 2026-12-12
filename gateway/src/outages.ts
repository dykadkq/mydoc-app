/**
 * Equipment outages. The ultrasound machine breaks: the manager marks it broken in a branch for some days, every
 * patient booked on its services in that window gets a WhatsApp message and a banner on the visit with buttons to
 * move or cancel it, and new bookings on those services and days are refused until the machine is back.
 *
 * MyDoc has no equipment in its API, so a machine is a set of services of the branch («Аппарат УЗИ» is every service
 * whose name speaks of ultrasound). Table: gateway/sql/schema.sql → public.outages. No patient data is kept here.
 */
import { Postgrest } from './supabase.ts';
import type { SupabaseCreds } from './supabase.ts';

export type OutageRow = {
  id?: number;
  clinic_id: string;
  branch_id: number;
  /** What broke, as the manager named it: «Аппарат УЗИ». */
  equipment: string;
  service_ids: number[];
  /** Inclusive local dates, YYYY-MM-DD. */
  date_from: string;
  date_to: string;
  reason: string;
  author_name: string;
  /** Visits found and patients written to when the outage was announced. */
  affected: number;
  notified: number;
  created_at: string;
  resolved_at: string | null;
};

export interface OutageStore {
  add(r: OutageRow): Promise<OutageRow>;
  /** Not resolved and not over by `today`, newest first. */
  active(clinicIds: string[], today: string): Promise<OutageRow[]>;
  /** The clinic's outages, newest first, resolved ones too. */
  byClinic(clinicId: string, limit?: number): Promise<OutageRow[]>;
  /** False when there was no open outage with this id in the clinic. */
  resolve(clinicId: string, id: number, at: string): Promise<boolean>;
}

/** Machines a manager picks most often, and how to recognise their services by name. */
export const EQUIPMENT: { id: string; name: string; re: RegExp }[] = [
  { id: 'us', name: 'Аппарат УЗИ', re: /узи|ультразвук|эхокардио|допплер|доплер|дуплекс/i },
  { id: 'xray', name: 'Рентген', re: /рентген|флюорограф|маммограф|снимок/i },
  { id: 'ecg', name: 'Аппарат ЭКГ', re: /экг|электрокардио|холтер|смад/i },
  { id: 'lab', name: 'Лаборатория', re: /анализ|оак|оам|кров[иь]|моч[иа]|биохими|гормон|лаборатор|пцр/i },
];

export class MemoryOutages implements OutageStore {
  rows: OutageRow[] = [];
  private id = 0;

  async add(r: OutageRow) {
    const row = { ...r, id: ++this.id };
    this.rows.push(row);
    return structuredClone(row);
  }
  async active(clinicIds: string[], today: string) {
    return this.rows
      .filter((r) => clinicIds.includes(r.clinic_id) && !r.resolved_at && r.date_to >= today)
      .sort((a, b) => (b.id ?? 0) - (a.id ?? 0))
      .map((r) => structuredClone(r));
  }
  async byClinic(clinicId: string, limit = 30) {
    return this.rows
      .filter((r) => r.clinic_id === clinicId)
      .sort((a, b) => (b.id ?? 0) - (a.id ?? 0))
      .slice(0, limit)
      .map((r) => structuredClone(r));
  }
  async resolve(clinicId: string, id: number, at: string) {
    const r = this.rows.find((x) => x.clinic_id === clinicId && x.id === id && !x.resolved_at);
    if (!r) return false;
    r.resolved_at = at;
    return true;
  }
}

export class SupabaseOutages implements OutageStore {
  private db: Postgrest;

  constructor(creds: SupabaseCreds, fetchImpl?: typeof fetch) {
    this.db = new Postgrest(creds, fetchImpl);
  }
  async add(r: OutageRow) {
    const rows = (await this.db.call('POST', '/outages', r, 'return=representation')) as OutageRow[];
    return rows[0];
  }
  async active(clinicIds: string[], today: string) {
    if (!clinicIds.length) return [];
    const ids = clinicIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
    return (await this.db.call(
      'GET',
      `/outages?clinic_id=in.(${encodeURIComponent(ids)})&resolved_at=is.null&date_to=gte.${today}&order=id.desc&limit=50&select=*`,
    )) as OutageRow[];
  }
  async byClinic(clinicId: string, limit = 30) {
    return (await this.db.call('GET', `/outages?clinic_id=eq.${encodeURIComponent(clinicId)}&order=id.desc&limit=${limit}&select=*`)) as OutageRow[];
  }
  async resolve(clinicId: string, id: number, at: string) {
    const rows = (await this.db.call(
      'PATCH',
      `/outages?clinic_id=eq.${encodeURIComponent(clinicId)}&id=eq.${Math.trunc(id)}&resolved_at=is.null`,
      { resolved_at: at },
      'return=representation',
    )) as OutageRow[];
    return rows.length > 0;
  }
}
