/**
 * Chats: a patient with the clinic's concierge, and a patient with a doctor they have a visit with.
 * MyDoc has no chat methods; the organizers allowed building missing parts on our side, so messages live in
 * the gateway's own table (gateway/sql/schema.sql → public.chat_messages), readable only by the gateway.
 *
 * Who may write where:
 * - a patient: the concierge of each clinic with their card, and every doctor they have (or had) a visit with;
 * - a doctor: only their own patients, the same rule as for opening a patient card;
 * - a clinic owner answers as the concierge and sees a patient by first name and card number, never the records.
 */

import { HttpError } from './http.ts';
import type { RawPatient } from './mydoc/api.ts';
import type { ClinicRuntime, Session } from './service.ts';
import { Postgrest } from './supabase.ts';
import type { SupabaseCreds } from './supabase.ts';

export type ChatAuthor = 'patient' | 'doctor' | 'manager';

export type ChatRow = {
  id?: number;
  thread_id: string;
  clinic_id: string;
  patient_id: number;
  /** Null in a concierge thread. */
  doctor_id: number | null;
  author_role: ChatAuthor;
  author_name: string;
  body: string;
  created_at: string;
};

export type ChatFilter = { threadIds?: string[]; clinicId?: string; doctorId?: number; concierge?: boolean };

export interface ChatStore {
  add(r: ChatRow): Promise<ChatRow>;
  /** Oldest first, only messages after `afterId`. */
  messages(threadId: string, afterId: number, limit?: number): Promise<ChatRow[]>;
  /** The newest message of every thread that matches, newest thread first. */
  latest(f: ChatFilter): Promise<ChatRow[]>;
}

function newestPerThread(rows: ChatRow[]): ChatRow[] {
  const seen = new Set<string>();
  const out: ChatRow[] = [];
  for (const r of rows) {
    if (seen.has(r.thread_id)) continue;
    seen.add(r.thread_id);
    out.push(r);
  }
  return out;
}

export class MemoryChats implements ChatStore {
  rows: ChatRow[] = [];
  private id = 0;

  async add(r: ChatRow) {
    const row = { ...r, id: ++this.id };
    this.rows.push(row);
    return { ...row };
  }
  async messages(threadId: string, afterId: number, limit = 200) {
    return this.rows
      .filter((r) => r.thread_id === threadId && (r.id ?? 0) > afterId)
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }
  async latest(f: ChatFilter) {
    const rows = this.rows
      .filter(
        (r) =>
          (!f.threadIds || f.threadIds.includes(r.thread_id)) &&
          (f.clinicId === undefined || r.clinic_id === f.clinicId) &&
          (f.doctorId === undefined || r.doctor_id === f.doctorId) &&
          (!f.concierge || r.doctor_id === null),
      )
      .sort((a, b) => (b.id ?? 0) - (a.id ?? 0));
    return newestPerThread(rows).map((r) => ({ ...r }));
  }
}

export class SupabaseChats implements ChatStore {
  private db: Postgrest;

  constructor(creds: SupabaseCreds, fetchImpl?: typeof fetch) {
    this.db = new Postgrest(creds, fetchImpl);
  }

  async add(r: ChatRow) {
    const rows = (await this.db.call('POST', '/chat_messages', r, 'return=representation')) as ChatRow[];
    return rows[0];
  }
  async messages(threadId: string, afterId: number, limit = 200) {
    return (await this.db.call(
      'GET',
      `/chat_messages?thread_id=eq.${encodeURIComponent(threadId)}&id=gt.${Math.trunc(afterId)}&order=id.asc&limit=${limit}&select=*`,
    )) as ChatRow[];
  }
  async latest(f: ChatFilter) {
    if (f.threadIds && !f.threadIds.length) return [];
    const q: string[] = [];
    if (f.threadIds) q.push(`thread_id=in.(${encodeURIComponent(f.threadIds.map((t) => `"${t.replace(/"/g, '')}"`).join(','))})`);
    if (f.clinicId !== undefined) q.push(`clinic_id=eq.${encodeURIComponent(f.clinicId)}`);
    if (f.doctorId !== undefined) q.push(`doctor_id=eq.${Math.trunc(f.doctorId)}`);
    if (f.concierge) q.push('doctor_id=is.null');
    // The newest 500 messages are plenty to find the last one of every recent thread.
    const rows = (await this.db.call('GET', `/chat_messages?${q.join('&')}&order=id.desc&limit=500&select=*`)) as ChatRow[];
    return newestPerThread(rows);
  }
}

// ---------------------------------------------------------------- threads

export type ThreadKey = { kind: 'concierge' | 'doctor'; clinicId: string; patientId: number; doctorId: number | null };

/** "c.<clinic>.<patient>" for the concierge, "d.<clinic>.<patient>.<doctor>" for a doctor. Clinic ids have no dots. */
export function threadIdOf(k: ThreadKey): string {
  return k.kind === 'concierge' ? `c.${k.clinicId}.${k.patientId}` : `d.${k.clinicId}.${k.patientId}.${k.doctorId}`;
}

export function parseThreadId(id: string): ThreadKey | null {
  let m = /^c\.([\w-]+)\.(\d+)$/.exec(id);
  if (m) return { kind: 'concierge', clinicId: m[1], patientId: Number(m[2]), doctorId: null };
  m = /^d\.([\w-]+)\.(\d+)\.(\d+)$/.exec(id);
  if (m) return { kind: 'doctor', clinicId: m[1], patientId: Number(m[2]), doctorId: Number(m[3]) };
  return null;
}

const firstName = (fio: string) => {
  const p = fio.trim().split(/\s+/);
  return p.length > 1 ? p[1] : fio;
};

const shortFio = (fio: string) => {
  const p = fio.trim().split(/\s+/);
  return p.length < 2 ? fio : `${p[0]} ${p.slice(1).map((x) => `${x[0]}.`).join(' ')}`;
};

export type MessageDto = { id: number; threadId: string; author: ChatAuthor; authorName: string; text: string; createdAt: string; mine: boolean };

export type ThreadDto = {
  id: string;
  clinicId: string;
  clinicName: string;
  kind: 'concierge' | 'doctor';
  title: string;
  subtitle: string;
  photo: string | null;
  patientId: number;
  doctorId: number | null;
  last: MessageDto | null;
};

type Staff = { name: string; position: string; photo: string | null };
/** Doctors a patient has (or had) visits with, and the branches of those visits. */
type Visits = { ids: Set<number>; branches: Set<number> };

const MAX_TEXT = 2000;
const BURST = 20; // messages per minute per sender
const DOCTORS_TTL_MS = 5 * 60_000;

export class Chats {
  private sent = new Map<string, number[]>();
  private doctors = new Map<string, Visits & { exp: number }>();
  private deps: { clinics: ClinicRuntime[]; store: ChatStore; now: () => number };

  // No parameter properties: Node runs this file with type stripping only.
  constructor(deps: { clinics: ClinicRuntime[]; store: ChatStore; now: () => number }) {
    this.deps = deps;
  }

  private clinic(id: string): ClinicRuntime {
    const c = this.deps.clinics.find((x) => x.id === id);
    if (!c) throw new HttpError(404, 'Клиника не найдена.', 'not_found');
    return c;
  }

  /**
   * Doctors this patient has (or had) a visit with in this clinic. Kept for a few minutes: an open chat polls
   * every 3 s and the chat list every 20 s, while a live clinic answers one request per 2 s for everybody.
   */
  private async visitsOf(c: ClinicRuntime, patientId: number, fresh = false): Promise<Visits> {
    const key = `${c.id}.${patientId}`;
    const hit = this.doctors.get(key);
    if (!fresh && hit && hit.exp > this.deps.now()) return hit;
    const journal = (await c.api.journal({ patient_id: patientId })).filter((j) => j.patient_id === patientId);
    const seen = { ids: new Set(journal.map((j) => j.master_id)), branches: new Set(journal.map((j) => j.branch_id)) };
    if (this.doctors.size > 5000) this.doctors.clear();
    this.doctors.set(key, { ...seen, exp: this.deps.now() + DOCTORS_TTL_MS });
    return seen;
  }

  /** A remembered "no" is checked once more against the journal: the visit may have been booked a moment ago. */
  private async hasVisit(c: ClinicRuntime, patientId: number, doctorId: number): Promise<boolean> {
    return (await this.visitsOf(c, patientId)).ids.has(doctorId) || (await this.visitsOf(c, patientId, true)).ids.has(doctorId);
  }

  /** Called after a booking or a move, so the new doctor shows up in the chat list at once. */
  forget(clinicId: string, patientId: number) {
    this.doctors.delete(`${clinicId}.${patientId}`);
  }

  /** Names, positions and photos of the staff; with `only`, of those branches alone (each list costs a live clinic 2 s). */
  private async staff(c: ClinicRuntime, only?: Set<number>): Promise<Map<number, Staff>> {
    const out = new Map<number, Staff>();
    for (const b of await c.api.branches()) {
      if (only && !only.has(b.id)) continue;
      for (const u of await c.api.users({ branch_id: b.id })) if (!out.has(u.id)) out.set(u.id, { name: u.fullname, position: '', photo: null });
      for (const m of await c.api.bookingStaff({ branch_id: b.id }).catch(() => [])) {
        out.set(m.id, { name: m.fullname || out.get(m.id)?.name || '', position: m.position ?? '', photo: m.photo ?? null });
      }
    }
    return out;
  }

  private async patient(c: ClinicRuntime, id: number): Promise<RawPatient | undefined> {
    return (await c.api.patients({ id })).find((p) => p.id === id);
  }

  /** Throws unless this session may read and write the thread. */
  private async check(s: Session, k: ThreadKey): Promise<ClinicRuntime> {
    if (s.role === 'guest') throw new HttpError(403, 'Войдите в аккаунт, чтобы писать в чат.', 'login_required');
    const c = this.clinic(k.clinicId);
    if (s.role === 'patient') {
      if (s.links[k.clinicId] !== k.patientId) throw new HttpError(403, 'Это не ваш чат.', 'forbidden');
      if (k.kind === 'doctor' && !(await this.hasVisit(c, k.patientId, k.doctorId!))) {
        throw new HttpError(403, 'Написать врачу можно после записи к нему.', 'forbidden');
      }
    } else if (s.role === 'doctor') {
      if (k.kind !== 'doctor' || s.links[k.clinicId] === undefined || s.links[k.clinicId] !== k.doctorId) throw new HttpError(403, 'Это не ваш чат.', 'forbidden');
      if (!(await this.hasVisit(c, k.patientId, k.doctorId!))) throw new HttpError(403, 'Писать можно только своим пациентам.', 'forbidden');
    } else {
      if (k.kind !== 'concierge' || s.links[k.clinicId] === undefined) throw new HttpError(403, 'Руководитель отвечает только в чате консьержа.', 'forbidden');
      if (!(await this.patient(c, k.patientId))) throw new HttpError(404, 'Пациент не найден.', 'not_found');
    }
    return c;
  }

  private message(s: Session, r: ChatRow): MessageDto {
    return {
      id: r.id ?? 0,
      threadId: r.thread_id,
      author: r.author_role,
      authorName: r.author_role === 'manager' && s.role === 'patient' ? 'Консьерж клиники' : r.author_name,
      text: r.body,
      createdAt: r.created_at,
      mine: r.author_role === s.role,
    };
  }

  private async view(s: Session, k: ThreadKey, last: ChatRow | null, staff?: Map<number, Staff>, patient?: RawPatient): Promise<ThreadDto> {
    const c = this.clinic(k.clinicId);
    let title: string;
    let subtitle: string;
    let photo: string | null = null;
    if (s.role === 'patient') {
      if (k.kind === 'concierge') {
        title = 'Консьерж клиники';
        subtitle = c.name;
      } else {
        const d = (staff ?? (await this.staff(c, (await this.visitsOf(c, k.patientId)).branches))).get(k.doctorId!);
        title = d?.name || `Врач №${k.doctorId}`;
        subtitle = [d?.position, c.name].filter(Boolean).join(' · ');
        photo = d?.photo ?? null;
      }
    } else {
      const p = patient ?? (await this.patient(c, k.patientId));
      const fio = p?.fio ?? `Пациент №${k.patientId}`;
      // The concierge (clinic owner) sees a first name and the card number, not the full name.
      title = s.role === 'manager' ? `${firstName(fio)} · №${k.patientId}` : fio;
      subtitle = s.role === 'manager' ? c.name : `${c.name} · карточка №${k.patientId}`;
    }
    return {
      id: threadIdOf(k),
      clinicId: c.id,
      clinicName: c.name,
      kind: k.kind,
      title,
      subtitle,
      photo,
      patientId: k.patientId,
      doctorId: k.doctorId,
      last: last ? this.message(s, last) : null,
    };
  }

  /** Every thread of the session: patients see the concierge and their doctors even before the first message. */
  async list(s: Session): Promise<ThreadDto[]> {
    if (s.role === 'guest') return [];
    const out: ThreadDto[] = [];
    for (const [clinicId, id] of Object.entries(s.links)) {
      const c = this.deps.clinics.find((x) => x.id === clinicId);
      if (!c) continue;
      if (s.role === 'patient') {
        const keys: ThreadKey[] = [{ kind: 'concierge', clinicId, patientId: id, doctorId: null }];
        const seen = await this.visitsOf(c, id);
        for (const d of seen.ids) keys.push({ kind: 'doctor', clinicId, patientId: id, doctorId: d });
        const last = new Map((await this.deps.store.latest({ threadIds: keys.map(threadIdOf) })).map((r) => [r.thread_id, r]));
        const staff = keys.length > 1 ? await this.staff(c, seen.branches) : undefined;
        for (const k of keys) out.push(await this.view(s, k, last.get(threadIdOf(k)) ?? null, staff));
      } else {
        const rows = await this.deps.store.latest(s.role === 'doctor' ? { clinicId, doctorId: id } : { clinicId, concierge: true });
        for (const r of rows.slice(0, 100)) {
          const k = parseThreadId(r.thread_id);
          if (k) out.push(await this.view(s, k, r));
        }
      }
    }
    const rank = (t: ThreadDto) => (t.last ? 0 : t.kind === 'concierge' ? 1 : 2);
    return out.sort((a, b) => rank(a) - rank(b) || (b.last?.createdAt ?? '').localeCompare(a.last?.createdAt ?? ''));
  }

  /**
   * One thread, found by id or by who is on the other side: a patient passes clinicId with doctorId (or kind=concierge),
   * a doctor or the concierge passes clinicId with patientId.
   */
  async thread(s: Session, q: { id?: string | null; clinicId?: string | null; doctorId?: number; patientId?: number; kind?: string | null }): Promise<ThreadDto> {
    if (s.role === 'guest') throw new HttpError(403, 'Войдите в аккаунт, чтобы писать в чат.', 'login_required');
    let k: ThreadKey | null = q.id ? parseThreadId(q.id) : null;
    if (!k && q.clinicId) {
      if (s.role === 'patient') {
        const me = s.links[q.clinicId];
        if (me === undefined) throw new HttpError(403, 'В этой клинике у вас нет карточки.', 'forbidden');
        k = q.doctorId ? { kind: 'doctor', clinicId: q.clinicId, patientId: me, doctorId: q.doctorId } : { kind: 'concierge', clinicId: q.clinicId, patientId: me, doctorId: null };
      } else if (q.patientId) {
        k = s.role === 'doctor'
          ? { kind: 'doctor', clinicId: q.clinicId, patientId: q.patientId, doctorId: s.links[q.clinicId] ?? -1 }
          : { kind: 'concierge', clinicId: q.clinicId, patientId: q.patientId, doctorId: null };
      }
    }
    if (!k) throw new HttpError(400, 'Чат не найден.', 'validation');
    await this.check(s, k);
    const [last] = await this.deps.store.latest({ threadIds: [threadIdOf(k)] });
    return this.view(s, k, last ?? null);
  }

  async messages(s: Session, id: string, after = 0): Promise<MessageDto[]> {
    const k = parseThreadId(id);
    if (!k) throw new HttpError(404, 'Чат не найден.', 'not_found');
    await this.check(s, k);
    return (await this.deps.store.messages(id, after)).map((r) => this.message(s, r));
  }

  async send(s: Session, id: string, rawText: unknown): Promise<MessageDto> {
    const k = parseThreadId(id);
    if (!k) throw new HttpError(404, 'Чат не найден.', 'not_found');
    const text = String(rawText ?? '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .trim();
    if (!text) throw new HttpError(400, 'Напишите сообщение.', 'validation');
    if (text.length > MAX_TEXT) throw new HttpError(400, `Сообщение длиннее ${MAX_TEXT} символов.`, 'validation');
    await this.check(s, k);
    // check() already refuses guests; this line says so to the type checker as well.
    const role = s.role;
    if (role === 'guest') throw new HttpError(403, 'Войдите в аккаунт, чтобы писать в чат.', 'login_required');
    const key = `${role}:${s.phone}`;
    const now = this.deps.now();
    const recent = (this.sent.get(key) ?? []).filter((t) => t > now - 60_000);
    if (recent.length >= BURST) throw new HttpError(429, 'Слишком много сообщений подряд. Подождите минуту.', 'locked');
    this.sent.set(key, [...recent, now]);
    const row = await this.deps.store.add({
      thread_id: id,
      clinic_id: k.clinicId,
      patient_id: k.patientId,
      doctor_id: k.doctorId,
      author_role: role,
      author_name: role === 'patient' ? firstName(s.name) : role === 'doctor' ? shortFio(s.name) : 'Консьерж',
      body: text,
      created_at: new Date(now).toISOString(),
    });
    return this.message(s, row);
  }
}
