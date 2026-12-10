/**
 * Clinic news: the owner posts a short note (holiday hours, a new doctor, a discount), patients of the
 * clinic see it on the home screen and among their notifications. Plain text, no patient data.
 * Table: gateway/sql/schema.sql → public.clinic_news.
 */

import { Postgrest } from './supabase.ts';
import type { SupabaseCreds } from './supabase.ts';

export type NewsRow = {
  id?: number;
  clinic_id: string;
  title: string;
  body: string;
  author_name: string;
  /** ISO time; the gateway passes its own clock. */
  created_at: string;
};

export interface NewsStore {
  add(r: NewsRow): Promise<NewsRow>;
  /** Newest first, at most `limit`. */
  byClinics(clinicIds: string[], limit?: number): Promise<NewsRow[]>;
  /** False when there was no such post in this clinic. */
  remove(clinicId: string, id: number): Promise<boolean>;
}

export class MemoryNews implements NewsStore {
  rows: NewsRow[] = [];
  private id = 0;

  async add(r: NewsRow) {
    const row = { ...r, id: ++this.id };
    this.rows.push(row);
    return { ...row };
  }
  async byClinics(clinicIds: string[], limit = 30) {
    return this.rows
      .filter((r) => clinicIds.includes(r.clinic_id))
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || (b.id ?? 0) - (a.id ?? 0))
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }
  async remove(clinicId: string, id: number) {
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => !(r.clinic_id === clinicId && r.id === id));
    return this.rows.length < before;
  }
}

export class SupabaseNews implements NewsStore {
  private db: Postgrest;

  constructor(creds: SupabaseCreds, fetchImpl?: typeof fetch) {
    this.db = new Postgrest(creds, fetchImpl);
  }

  async add(r: NewsRow) {
    const rows = (await this.db.call('POST', '/clinic_news', r, 'return=representation')) as NewsRow[];
    return rows[0];
  }
  async byClinics(clinicIds: string[], limit = 30) {
    if (!clinicIds.length) return [];
    const ids = clinicIds.map((c) => `"${c.replace(/"/g, '')}"`).join(',');
    return (await this.db.call('GET', `/clinic_news?clinic_id=in.(${encodeURIComponent(ids)})&order=created_at.desc,id.desc&limit=${limit}&select=*`)) as NewsRow[];
  }
  async remove(clinicId: string, id: number) {
    const rows = (await this.db.call(
      'DELETE',
      `/clinic_news?clinic_id=eq.${encodeURIComponent(clinicId)}&id=eq.${Math.trunc(id)}`,
      undefined,
      'return=representation',
    )) as NewsRow[];
    return rows.length > 0;
  }
}

/** Fictional news of the demo clinics, dated relative to now: [clinic, days ago, title, body]. */
const DEMO_NEWS: [string, number, string, string][] = [
  ['samal', 1, '16 декабря работаем до 14:00', 'В День Независимости оба филиала принимают с 9:00 до 14:00. Запись на этот день уже открыта в приложении.'],
  ['samal', 4, 'Скидка 15% на УЗИ до конца декабря', 'Для записей через приложение в будние дни с 8:00 до 11:00. Скидка видна при оплате в клинике.'],
  ['samal', 11, 'Новый кардиолог в филиале на Абая', 'Жумабаев Ерлан Маратович принимает по вторникам, четвергам и субботам. Есть ЭКГ с расшифровкой в день приёма.'],
  ['bereke', 2, 'Запись к педиатру онлайн', 'Нурланова Айгерим Болатовна принимает детей с понедельника по пятницу с 8:30 до 14:00. Записать ребёнка можно в приложении.'],
  ['bereke', 8, 'Анализы без очереди с 7:30', 'Процедурный кабинет открывается на полчаса раньше: успейте сдать кровь до работы.'],
];

export function demoNewsRows(clinicIds: string[], now: number): (NewsRow & { demoId: string })[] {
  return DEMO_NEWS.filter(([c]) => clinicIds.includes(c)).map(([clinic_id, days, title, body], i) => ({
    demoId: `demo-${clinic_id}-${i}`,
    clinic_id,
    title,
    body,
    author_name: 'Руководитель клиники',
    created_at: new Date(now - days * 86400_000 - 3 * 3600_000).toISOString(),
  }));
}
