/**
 * Self-registration. A person with no card in any clinic proves the phone with a WhatsApp code and tells who they
 * are: full name, date of birth, sex and, if they like, the IIN. MyDoc has no method to create a patient on its own,
 * so the gateway keeps this profile and the first booking opens the card in the chosen clinic from it (the booking
 * method takes the new patient's data). Once a clinic has a card with this phone, the card wins.
 *
 * Table: gateway/sql/schema.sql → public.patient_profiles. Personal data: only the gateway reaches it.
 */
import { Postgrest } from './supabase.ts';
import type { SupabaseCreds } from './supabase.ts';

export type ProfileRow = {
  phone: string;
  fio: string;
  /** YYYY-MM-DD. */
  birth_date: string;
  /** MyDoc's coding: 1 male, 0 female. */
  sex: 0 | 1;
  iin: string | null;
  /** When the person accepted the privacy policy, ISO time. */
  consent_at: string;
  created_at?: string;
};

export interface ProfileStore {
  get(phone: string): Promise<ProfileRow | null>;
  /** Creates or replaces the profile of this phone. */
  put(r: ProfileRow): Promise<void>;
}

export class MemoryProfiles implements ProfileStore {
  rows = new Map<string, ProfileRow>();
  async get(phone: string) {
    const r = this.rows.get(phone);
    return r ? { ...r } : null;
  }
  async put(r: ProfileRow) {
    this.rows.set(r.phone, { ...r });
  }
}

export class SupabaseProfiles implements ProfileStore {
  private db: Postgrest;
  constructor(creds: SupabaseCreds, fetchImpl?: typeof fetch) {
    this.db = new Postgrest(creds, fetchImpl);
  }
  async get(phone: string) {
    const rows = (await this.db.call('GET', `/patient_profiles?phone=eq.${encodeURIComponent(phone)}&select=*`)) as ProfileRow[];
    return rows[0] ?? null;
  }
  async put(r: ProfileRow) {
    await this.db.call('POST', '/patient_profiles?on_conflict=phone', r, 'resolution=merge-duplicates,return=minimal');
  }
}

/** Full name as people type it: 2–4 words of letters, hyphens and apostrophes; each word capitalised. */
export function cleanFio(raw: unknown): string | null {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (s.length < 3 || s.length > 100) return null;
  const words = s.split(' ');
  if (words.length < 2 || words.length > 4) return null;
  if (!words.every((w) => /^[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі'’-]{1,40}$/.test(w))) return null;
  return words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}

/**
 * Kazakhstan IIN: 12 digits, the first six are the birth date YYMMDD, the last is a check digit (weights 1..11 mod 11;
 * if that gives 10, weights 3..11,1,2; a second 10 means the number is invalid).
 */
export function validIin(iin: string, birthDate: string): boolean {
  if (!/^\d{12}$/.test(iin)) return false;
  const [y, m, d] = birthDate.split('-');
  if (iin.slice(0, 6) !== `${y.slice(2)}${m}${d}`) return false;
  const digits = iin.split('').map(Number);
  const sum = (w: number[]) => w.reduce((acc, wi, i) => acc + wi * digits[i], 0) % 11;
  let check = sum([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  if (check === 10) check = sum([3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2]);
  return check !== 10 && check === digits[11];
}
