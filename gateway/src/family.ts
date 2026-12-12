/**
 * Family mode. One account keeps the cards of the people a patient looks after: children, parents, a spouse.
 * Children whose card carries the patient's phone are found by phone (see Gateway.findFamily). Anyone else is added
 * by IIN, and nobody's records open without consent:
 *   - an adult with their own phone gets a WhatsApp code and passes it on: that is the consent;
 *   - a child, or an adult without a phone, is confirmed by the clinic, like a legal representative (guardians.ts);
 *   - an adult whose card already carries the patient's own phone is the patient's to manage.
 * Table: gateway/sql/schema.sql → public.family_members. The member's name and date of birth are copied from the
 * card so lists do not call MyDoc for every person (its API allows one request per two seconds).
 */
import { Postgrest } from './supabase.ts';
import type { SupabaseCreds } from './supabase.ts';

export type Relation = 'child' | 'parent' | 'spouse' | 'grandparent' | 'other';
export const RELATIONS: Relation[] = ['child', 'parent', 'spouse', 'grandparent', 'other'];

/** `code`: waiting for the member's WhatsApp code; `clinic`: the clinic confirms (per clinic, in guardians). */
export type FamilyStatus = 'code' | 'clinic' | 'confirmed';

export type FamilyCard = { clinic_id: string; patient_id: number };

export type FamilyRow = {
  id?: number;
  owner_phone: string;
  member_iin: string;
  member_name: string;
  birth_date: string | null;
  sex: number | null;
  relation: Relation;
  cards: FamilyCard[];
  /** The phone on the member's card, where the consent code goes; null when the card has none. */
  member_phone: string | null;
  status: FamilyStatus;
  code_hash: string | null;
  code_expires: number | null;
  attempts: number;
  created_at: string;
  confirmed_at: string | null;
};

export interface FamilyStore {
  byOwner(ownerPhone: string): Promise<FamilyRow[]>;
  add(r: FamilyRow): Promise<FamilyRow>;
  update(ownerPhone: string, id: number, patch: Partial<FamilyRow>): Promise<FamilyRow | null>;
  remove(ownerPhone: string, id: number): Promise<boolean>;
}

export class MemoryFamily implements FamilyStore {
  rows: FamilyRow[] = [];
  private id = 0;
  async byOwner(ownerPhone: string) {
    return this.rows.filter((r) => r.owner_phone === ownerPhone).map((r) => structuredClone(r));
  }
  async add(r: FamilyRow) {
    const row = { ...structuredClone(r), id: ++this.id };
    this.rows.push(row);
    return structuredClone(row);
  }
  async update(ownerPhone: string, id: number, patch: Partial<FamilyRow>) {
    const r = this.rows.find((x) => x.owner_phone === ownerPhone && x.id === id);
    if (!r) return null;
    Object.assign(r, structuredClone(patch));
    return structuredClone(r);
  }
  async remove(ownerPhone: string, id: number) {
    const before = this.rows.length;
    this.rows = this.rows.filter((x) => !(x.owner_phone === ownerPhone && x.id === id));
    return this.rows.length < before;
  }
}

export class SupabaseFamily implements FamilyStore {
  private db: Postgrest;
  constructor(creds: SupabaseCreds, fetchImpl?: typeof fetch) {
    this.db = new Postgrest(creds, fetchImpl);
  }
  async byOwner(ownerPhone: string) {
    return (await this.db.call('GET', `/family_members?owner_phone=eq.${encodeURIComponent(ownerPhone)}&order=id.asc&select=*`)) as FamilyRow[];
  }
  async add(r: FamilyRow) {
    const rows = (await this.db.call('POST', '/family_members', r, 'return=representation')) as FamilyRow[];
    return rows[0];
  }
  async update(ownerPhone: string, id: number, patch: Partial<FamilyRow>) {
    const rows = (await this.db.call('PATCH', `/family_members?owner_phone=eq.${encodeURIComponent(ownerPhone)}&id=eq.${Math.trunc(id)}`, patch, 'return=representation')) as FamilyRow[];
    return rows[0] ?? null;
  }
  async remove(ownerPhone: string, id: number) {
    const rows = (await this.db.call('DELETE', `/family_members?owner_phone=eq.${encodeURIComponent(ownerPhone)}&id=eq.${Math.trunc(id)}`, undefined, 'return=representation')) as FamilyRow[];
    return rows.length > 0;
  }
}
