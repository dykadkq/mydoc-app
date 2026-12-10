/**
 * Patients rate a visit that took place: 1–5 stars, a few ready-made tags and an optional comment.
 * Clinic owners see the average per doctor and the latest comments. No names or phones are stored:
 * the author is a salted hash, only used to show the patient their own rating.
 * Table: gateway/sql/schema.sql → public.reviews.
 */

import { Postgrest } from './supabase.ts';
import type { SupabaseCreds } from './supabase.ts';

/** Tag codes; the app shows them in the patient's language. */
export const GOOD_TAGS = ['attentive', 'explained', 'on_time', 'clean', 'polite_staff'] as const;
export const BAD_TAGS = ['long_wait', 'rushed', 'unclear', 'rude'] as const;
export const REVIEW_TAGS: readonly string[] = [...GOOD_TAGS, ...BAD_TAGS];

/** A visit can be rated for this many days after it took place. */
export const REVIEW_WINDOW_DAYS = 30;

export type ReviewRow = {
  clinic_id: string;
  appointment_id: number;
  doctor_id: number;
  doctor_name: string;
  rating: number;
  tags: string[];
  comment: string;
  author_hash: string;
  /** ISO time; the gateway passes its own clock. */
  created_at: string;
};

export interface ReviewStore {
  /** One review per visit: rating it again replaces the old one. */
  put(r: ReviewRow): Promise<void>;
  byAppointments(clinicId: string, ids: number[]): Promise<ReviewRow[]>;
  /** Reviews of a clinic between two ISO times, newest first. */
  byClinic(clinicId: string, fromIso: string, toIso: string, limit?: number): Promise<ReviewRow[]>;
}

export class MemoryReviews implements ReviewStore {
  rows: ReviewRow[] = [];

  async put(r: ReviewRow) {
    this.rows = this.rows.filter((x) => !(x.clinic_id === r.clinic_id && x.appointment_id === r.appointment_id));
    this.rows.push({ ...r, tags: [...r.tags] });
  }
  async byAppointments(clinicId: string, ids: number[]) {
    return this.rows.filter((r) => r.clinic_id === clinicId && ids.includes(r.appointment_id)).map((r) => ({ ...r }));
  }
  async byClinic(clinicId: string, fromIso: string, toIso: string, limit = 500) {
    return this.rows
      .filter((r) => r.clinic_id === clinicId && r.created_at >= fromIso && r.created_at < toIso)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }
}

export class SupabaseReviews implements ReviewStore {
  private db: Postgrest;

  constructor(creds: SupabaseCreds, fetchImpl?: typeof fetch) {
    this.db = new Postgrest(creds, fetchImpl);
  }

  async put(r: ReviewRow) {
    await this.db.call('POST', '/reviews?on_conflict=clinic_id,appointment_id', r, 'resolution=merge-duplicates,return=minimal');
  }
  async byAppointments(clinicId: string, ids: number[]) {
    if (!ids.length) return [];
    return (await this.db.call(
      'GET',
      `/reviews?clinic_id=eq.${encodeURIComponent(clinicId)}&appointment_id=in.(${ids.map((x) => Math.trunc(x)).join(',')})&select=*`,
    )) as ReviewRow[];
  }
  async byClinic(clinicId: string, fromIso: string, toIso: string, limit = 500) {
    return (await this.db.call(
      'GET',
      `/reviews?clinic_id=eq.${encodeURIComponent(clinicId)}&created_at=gte.${encodeURIComponent(fromIso)}` +
        `&created_at=lt.${encodeURIComponent(toIso)}&order=created_at.desc&limit=${limit}&select=*`,
    )) as ReviewRow[];
  }
}

export type ReviewSummary = {
  days: number;
  count: number;
  /** Rounded to one decimal; null with no reviews. */
  average: number | null;
  /** How many reviews gave 1, 2, 3, 4 and 5 stars. */
  stars: [number, number, number, number, number];
  tags: { tag: string; count: number }[];
  doctors: { doctorId: number; name: string; average: number; count: number }[];
  latest: { rating: number; tags: string[]; comment: string; doctorName: string; date: string }[];
};

const avg = (xs: number[]) => Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10;

/** What a clinic owner sees: no authors, only stars, tags, comments and doctors. */
export function summarize(rows: ReviewRow[], days: number): ReviewSummary {
  const stars: ReviewSummary['stars'] = [0, 0, 0, 0, 0];
  const tagCount = new Map<string, number>();
  const byDoctor = new Map<number, { name: string; ratings: number[] }>();
  for (const r of rows) {
    stars[r.rating - 1]++;
    for (const t of r.tags) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
    const d = byDoctor.get(r.doctor_id) ?? { name: r.doctor_name, ratings: [] };
    d.ratings.push(r.rating);
    byDoctor.set(r.doctor_id, d);
  }
  const sorted = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return {
    days,
    count: rows.length,
    average: rows.length ? avg(rows.map((r) => r.rating)) : null,
    stars,
    tags: [...tagCount].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)),
    doctors: [...byDoctor]
      .map(([doctorId, d]) => ({ doctorId, name: d.name, average: avg(d.ratings), count: d.ratings.length }))
      .sort((a, b) => b.count - a.count || b.average - a.average),
    latest: sorted
      .filter((r) => r.comment)
      .slice(0, 8)
      .map((r) => ({ rating: r.rating, tags: r.tags, comment: r.comment, doctorName: r.doctor_name, date: r.created_at.slice(0, 10) })),
  };
}

/** Fictional reviews for the demo clinics: [rating, tags, comment]. */
const DEMO_REVIEWS: [number, string[], string][] = [
  [5, ['attentive', 'explained'], 'Очень внимательный врач, всё подробно объяснили.'],
  [5, ['on_time'], 'Приняли точно по времени, спасибо!'],
  [4, ['polite_staff'], 'Всё хорошо, но пришлось подождать минут десять.'],
  [5, ['explained'], 'Понятные рекомендации, через пару дней стало легче.'],
  [5, [], ''],
  [3, ['rushed'], 'Врач хороший, но приём прошёл слишком быстро.'],
  [5, ['attentive', 'clean'], ''],
  [4, ['attentive'], ''],
  [5, ['on_time', 'polite_staff'], 'Удобно, что заключение сразу пришло в приложение.'],
  [2, ['long_wait'], 'Ждала больше получаса после времени записи.'],
  [5, ['explained', 'clean'], ''],
  [4, [], ''],
];

/**
 * Reviews of fictional patients for the demo clinics, dated relative to now, so the owner's screen is
 * never empty. Deterministic: the same doctors and day give the same reviews.
 */
export function demoReviewRows(clinicId: string, doctors: [number, string][], now: number, days: number): ReviewRow[] {
  const out: ReviewRow[] = [];
  doctors.forEach(([id, name], k) => {
    const n = 3 + ((id * 7 + k) % 4);
    for (let i = 0; i < n; i++) {
      const [rating, tags, comment] = DEMO_REVIEWS[(id * 31 + i * 17 + k * 13) % DEMO_REVIEWS.length];
      const ageDays = ((id * 11 + i * 5) % 30) + 0.3;
      if (ageDays >= days) continue;
      out.push({
        clinic_id: clinicId,
        appointment_id: -(id * 100 + i + 1),
        doctor_id: id,
        doctor_name: name,
        rating,
        tags: [...tags],
        comment,
        author_hash: 'demo',
        created_at: new Date(now - ageDays * 86400_000).toISOString(),
      });
    }
  });
  return out;
}
