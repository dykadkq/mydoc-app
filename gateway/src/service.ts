/**
 * Business logic of the gateway. Every rule about who may see or change what lives here:
 * a patient only ever reaches their own MyDoc card (ids come from the signed session,
 * never from the request), a doctor only reaches clinics and patients they work with.
 */

import type { MyDocApi, RawBranch, RawJournal, RawPatient, RawSeeing, RawService, RawSource } from './mydoc/api.ts';
import type { BookingLocks } from './booking-locks.ts';
import { checkBooking, startTimes } from './booking.ts';
import type { Proposal } from './booking.ts';
export { startTimes } from './booking.ts';
import { MyDocError } from './mydoc/api.ts';
import type { ProtocolRow, ProtocolStore } from './protocols.ts';
import type { Structurer } from './dictation.ts';
import { alternatives, changed, confirmServices, incidents, outageHits, replaceBranch, servicesOf } from './alternatives.ts';
import type { Choice } from './alternatives.ts';
import { exposure, outageImpact, visitValue } from './outage-impact.ts';
import { EQUIPMENT } from './outages.ts';
import { cleanFio, validIin } from './profiles.ts';
import { RELATIONS } from './family.ts';
import { rulesFor, type ScreeningRule, type ScreeningStore } from './screening.ts';
import type { FamilyRow, FamilyStore, Relation } from './family.ts';
import type { ProfileRow, ProfileStore } from './profiles.ts';
import { documentsFor, labsFor } from './stubs.ts';
import type { OutageRow, OutageStore } from './outages.ts';
import { HttpError } from './http.ts';
import type { Account, AccountStore, Role } from './store.ts';
import type { MessageSender } from './sender.ts';
import type { WaitEntry, WaitlistStore } from './waitlist.ts';
import type { LimitStore } from './limits.ts';
import type { AuditAction, AuditLog } from './audit.ts';
import { REVIEW_TAGS, REVIEW_WINDOW_DAYS, demoReviewRows, summarize } from './reviews.ts';
import type { ReviewRow, ReviewStore } from './reviews.ts';
import { demoNewsRows } from './news.ts';
import { branchCode, checkQueueDate, eligible, line, matchesCode, patientView, queueRow, queueScope, type QueueKey, type QueueStore } from './queue.ts';
import type { NewsStore } from './news.ts';
import type { GuardianRow, GuardianStore } from './guardians.ts';
import { Chats } from './chats.ts';
import type { ChatStore } from './chats.ts';
import { dayPulse, weekPulse } from './pulse.ts';
import type { People } from './pulse.ts';
import { TEMPLATES, buildDetails, findTemplate } from './templates.ts';
import { phpUnserialize } from './mydoc/php.ts';
import { hashPassword, maskPhone, normPhone, randomDigits, randomPassword, safeEqual, sha256Hex, signToken, verifyPassword, verifyToken } from './crypto.ts';
import { addDays, ageOn, hhmmToSec, isDate, isTime, localDayStartTs, nowLocalSec, toRuDate, todayLocal, tsToLocalDate, tsToLocalTime } from './time.ts';

/** How to reach a branch. MyDoc does not keep this, so it comes from the gateway's clinic settings. */
export type BranchContact = { address: string; phone?: string | null; whatsapp?: string | null; hours?: string | null; lat?: number | null; lon?: number | null };

export type ClinicRuntime = {
  id: string;
  name: string;
  api: MyDocApi;
  countryId: number;
  /** `source` for bookings from the app. Not set in CLINICS → picked from the clinic's /patientsources. */
  sourceId?: number;
  /** Branch id → address, phone, hours and map point. */
  contacts?: Record<number, BranchContact>;
};

export type Session = {
  v: 1;
  /** `guest`: «Войти» without an account. No phone, no cards: it may browse the catalogue and nothing else. */
  role: Role | 'guest';
  phone: string;
  name: string;
  links: Record<string, number>;
  /** Patients only: children's cards that carry this phone, per clinic. Missing in tokens issued before families. */
  kids?: Record<string, number[]>;
  /** A patient session of a doctor or an owner: they may go back to that role without a second sign-in. */
  staffRole?: 'doctor' | 'manager';
  exp: number;
};

export type Deps = {
  clinics: ClinicRuntime[];
  doctorLinks: Record<string, number>[];
  bookingLocks: BookingLocks;
  store: AccountStore;
  waitlist: WaitlistStore;
  /** Failed sign-ins and code sends, shared by every isolate. */
  limits: LimitStore;
  audit: AuditLog;
  reviews: ReviewStore;
  news: NewsStore;
  queue: QueueStore;
  guardians: GuardianStore;
  /** Patient–concierge and patient–doctor messages (MyDoc has no chat methods). */
  chats: ChatStore;
  /** Protocols of live clinics, kept while MyDoc answers 501 to POST /patientseeing. */
  protocols: ProtocolStore;
  /** Dictated visit text → protocol fields (Claude with a key, a keyword parser without one). */
  dictation: Structurer;
  /** Broken equipment per branch: patients booked on it are told, new bookings on it are refused. */
  outages: OutageStore;
  /** Self-registered patients without a card anywhere yet: who they are, for their first booking. */
  profiles: ProfileStore;
  /** Family mode: relatives added by IIN, with their consent (family.ts). */
  family: FamilyStore;
  /** «Обследование для семьи»: recommendations a patient sent to relatives (screening.ts). */
  screening: ScreeningStore;
  sender: MessageSender;
  secret: string;
  /** Only explicitly configured private logins can reuse passwords in the public deployment. */
  liveLogins?: Set<string>;
  bindings?: Map<string, { clinicId: string; id: number }>;
  demo: boolean;
  now: () => number;
  /** Patients may cancel or move a visit until this many hours before it. */
  cancelMinHours: number;
  sessionTtlSec: number;
  demoAccounts: { role: Role; phone: string; password: string; label: string; email?: string | null }[];
  /** Keeps work going after the answer is sent (EdgeRuntime.waitUntil in the cloud). Absent: nothing is warmed. */
  background?: (job: Promise<unknown>) => void;
};

const STATUS: Record<number, [string, string]> = {
  1: ['waiting', 'Ожидает приёма'],
  2: ['arrived', 'Приём состоялся'],
  3: ['no_show', 'Неявка'],
  4: ['confirmed', 'Подтверждена'],
  5: ['prepaid', 'Предоплачена'],
};

type Booking = { branchId: number; serviceId: number; doctorId: number; date: string; time: string; patientId?: number; travelMin?: number };
type Move = { date: string; time: string; doctorId?: number; travelMin?: number };
type OutageInput = { branchId: number; equipment: string; serviceIds: number[]; dateFrom: string; dateTo: string; reason: string };
const MAX_LOGIN_FAILS = 5;
const LOCK_MS = 10 * 60 * 1000;
const CODE_TTL_MS = 5 * 60 * 1000;
const RESEND_MS = 60 * 1000;
/** Waiting-list requests one patient may keep at a time, and how far ahead. */
const MAX_WAITS = 5;
const WAIT_HORIZON_DAYS = 60;
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

type Dict = { branches: Map<number, RawBranch>; services: Map<number, RawService>; staff: Map<number, string>; photos: Map<number, string | null> };

export type AppointmentDto = {
  id: number;
  clinicId: string;
  clinicName: string;
  branchId: number;
  branchName: string;
  date: string;
  timeFrom: string;
  timeTo: string;
  doctorId: number;
  doctorName: string;
  doctorPhoto: string | null;
  queuePreview?: boolean;
  delayMinutes?: number;
  services: { id: number; name: string; price: number }[];
  total: number;
  status: string;
  statusLabel: string;
  isPast: boolean;
  canChange: boolean;
  patient?: { id: number; fio: string; age: number | null };
  /** Past visits only: the patient's own rating, and whether the visit can be rated (or rated again). */
  review?: { rating: number; tags: string[]; comment: string } | null;
  canReview?: boolean;
  /** Upcoming visits only: the machine this visit needs is broken on that day. */
  outage?: { equipment: string; reason: string; dateTo: string; phone: string | null } | null;
};

export type VisitDto = {
  id: number;
  clinicId: string;
  clinicName: string;
  /** From a fictional demo clinic. */
  demo: boolean;
  branchName: string;
  date: string;
  doctorName: string;
  appointmentId: number | null;
  services: string[];
  sections: { title: string; text: string }[];
  /** Kept in the app, not yet in MyDoc: its API cannot store protocols (POST /patientseeing answers 501). */
  inApp: boolean;
};

/** Ids of protocols kept in the app start here, far above MyDoc's own record ids. */
const KEPT_ID_BASE = 2_000_000_000;

const DICTATION_MAX = 6000;
/** A verified phone has this long to fill in the registration form. */
const REGISTER_TICKET_SEC = 15 * 60;
/** WhatsApp codes per phone per hour, on top of one a minute: registration sends to numbers nobody knows yet. */
const CODES_PER_HOUR = 5;
/** IIN lookups per patient per hour: enough for a family, too few to go through IINs. */
const FAMILY_LOOKUPS_PER_HOUR = 10;
/** WhatsApp consent codes to one relative's number, whoever asks. */
const FAMILY_CODES_PER_HOUR = 3;
/** Family-screening messages a patient may send in an hour, to all relatives together. */
const SCREENING_SHARES_PER_HOUR = 10;
/** A relative has this long to pass on the consent code. */
const FAMILY_CODE_MS = 30 * 60_000;
const DICTATION_PER_HOUR = 40;

function summarizeVisitDates(journal: RawJournal[]): { date: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const j of journal) {
    if (j.rec_status !== 1) continue;
    const d = tsToLocalDate(j.timefrom);
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, count }));
}

function keptToSeeing(r: ProtocolRow): RawSeeing {
  return {
    id: KEPT_ID_BASE + (r.id ?? 0),
    patient_id: r.patient_id,
    user_id: r.doctor_id,
    create_date: Math.floor(Date.parse(r.created_at ?? '') / 1000) || 0,
    status: 1,
    token: r.journal_token,
    branch_id: r.branch_id,
    details: r.details.map((d, i) => ({ detail_id: i, group_num: d.group_num, group_name: d.group_name, data: d.data })),
    keptInApp: true,
  };
}

/**
 * MyDoc protocol data, as plain text for the app. The live API keeps each group as PHP serialize() output
 * (see protocolFields); demo data and older records hold HTML or JSON.
 */
export function cleanText(data: string | null): string {
  if (!data) return '';
  const s = data.trim();
  if (/^a:\d+:\{/.test(s)) {
    try {
      return protocolFields(phpUnserialize(s));
    } catch {
      // not PHP after all, keep going
    }
  }
  if (s.startsWith('{') || s.startsWith('[')) {
    try {
      const v = JSON.parse(s);
      if (Array.isArray(v)) return v.map((x) => (typeof x === 'object' ? Object.values(x ?? {}).join(': ') : String(x))).join('\n');
      if (v && typeof v === 'object') return Object.entries(v).map(([k, val]) => `${k}: ${val}`).join('\n');
    } catch {
      // not JSON, keep going
    }
  }
  return htmlToText(s);
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", hellip: '…', mdash: '—', ndash: '–', laquo: '«', raquo: '»', deg: '°', plusmn: '±', times: '×' };

function htmlToText(s: string): string {
  // In HTML a line break in the source is only a space; the tags decide where lines go, and empty ones are dropped.
  const html = /<\/?[a-z][^>]*>/i.test(s);
  const text = (html ? s.replace(/\s*[\r\n]+\s*/g, ' ') : s)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<\/(p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[\da-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    })
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim());
  return (html ? text.filter(Boolean).join('\n') : text.join('\n').replace(/\n{3,}/g, '\n\n')).trim();
}

/**
 * The name a protocol gives itself in its first group ("Прием врача терапевта", "Ультразвуковое исследование
 * почек"): an empty group, or one named like a visit. It names a visit that has no matching booking.
 */
export function protocolHeading(groups: { group_num: number; group_name: string; data: string | null }[]): string {
  const head = [...groups].sort((a, b) => a.group_num - b.group_num)[0];
  if (!head) return '';
  const looksLikeTitle = !cleanText(head.data) || /при[её]м|исследован|протокол|консультац|осмотр|узи/i.test(head.group_name);
  return looksLikeTitle ? htmlToText(head.group_name) : '';
}

/**
 * One group of a MyDoc protocol: a list of fields, each [label, kind, template, id, flags, value].
 * The value is what the doctor entered; the template holds a select's options or a number's unit.
 */
function protocolFields(v: unknown): string {
  if (!Array.isArray(v)) throw new Error('not a field list');
  const lines: string[] = [];
  for (const row of v) {
    if (!Array.isArray(row) || row.length < 6) throw new Error('not a protocol field');
    const label = htmlToText(String(row[0] ?? ''));
    const kind = String(row[1] ?? '');
    const template = String(row[2] ?? '').trim();
    let value = htmlToText(String(row[5] ?? ''));
    if (!value) continue;
    if (kind === 'numbers' && template && !/^\d+$/.test(template)) value = `${value} ${template}`;
    else if (kind === 'mkb') value = [...new Set(value.split('|').map((x) => x.trim()).filter((x) => x && !/^\d+$/.test(x)))].join('\n');
    else if (kind === 'calc') {
      // Organ sizes come as "length:width:depth:volume"; other calculators put a date before the first colon.
      const m = value.match(/^([\d.,]+):([\d.,]+):([\d.,]+):(.+)$/);
      value = m ? `${m[1]} × ${m[2]} × ${m[3]}, объём ${m[4]}` : value.replace(':', ', ');
    }
    if (!label) lines.push(value);
    else if (value.includes('\n')) lines.push(`${label}${/[:=?]$/.test(label) ? '' : ':'}\n${value}`);
    else lines.push(`${label}${/[:=?]$/.test(label) ? '' : ':'} ${value}`);
  }
  return lines.join('\n');
}

/** Start times inside free windows: the window start, then every 15 minutes while the visit still fits. */
/** "16 декабря" */
function ruDayMonth(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS_GEN[m - 1]}`;
}

/** "Петрова О. Н." */
function shortFio(fio: string): string {
  const [last, ...rest] = fio.trim().split(/\s+/);
  return [last, ...rest.map((x) => `${x[0]}.`)].join(' ');
}

/**
 * The repeat-visit date a doctor wrote in a protocol: "Повторный приём: 16.12.2026" (the consultation
 * template writes it this way; "повторная явка", "повторный осмотр" written by hand work too).
 */
export function nextVisitDate(v: RawSeeing): string | null {
  const re = /повторн\S*\s+(?:при[её]м|визит|явк\S*|осмотр|консультаци\S*)\s*[:\-–—]?\s*(\d{1,2})\.(\d{1,2})\.(\d{4})/i;
  for (const d of v.details) {
    const m = cleanText(d.data).match(re);
    if (!m) continue;
    const date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (isDate(date)) return date;
  }
  return null;
}

/**
 * Where a booking from the app comes from, out of the clinic's /patientsources: a source for the app or online
 * booking if the clinic has one, then "Интернет", then the first. The organizers' test clinic lists Instagramm,
 * Интернет, 2gis, Пешеход and Повторные, so a booking there goes in as «Интернет». No sources → none sent.
 */
export function pickSource(list: RawSource[]): number | undefined {
  const by = (re: RegExp) => list.find((s) => re.test(s.name));
  return (by(/прилож|mobile|онлайн|online/i) ?? by(/интернет|internet|сайт/i) ?? list[0])?.id;
}

export class Gateway {
  readonly deps: Deps;
  /** Chats with the concierge and with doctors: see chats.ts for who may write where. */
  readonly chats: Chats;
  private idem = new Map<string, { exp: number; value: unknown }>();

  constructor(deps: Deps) {
    this.deps = deps;
    this.chats = new Chats({ clinics: deps.clinics, store: deps.chats, now: deps.now });
  }

  private get now() {
    return this.deps.now();
  }

  clinic(id: string): ClinicRuntime {
    const c = this.deps.clinics.find((x) => x.id === id);
    if (!c) throw new HttpError(404, 'Клиника не найдена.', 'not_found');
    return c;
  }

  meta() {
    return {
      demo: this.deps.demo,
      delivery: this.deps.sender.channel,
      clinics: this.deps.clinics.map((c) => ({ id: c.id, name: c.name, mode: c.api.mode })),
      /** Test logins, shown on the login screen only in demo mode and only for demo clinics. */
      demoAccounts: this.deps.demo ? this.deps.demoAccounts : [],
    };
  }

  // ============ sessions ============

  /** `how` marks a sign-in (it goes to the audit log); a refreshed session after a booking passes nothing. */
  private async issue(
    role: Role,
    phone: string,
    name: string,
    links: Record<string, number>,
    how?: 'password' | 'code' | 'switch',
    kids?: Record<string, number[]>,
    staffRole?: 'doctor' | 'manager',
  ) {
    const exp = Math.floor(this.now / 1000) + this.deps.sessionTtlSec;
    const session: Session = { v: 1, role, phone, name, links, ...(kids ? { kids } : {}), ...(staffRole ? { staffRole } : {}), exp };
    if (how) await this.audit({ role, phone, name }, 'login', null, null, { method: how });
    if (how && this.deps.background) this.deps.background(this.warm(session));
    return {
      token: await signToken(session, this.deps.secret),
      expiresAt: new Date(exp * 1000).toISOString(),
      role,
      name,
      clinics: Object.keys(links).map((id) => ({ id, name: this.clinic(id).name })),
    };
  }

  /**
   * Right after sign-in, read what the first screens will ask for. MyDoc takes one request in 2 s, so the screen that
   * opens next joins reads already under way instead of starting from nothing. Reads only: no audit, no writes.
   */
  private async warm(s: Session, part: 'first' | 'rest' | 'all' = 'all') {
    const today = todayLocal(this.now);
    const live = Object.keys(s.links).filter((id) => this.deps.clinics.find((c) => c.id === id)?.api.mode === 'live');
    try {
      if (s.role === 'patient') {
        await this.patientAppointments(s, 'upcoming');
        await this.patientVisits(s);
      } else if (s.role === 'doctor') {
        await this.doctorClinics(s);
        for (const id of live) await this.doctorSchedule(s, id, today);
        // «Пациенты» reads a card per row: 12 rows are half a minute of MyDoc's pace when nothing is read yet.
        for (const id of live) {
          await this.doctorDates(s, id);
          await this.doctorPatients(s, id, { limit: 12, audit: false });
        }
      } else if (s.role === 'manager') {
        if (part !== 'rest') await this.managerClinics(s);
        for (const id of live) {
          if (part !== 'rest') await this.clinicPulse(s, id, today);
          if (part !== 'first') {
            await this.clinicWeek(s, id);
            await this.managerDates(s, id);
          }
        }
      }
    } catch {
      // The screen loads by itself if warming failed.
    }
  }

  private lastClinicWarm = -Infinity;

  /**
   * The app calls this when it starts, before anyone signs in: the gateway reads what the clinic's own logins
   * (MYDOC_LOGINS) open first. Shared answers (branches, staff, the day's journal) serve everyone else too.
   * At most once in 10 minutes: answers stay usable after that and refresh as they are read.
   */
  async warmClinics() {
    if (!this.deps.background || !this.deps.bindings?.size || this.now - this.lastClinicWarm < 10 * 60_000) return { started: false };
    // Share the 10-minute throttle across all cloud isolates via rate_limits; fail closed on storage errors.
    const claimed = await this.deps.limits
      .claim(await this.limitKey('clinic-warm'), this.now + 10 * 60_000, this.now)
      .catch(() => false);
    if (!claimed) {
      this.lastClinicWarm = this.now;
      return { started: false };
    }
    this.lastClinicWarm = this.now;
    const sessions = [...this.deps.bindings].map(([key, b]) => {
      const [role, phone] = key.split(':') as [Role, string];
      return { v: 1, role, phone, name: '', links: { [b.clinicId]: b.id }, exp: 0 } as Session;
    });
    const of = (role: Role) => sessions.filter((s) => s.role === role);
    this.deps.background((async () => {
      for (const s of of('manager')) await this.warm(s, 'first');
      for (const s of of('doctor')) await this.warm(s);
      for (const s of of('patient')) await this.warm(s);
      for (const s of of('manager')) await this.warm(s, 'rest');
    })());
    return { started: true };
  }

  /**
   * «Войти» without an account: a session with no phone and no cards. Patient methods check the role, so a guest
   * gets empty lists where the app reads and a «sign in» answer where it writes; the catalogue stays open.
   */
  async guestSession() {
    const exp = Math.floor(this.now / 1000) + this.deps.sessionTtlSec;
    const session: Session = { v: 1, role: 'guest', phone: '', name: 'Гость', links: {}, exp };
    return { token: await signToken(session, this.deps.secret), expiresAt: new Date(exp * 1000).toISOString(), role: 'guest' as const, name: 'Гость', clinics: [] };
  }

  /** Patient methods: a guest is asked to sign in, doctors and owners are refused. */
  private patientOnly(s: Session, message = 'Доступно в режиме пациента.') {
    if (s.role === 'guest') throw new HttpError(403, 'Войдите в аккаунт: по номеру телефона, код придёт в WhatsApp.', 'login_required');
    if (s.role !== 'patient') throw new HttpError(403, message, 'forbidden');
  }

  async authenticate(header: string | null): Promise<Session> {
    const token = (header ?? '').replace(/^Bearer\s+/i, '').trim();
    if (!token) throw new HttpError(401, 'Нужно войти в приложение.', 'unauthorized');
    const s = await verifyToken<Session>(token, this.deps.secret, this.now);
    if (!s || s.v !== 1) throw new HttpError(401, 'Сессия истекла. Войдите снова.', 'session_expired');
    return s;
  }

  // ============ limits and audit ============

  /** Limit keys are hashed with the session secret: the table never holds a phone number or an e-mail. */
  private limitKey(key: string) {
    return sha256Hex(`limit:${key}:${this.deps.secret}`);
  }

  private async checkLock(key: string) {
    const f = await this.deps.limits.get(await this.limitKey(key));
    if (f && f.until > this.now) {
      throw new HttpError(429, `Слишком много попыток. Попробуйте через ${Math.ceil((f.until - this.now) / 60000)} мин.`, 'locked');
    }
  }

  /** Five failures in a row lock the login for ten minutes, atomically across isolates. */
  private async registerFail(key: string) {
    const k = await this.limitKey(key);
    for (let attempt = 0; attempt < MAX_LOGIN_FAILS; attempt++) {
      const existing = await this.deps.limits.get(k);
      if (existing && existing.until > this.now) return;
      const count = (existing?.count ?? 0) + 1;
      const locked = count >= MAX_LOGIN_FAILS;
      const next = locked ? { count: 0, until: this.now + LOCK_MS } : { count, until: existing?.until ?? 0 };
      if (await this.deps.limits.compareAndSwap(k, existing, next)) {
        if (locked) {
          const who = key.slice(key.indexOf(':') + 1);
          const tag = `hash:${(await sha256Hex(`${who}:${this.deps.secret}`)).slice(0, 12)}`;
          await this.audit({ role: 'unknown', phone: tag, name: '' }, 'login_locked', null, null, {});
        }
        return;
      }
    }
    throw new HttpError(429, 'Слишком много одновременных попыток. Попробуйте ещё раз.', 'locked');
  }

  private async clearFails(key: string) {
    await this.deps.limits.delete(await this.limitKey(key));
  }

  private async throttleSend(key: string) {
    const k = await this.limitKey(key);
    const now = this.now;
    if (!(await this.deps.limits.claim(k, now + RESEND_MS, now))) {
      const f = await this.deps.limits.get(k);
      const seconds = Math.max(1, Math.ceil(((f?.until ?? now + RESEND_MS) - now) / 1000));
      throw new HttpError(429, `Повторная отправка через ${seconds} с.`, 'too_soon');
    }
  }

  /** Never breaks the action itself: a lost audit row is logged to the console instead. */
  private async audit(actor: { role: string; phone: string; name: string }, action: AuditAction, clinicId: string | null, patientId: number | null, details: Record<string, unknown>) {
    try {
      await this.deps.audit.add({
        at: new Date(this.now).toISOString(),
        action,
        actor_role: actor.role,
        actor_phone: actor.phone,
        actor_name: actor.name,
        clinic_id: clinicId,
        patient_id: patientId,
        details,
      });
    } catch (e) {
      console.error('audit write failed', e);
    }
  }

  private phoneOrFail(raw: unknown): string {
    const phone = normPhone(raw);
    if (!/^7\d{10}$/.test(phone)) throw new HttpError(400, 'Введите номер телефона в формате +7 XXX XXX XX XX.', 'validation');
    return phone;
  }

  /** Finds the patient's cards in every connected clinic by the WhatsApp phone number. */
  private async findPatientCards(phone: string): Promise<Map<string, RawPatient>> {
    return (await this.findFamily(phone)).self;
  }

  /**
   * Cards with this phone in every clinic. The person's own card is an adult one (children's cards often
   * carry a parent's number); the cards of minors are the children. A clinic with only a child's card
   * keeps the old behaviour: that card is the person's own.
   */
  private async findFamily(phone: string, only?: string[], fresh = false): Promise<{ self: Map<string, RawPatient>; kids: Map<string, RawPatient[]> }> {
    const self = new Map<string, RawPatient>();
    const kids = new Map<string, RawPatient[]>();
    const today = todayLocal(this.now);
    const minor = (p: RawPatient) => (ageOn(p.dob, today) ?? 99) < 18;
    for (const c of this.deps.clinics.filter((x) => !only || only.includes(x.id))) {
      try {
        const list = (await c.api.patients({ phone }, fresh)).filter((p) => normPhone(p.phone) === phone);
        if (this.deps.liveLogins && list.filter((p) => !minor(p)).length > 1) {
          throw new HttpError(409, 'К номеру привязано несколько взрослых карт. Уточните привязку в клинике.', 'ambiguous_card');
        }
        const own = list.sort((a, b) => Number(minor(a)) - Number(minor(b)) || (b.online_access ?? 1) - (a.online_access ?? 1))[0];
        if (!own) continue;
        self.set(c.id, own);
        const children = list.filter((p) => p.id !== own.id && minor(p));
        if (children.length) kids.set(c.id, children);
      } catch (e) {
        if (fresh || this.deps.liveLogins) throw e; // Never turn an unavailable live clinic into a new patient.
        console.error(`patients lookup failed for clinic ${c.id}`, e);
      }
    }
    return { self, kids };
  }

  private kidIds(kids: Map<string, RawPatient[]>): Record<string, number[]> {
    return Object.fromEntries([...kids].map(([id, list]) => [id, list.map((p) => p.id)]));
  }

  /**
   * The children of a patient session, with their cards. A token from before families carries no list:
   * with `lookup` the children are found by phone in the patient's own clinics (a slow call on a live
   * clinic, so only for explicit actions); without it such a token simply has no children.
   */
  private async childrenOf(s: Session, lookup = false): Promise<{ c: ClinicRuntime; p: RawPatient }[]> {
    if (s.role !== 'patient') return [];
    const out = await this.phoneChildren(s, lookup);
    // Relatives added in the family mode, wherever their consent (or the clinic's confirmation) opened them.
    for (const m of await this.familyCards(s, true)) if (!out.some((k) => k.c.id === m.c.id && k.p.id === m.p.id)) out.push({ c: m.c, p: m.p });
    return out;
  }

  /** The cards of everyone in the patient's family mode, with whether each one is open to the patient. */
  private async familyCards(s: Session, onlyOpen: boolean): Promise<{ c: ClinicRuntime; p: RawPatient; row: FamilyRow; open: boolean }[]> {
    if (s.role !== 'patient') return [];
    const rows = await this.deps.family.byOwner(s.phone).catch((e) => {
      console.error('family unavailable', e);
      return [] as FamilyRow[];
    });
    const out: { c: ClinicRuntime; p: RawPatient; row: FamilyRow; open: boolean }[] = [];
    for (const row of rows) {
      for (const card of row.cards) {
        const c = this.deps.clinics.find((x) => x.id === card.clinic_id);
        if (!c) continue;
        let open = row.status === 'confirmed';
        if (row.status === 'clinic') open = (await this.deps.guardians.get(c.id, card.patient_id, s.phone))?.status === 'confirmed';
        if (onlyOpen && !open) continue;
        // The card as the family row copied it: no MyDoc call per relative.
        const p: RawPatient = { id: card.patient_id, branch_id: 0, fio: row.member_name, dob: row.birth_date, sex: row.sex, phone: row.member_phone, iin: row.member_iin };
        out.push({ c, p, row, open });
      }
    }
    return out;
  }

  private async phoneChildren(s: Session, lookup: boolean): Promise<{ c: ClinicRuntime; p: RawPatient }[]> {
    const out: { c: ClinicRuntime; p: RawPatient }[] = [];
    if (s.kids === undefined) {
      if (!lookup) return out;
      for (const [clinicId, list] of (await this.findFamily(s.phone, Object.keys(s.links))).kids) for (const p of list) out.push({ c: this.clinic(clinicId), p });
      return out;
    }
    for (const [clinicId, ids] of Object.entries(s.kids)) {
      const c = this.deps.clinics.find((x) => x.id === clinicId);
      if (!c) continue;
      for (const id of ids) {
        const [p] = await c.api.patients({ id });
        if (p && normPhone(p.phone) === s.phone) out.push({ c, p });
      }
    }
    return out;
  }

  private async childIn(s: Session, clinicId: string, childId: number) {
    const kid = (await this.childrenOf(s, true)).find((k) => k.c.id === clinicId && k.p.id === childId);
    if (!kid) throw new HttpError(404, 'Ребёнок не найден среди ваших карточек.', 'not_found');
    return kid;
  }

  private linksOf(cards: Map<string, RawPatient>): Record<string, number> {
    return Object.fromEntries([...cards].map(([id, p]) => [id, p.id]));
  }

  // ============ auth: patient ============

  async patientLogin(rawPhone: unknown, password: unknown) {
    const phone = this.phoneOrFail(rawPhone);
    if (this.deps.liveLogins && !this.deps.liveLogins.has(`patient:${phone}`)) throw new HttpError(401, 'Войдите по коду из WhatsApp.', 'code_required');
    const key = `patient:${phone}`;
    await this.checkLock(key);
    const acc = await this.deps.store.get(phone, 'patient');
    if (!acc || !(await verifyPassword(String(password ?? ''), acc.password_hash))) {
      await this.registerFail(key);
      throw new HttpError(401, 'Неверный номер или пароль.', 'bad_credentials');
    }
    const bound = this.deps.bindings?.get(`patient:${phone}`);
    if (bound) {
      await this.clearFails(key);
      return this.patientSession(phone, 'password');
    }
    const family = await this.findFamily(phone);
    if (!family.self.size) throw new HttpError(403, 'Карточка пациента с этим номером не найдена ни в одной клинике.', 'no_card');
    await this.clearFails(key);
    const name = [...family.self.values()][0].fio;
    return this.issue('patient', phone, name, this.linksOf(family.self), 'password', this.kidIds(family.kids));
  }

  /**
   * Issues a new password and sends it to WhatsApp. The answer is the same whether the number is known or not,
   * so the endpoint cannot be used to check who is a patient. In demo mode the password is returned for the demo.
   */
  async requestPatientPassword(rawPhone: unknown) {
    if (this.deps.liveLogins) throw new HttpError(403, 'Войдите по коду из WhatsApp.', 'code_required');
    const phone = this.phoneOrFail(rawPhone);
    await this.throttleSend(`pw:${phone}`);
    await this.hourlyCodes(phone);
    const cards = await this.findPatientCards(phone);
    const answer: { sent: boolean; channel: string; demoPassword?: string } = { sent: true, channel: this.deps.sender.channel };
    if (!cards.size) return answer;
    // Documented test logins must keep working for every reviewer: never rotate them.
    const documented = this.deps.demo ? this.deps.demoAccounts.find((a) => a.role === 'patient' && a.phone === phone) : undefined;
    if (documented) return { ...answer, demoPassword: documented.password };
    const password = randomPassword(8);
    await this.deps.store.put({ phone, role: 'patient', password_hash: await hashPassword(password), links: {}, display_name: [...cards.values()][0].fio });
    const delivered = await this.deps.sender.send(phone, `MyDoc: ваш пароль для входа в приложение — ${password}. Никому его не сообщайте.`);
    // Shown on screen only in demo mode and only when WhatsApp did not deliver it.
    if (this.deps.demo && !delivered) answer.demoPassword = password;
    else if (!delivered) throw new HttpError(503, 'Не удалось отправить сообщение в WhatsApp. Попробуйте позже.', 'delivery_failed');
    return answer;
  }

  // ============ auth: doctor ============

  private async staffAccount(phone: string, role: 'doctor' | 'manager') {
    if (this.deps.liveLogins && !this.deps.liveLogins.has(`${role}:${phone}`)) return null;
    const acc = await this.deps.store.get(phone, role);
    if (!acc) return null;
    const links = Object.fromEntries(Object.entries(acc.links).filter(([id]) => this.deps.clinics.some((c) => c.id === id)));
    return { ...acc, links };
  }

  async doctorLogin(rawPhone: unknown, password: unknown) {
    const phone = this.phoneOrFail(rawPhone);
    const key = `doctor:${phone}`;
    await this.checkLock(key);
    const acc = await this.staffAccount(phone, 'doctor');
    if (!acc || !(await verifyPassword(String(password ?? ''), acc.password_hash))) {
      await this.registerFail(key);
      throw new HttpError(401, 'Неверный номер или пароль.', 'bad_credentials');
    }
    if (!Object.keys(acc.links).length) throw new HttpError(403, 'У врача нет доступа ни к одной клинике.', 'no_access');
    await this.clearFails(key);
    return this.staffSession(acc, 'password');
  }

  async requestDoctorCode(rawPhone: unknown) {
    const phone = this.phoneOrFail(rawPhone);
    await this.throttleSend(`otp:${phone}`);
    await this.hourlyCodes(phone);
    const answer: { sent: boolean; channel: string; demoCode?: string } = { sent: true, channel: this.deps.sender.channel };
    const acc = await this.staffAccount(phone, 'doctor');
    if (!acc) return answer;
    const code = randomDigits(6);
    await this.deps.store.putOtp({ phone, code_hash: await sha256Hex(`${phone}:${code}:${this.deps.secret}`), expires_at: this.now + CODE_TTL_MS, attempts: 0 });
    const delivered = await this.deps.sender.send(phone, `MyDoc: код для входа — ${code}. Действует 5 минут.`);
    if (this.deps.demo && !delivered) answer.demoCode = code;
    else if (!delivered) throw new HttpError(503, 'Не удалось отправить код в WhatsApp. Попробуйте позже.', 'delivery_failed');
    return answer;
  }

  async verifyDoctorCode(rawPhone: unknown, rawCode: unknown) {
    const phone = this.phoneOrFail(rawPhone);
    await this.checkCode(phone, rawCode);
    const acc = await this.staffAccount(phone, 'doctor');
    if (!acc || !Object.keys(acc.links).length) throw new HttpError(403, 'У врача нет доступа ни к одной клинике.', 'no_access');
    return this.staffSession(acc, 'code');
  }

  // ============ auth: one sign-in for everyone ============

  private dummyHash: Promise<string> | null = null;

  /** "+7 700 000 00 01", "8 700 000 0001" or "kim@mydoc.demo". */
  private parseLogin(raw: unknown): { phone?: string; email?: string } {
    const s = String(raw ?? '').trim();
    if (s.includes('@')) {
      const email = s.toLowerCase();
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Проверьте адрес почты.', 'validation');
      return { email };
    }
    const phone = normPhone(s);
    if (!/^7\d{10}$/.test(phone)) throw new HttpError(400, 'Введите номер телефона (+7 XXX XXX XX XX) или почту.', 'validation');
    return { phone };
  }

  /** Doctor and owner accounts reachable with this login, the owner first. Clinics that are not connected are dropped. */
  private async staffByLogin(l: { phone?: string; email?: string }): Promise<Account[]> {
    const found: Account[] = [];
    if (l.email) found.push(...(await this.deps.store.byEmail(l.email)).filter((a) => a.role !== 'patient'));
    else for (const role of ['manager', 'doctor'] as const) {
      const a = await this.deps.store.get(l.phone!, role);
      if (a) found.push(a);
    }
    const rank = (r: Role) => (r === 'manager' ? 0 : 1);
    return found
      .filter((a) => !this.deps.liveLogins || this.deps.liveLogins.has(`${a.role}:${a.phone}`))
      .map((a) => ({ ...a, links: Object.fromEntries(Object.entries(a.links).filter(([id]) => this.deps.clinics.some((c) => c.id === id))) }))
      .sort((a, b) => rank(a.role) - rank(b.role));
  }

  private bindingError() {
    return new HttpError(403, 'Клиника не подтвердила привязку аккаунта. Обратитесь в регистратуру.', 'binding_mismatch');
  }

  private async staffSession(a: Account, how: 'password' | 'code' | 'switch') {
    if (!Object.keys(a.links).length) throw new HttpError(403, 'Нет доступа ни к одной клинике.', 'no_access');
    const bound = this.deps.bindings?.get(`${a.role}:${a.phone}`);
    if (bound) {
      const { clinicId, id } = bound;
      if ((a.role !== 'doctor' && a.role !== 'manager') || a.links[clinicId] !== id) throw this.bindingError();
      // Straight from MyDoc, bypassing the cache: a phone reassigned there closes the login at once.
      const users = await this.clinic(clinicId).api.users({ id }, true);
      const user = users.find(u => u.id === id && normPhone(u.username) === a.phone);
      if (!user) throw this.bindingError();
      // The name comes from MyDoc, never from the app's own records.
      return this.issue(a.role, a.phone, user.fullname, { [clinicId]: id }, how);
    }
    return this.issue(a.role, a.phone, a.display_name ?? (a.role === 'manager' ? 'Руководитель' : 'Врач'), a.links, how);
  }

  private async patientSession(phone: string, how: 'password' | 'code' | 'switch', staffRole?: 'doctor' | 'manager') {
    const bound = this.deps.bindings?.get(`patient:${phone}`);
    if (bound) {
      const { clinicId, id } = bound;
      const patients = await this.clinic(clinicId).api.patients({ id }, true);
      const own = patients.find(p => p.id === id && normPhone(p.phone) === phone);
      if (!own) throw this.bindingError();
      return this.issue('patient', phone, own.fio, { [clinicId]: id }, how, {}, staffRole);
    }
    const family = await this.findFamily(phone);
    if (!family.self.size) {
      // Registered in the app but not yet seen by a clinic: the first booking opens the card.
      const profile = await this.deps.profiles.get(phone);
      if (profile) return this.issue('patient', phone, profile.fio, {}, how, this.kidIds(family.kids), staffRole);
      throw new HttpError(403, 'Карточка пациента с этим номером не найдена ни в одной клинике.', 'no_card');
    }
    return this.issue('patient', phone, [...family.self.values()][0].fio, this.linksOf(family.self), how, this.kidIds(family.kids), staffRole);
  }

  /** «Вход в кабинет» (patient), «Я врач», «Руководитель»: the screen the person came from; none means «whoever it is». */
  private asRole(raw: unknown): Role | undefined {
    return raw === 'patient' || raw === 'doctor' || raw === 'manager' ? raw : undefined;
  }

  /** The staff role of this phone that has a clinic, for the patient session's way back. */
  private async staffRoleOf(phone: string): Promise<'doctor' | 'manager' | undefined> {
    const a = (await this.staffByLogin({ phone })).find((x) => Object.keys(x.links).length);
    return a?.role === 'doctor' || a?.role === 'manager' ? a.role : undefined;
  }

  /** A signed ticket for the registration form: the phone is proven, the person is not known yet. */
  private async registerTicket(phone: string, staffRole?: 'doctor' | 'manager') {
    const claim: { kind: string; phone: string; exp: number; staffRole?: string } = {
      kind: 'register',
      phone,
      exp: Math.floor(this.now / 1000) + REGISTER_TICKET_SEC,
      ...(staffRole ? { staffRole } : {}),
    };
    return { register: true as const, ticket: await signToken(claim, this.deps.secret), phone: maskPhone(phone) };
  }

  /**
   * One sign-in for patients, doctors and clinic owners: whose password matches decides the role.
   * Staff accounts go first (owner, then doctor), then the patient account of the phone.
   */
  async login(rawLogin: unknown, password: unknown, rawAs?: unknown) {
    const l = this.parseLogin(rawLogin);
    const as = this.asRole(rawAs);
    const key = `login:${l.email ?? l.phone}`;
    await this.checkLock(key);
    const pw = String(password ?? '');
    let candidates = await this.staffByLogin(l);
    if (l.phone) {
      const patient = await this.deps.store.get(l.phone, 'patient');
      if (patient && (!this.deps.liveLogins || this.deps.liveLogins.has(`patient:${patient.phone}`))) candidates.push(patient);
    }
    // Came from «Я врач» or «Вход в кабинет»: only that role's account counts.
    if (as) candidates = candidates.filter((a) => a.role === as);
    // Unknown logins cost one hash check too, so the answer time does not reveal who has an account.
    if (!candidates.length) await verifyPassword(pw, await (this.dummyHash ??= hashPassword(randomPassword(12))));
    for (const a of candidates) {
      if (!(await verifyPassword(pw, a.password_hash))) continue;
      await this.clearFails(key);
      // A patient password proves only the patient account: the way back to a staff role needs a code or a staff session.
      return a.role === 'patient' ? this.patientSession(a.phone, 'password', undefined) : this.staffSession(a, 'password');
    }
    await this.registerFail(key);
    throw new HttpError(401, 'Неверный логин или пароль.', 'bad_credentials');
  }

  /**
   * A one-time code in WhatsApp for any role. A phone number gets it even when nobody knows it yet: that is how a new
   * patient registers. An unknown e-mail gets the same answer and no code.
   */
  async requestCode(rawLogin: unknown, rawAs?: unknown) {
    const l = this.parseLogin(rawLogin);
    const as = this.asRole(rawAs);
    const staff = await this.staffByLogin(l);
    const answer: { sent: boolean; channel: string; demoCode?: string } = { sent: true, channel: this.deps.sender.channel };
    // «Я врач» with a number no clinic has as a doctor: in demo mode tell them at once; in live mode avoid staff enumeration.
    if ((as === 'doctor' || as === 'manager') && !staff.some((a) => a.role === as && Object.keys(a.links).length)) {
      if (!this.deps.demo) return answer;
      throw new HttpError(404, as === 'doctor' ? 'Этот номер не найден среди врачей клиник MyDoc. Пациенту нужен «Вход в кабинет».' : 'Этот номер не найден среди руководителей клиник MyDoc.', 'not_staff');
    }
    const phone = l.phone ?? staff[0]?.phone;
    if (!phone) return answer;
    await this.throttleSend(`otp:${phone}`);
    await this.hourlyCodes(phone);
    // In live mode look up cards only after the phone number has been verified.
    const known = !!this.deps.liveLogins || staff.length > 0 || (await this.findPatientCards(phone)).size > 0 || !!(await this.deps.profiles.get(phone));
    const code = randomDigits(6);
    await this.deps.store.putOtp({ phone, code_hash: await sha256Hex(`${phone}:${code}:${this.deps.secret}`), expires_at: this.now + CODE_TTL_MS, attempts: 0 });
    const delivered = await this.deps.sender.send(phone, `MyDoc: код для ${known ? 'входа' : 'регистрации'} — ${code}. Действует 5 минут. Никому его не сообщайте.`);
    if (this.deps.demo && !delivered) answer.demoCode = code;
    else if (!delivered) throw new HttpError(503, 'Не удалось отправить код в WhatsApp. Попробуйте позже.', 'delivery_failed');
    return answer;
  }

  private async hourlyCodes(phone: string) {
    const k = await this.limitKey(`otp-hour:${phone}`);
    const f = await this.deps.limits.get(k);
    const w = f && f.until > this.now ? f : { count: 0, until: this.now + 3_600_000 };
    if (w.count >= CODES_PER_HOUR) throw new HttpError(429, `Слишком много кодов на этот номер. Попробуйте через ${Math.ceil((w.until - this.now) / 60000)} мин.`, 'locked');
    await this.deps.limits.put(k, { count: w.count + 1, until: w.until });
  }

  /** Checks a WhatsApp code atomically; five wrong tries burn it. */
  private async checkCode(phone: string, rawCode: unknown) {
    const code = String(rawCode ?? '').replace(/\D/g, '');
    const otp = await this.deps.store.getOtp(phone);
    if (!otp || otp.expires_at < this.now) throw new HttpError(401, 'Код истёк. Запросите новый.', 'code_expired');
    if (otp.attempts >= 5) {
      await this.deps.store.updateOtp(otp, 'consume');
      throw new HttpError(429, 'Слишком много попыток. Запросите новый код.', 'locked');
    }
    const enc = new TextEncoder();
    const expected = await sha256Hex(`${phone}:${code}:${this.deps.secret}`);
    const valid = safeEqual(enc.encode(otp.code_hash), enc.encode(expected));
    const action = valid || otp.attempts + 1 >= 5 ? 'consume' : 'increment';
    if (!(await this.deps.store.updateOtp(otp, action))) {
      throw new HttpError(429, 'Слишком много одновременных попыток. Попробуйте ещё раз.', 'locked');
    }
    if (!valid) throw new HttpError(401, 'Неверный код.', 'bad_code');
  }

  /** The code proves the phone; the role is the most senior account of it (a doctor can switch to patient later). */
  async verifyCode(rawLogin: unknown, rawCode: unknown, rawAs?: unknown) {
    const l = this.parseLogin(rawLogin);
    const as = this.asRole(rawAs);
    const staff = await this.staffByLogin(l);
    const phone = l.phone ?? staff[0]?.phone;
    if (!phone) throw new HttpError(401, 'Код истёк. Запросите новый.', 'code_expired');
    await this.checkCode(phone, rawCode);
    const withAccess = staff.find((a) => Object.keys(a.links).length && (!as || a.role === as));
    if (as === 'doctor' || as === 'manager') {
      if (!withAccess) throw new HttpError(403, 'Этот номер не найден среди сотрудников клиник MyDoc.', 'not_staff');
      return this.staffSession(withAccess, 'code');
    }
    if (withAccess && !as) return this.staffSession(withAccess, 'code');
    // The code proves the phone, so a doctor who signs in as a patient may go back to the doctor's screens.
    const staffRole = await this.staffRoleOf(phone);
    if ((await this.findPatientCards(phone)).size || (await this.deps.profiles.get(phone))) return this.patientSession(phone, 'code', staffRole);
    // A phone nobody knows, now proven: the app asks who the person is and calls /auth/register with this ticket.
    return this.registerTicket(phone, staffRole);
  }

  /** Finishes a registration: the proven phone (ticket) plus who the person is. Answers with a patient session. */
  async register(input: { ticket: unknown; fio: unknown; birthDate: unknown; sex: unknown; iin: unknown; consent: unknown }) {
    const t = await verifyToken<{ kind: string; phone: string; exp: number; staffRole?: 'doctor' | 'manager' }>(String(input.ticket ?? ''), this.deps.secret, this.now);
    if (!t || t.kind !== 'register' || !t.phone) throw new HttpError(401, 'Подтверждение номера устарело. Запросите код ещё раз.', 'code_expired');
    const fio = cleanFio(input.fio);
    if (!fio) throw new HttpError(422, 'Укажите фамилию, имя и, если есть, отчество буквами.', 'validation');
    const birthDate = String(input.birthDate ?? '');
    const today = todayLocal(this.now);
    if (!isDate(birthDate) || birthDate > today || birthDate < '1900-01-01') throw new HttpError(422, 'Дата рождения в формате ДД.ММ.ГГГГ.', 'validation');
    if (input.sex !== 'male' && input.sex !== 'female') throw new HttpError(422, 'Укажите пол: в медицинской карте он обязателен.', 'validation');
    const iin = String(input.iin ?? '').replace(/\D/g, '');
    if (iin && !validIin(iin, birthDate)) throw new HttpError(422, 'ИИН не сходится с датой рождения или набран с ошибкой.', 'validation');
    if (input.consent !== true) throw new HttpError(422, 'Нужно согласие с политикой конфиденциальности.', 'validation');
    const row: ProfileRow = { phone: t.phone, fio, birth_date: birthDate, sex: input.sex === 'male' ? 1 : 0, iin: iin || null, consent_at: new Date(this.now).toISOString() };
    await this.deps.profiles.put(row);
    await this.audit({ role: 'patient', phone: t.phone, name: fio }, 'registered', null, null, { withIin: !!iin });
    return this.patientSession(t.phone, 'code', t.staffRole === 'doctor' || t.staffRole === 'manager' ? t.staffRole : undefined);
  }

  // ============ auth: clinic owner ============

  /** Owners and managers see the numbers of their clinics; they get no access to patient cards. */
  async managerLogin(rawPhone: unknown, password: unknown) {
    const phone = this.phoneOrFail(rawPhone);
    const key = `manager:${phone}`;
    await this.checkLock(key);
    const acc = await this.staffAccount(phone, 'manager');
    if (!acc || !(await verifyPassword(String(password ?? ''), acc.password_hash))) {
      await this.registerFail(key);
      throw new HttpError(401, 'Неверный номер или пароль.', 'bad_credentials');
    }
    if (!Object.keys(acc.links).length) throw new HttpError(403, 'Нет доступа ни к одной клинике.', 'no_access');
    await this.clearFails(key);
    return this.staffSession(acc, 'password');
  }

  /**
   * A doctor or an owner is a patient too, with the same phone. No card and no profile yet: the registration form,
   * and the patient session keeps the way back to the staff role.
   */
  async switchToPatient(s: Session) {
    if (s.role !== 'doctor' && s.role !== 'manager') throw new HttpError(403, 'Вы уже в режиме пациента.', 'forbidden');
    if ((await this.findPatientCards(s.phone)).size || (await this.deps.profiles.get(s.phone))) return this.patientSession(s.phone, 'switch', s.role);
    return this.registerTicket(s.phone, s.role);
  }

  /** Back from the patient screens to the doctor's or owner's, only for a session that came from that role or a code. */
  async switchToStaff(s: Session) {
    if (s.role !== 'patient' || !s.staffRole) throw new HttpError(403, 'Войдите как врач или руководитель через «Для сотрудников клиники».', 'forbidden');
    const acc = (await this.staffByLogin({ phone: s.phone })).find((a) => a.role === s.staffRole && Object.keys(a.links).length);
    if (!acc) throw new HttpError(403, 'Доступа сотрудника с этим номером больше нет.', 'no_access');
    return this.staffSession(acc, 'switch');
  }

  async me(s: Session) {
    if (s.role === 'guest') return { role: s.role, name: s.name, phone: '', clinics: [], canSwitchToPatient: false, canSwitchToStaff: null };
    // Every doctor and owner can be a patient: without a card the switch opens the registration form.
    const canSwitchToPatient = s.role === 'doctor' || s.role === 'manager';
    const canSwitchToStaff = s.role === 'patient' ? (s.staffRole ?? null) : null;
    return {
      role: s.role,
      name: s.name,
      phone: maskPhone(s.phone),
      clinics: Object.keys(s.links)
        .filter((id) => this.deps.clinics.some((c) => c.id === id))
        .map((id) => ({ id, name: this.clinic(id).name, mode: this.clinic(id).api.mode })),
      canSwitchToPatient,
      canSwitchToStaff,
    };
  }

  // ============ shared lookups ============

  /**
   * A patient's visit records in one clinic: MyDoc's own (status 1) and the protocols kept in the app because the
   * clinic's MyDoc could not store them (only live clinics have such rows). If the app's table is unreachable,
   * MyDoc's records still show.
   */
  private async seeings(c: ClinicRuntime, patientId: number): Promise<RawSeeing[]> {
    const [fromMyDoc, kept] = await Promise.all([
      c.api.patientSeeing({ patient_id: patientId }).then((list) => list.filter((v) => v.patient_id === patientId)),
      this.deps.protocols.byPatient(c.id, patientId).catch((e) => {
        console.error('kept protocols unavailable', e);
        return [] as ProtocolRow[];
      }),
    ]);
    return [...fromMyDoc, ...kept.map(keptToSeeing)];
  }

  private async dict(c: ClinicRuntime, branchIds: number[]): Promise<Dict> {
    const branches = new Map((await c.api.branches()).map((b) => [b.id, b]));
    const services = new Map<number, RawService>();
    const staff = new Map<number, string>();
    const photos = new Map<number, string | null>();
    for (const b of [...new Set(branchIds)]) {
      for (const s of await c.api.services({ branch_id: b })) services.set(s.id, s);
      for (const u of await c.api.users({ branch_id: b })) staff.set(u.id, u.fullname);
      // Photos come with the online-booking staff list; a doctor hidden from online booking simply has none.
      for (const m of await c.api.bookingStaff({ branch_id: b }).catch(() => [])) if (m.photo) photos.set(m.id, m.photo);
    }
    return { branches, services, staff, photos };
  }

  private canChange(j: RawJournal) {
    return j.rec_status === 1 && [1, 4, 5].includes(j.status) && j.timefrom * 1000 - this.now > this.deps.cancelMinHours * 3600 * 1000;
  }

  private toAppointment(c: ClinicRuntime, j: RawJournal, d: Dict, patient?: RawPatient): AppointmentDto {
    const active = j.rec_status === 1;
    const isPast = j.timeto * 1000 < this.now;
    const [status, label] = active ? (STATUS[j.status] ?? ['unknown', 'Статус уточняется']) : ['cancelled', 'Отменена'];
    // A visit that is over but still "waiting" was never marked by the clinic: the patient is not still expected.
    const statusLabel = active && isPast && [1, 4, 5].includes(j.status) ? 'Визит не отмечен' : label;
    const services = j.details
      .filter((x) => x.detail_status !== 0)
      .map((x) => ({ id: x.service_id, name: d.services.get(x.service_id)?.name ?? `Услуга №${x.service_id}`, price: Number(x.cost) || 0 }));
    const canChange = this.canChange(j);
    const today = todayLocal(this.now);
    return {
      id: j.id,
      clinicId: c.id,
      clinicName: c.name,
      branchId: j.branch_id,
      branchName: d.branches.get(j.branch_id)?.name ?? `Филиал №${j.branch_id}`,
      date: tsToLocalDate(j.timefrom),
      timeFrom: tsToLocalTime(j.timefrom),
      timeTo: tsToLocalTime(j.timeto),
      doctorId: j.master_id,
      doctorName: d.staff.get(j.master_id) ?? `Врач №${j.master_id}`,
      doctorPhoto: d.photos.get(j.master_id) ?? null,
      services,
      total: services.reduce((a, x) => a + x.price, 0),
      status,
      statusLabel,
      isPast,
      canChange,
      ...(patient ? { patient: { id: patient.id, fio: patient.fio, age: ageOn(patient.dob, today) } } : {}),
    };
  }

  private toVisit(c: ClinicRuntime, v: RawSeeing, d: Dict, journal: RawJournal[]): VisitDto {
    const j = v.token ? journal.find((x) => x.token && x.token === v.token) : undefined;
    const groups = [...v.details].sort((a, b) => a.group_num - b.group_num);
    const sections = groups.map((x) => ({ title: htmlToText(x.group_name), text: cleanText(x.data) })).filter((x) => x.text);
    const heading = protocolHeading(groups);
    return {
      id: v.id,
      clinicId: c.id,
      clinicName: c.name,
      demo: c.api.mode === 'demo',
      branchName: d.branches.get(v.branch_id)?.name ?? `Филиал №${v.branch_id}`,
      date: tsToLocalDate(j ? j.timefrom : v.create_date),
      doctorName: d.staff.get(v.user_id) ?? `Врач №${v.user_id}`,
      appointmentId: j?.id ?? null,
      services: j ? j.details.map((x) => d.services.get(x.service_id)?.name ?? `Услуга №${x.service_id}`) : heading ? [heading] : [],
      sections,
      inApp: !!v.keptInApp,
    };
  }

  // ============ catalogue & booking (patient) ============

  async patientClinics(s: Session) {
    return this.deps.clinics.map((c) => ({ id: c.id, name: c.name, mode: c.api.mode, hasCard: s.links[c.id] !== undefined }));
  }

  async branches(clinicId: string) {
    const c = this.clinic(clinicId);
    return (await c.api.branches()).map((b) => {
      const k = c.contacts?.[b.id];
      return {
        id: b.id,
        name: b.name,
        shortName: b.short_name ?? null,
        /** A fictional demo branch: its address and phone are made up. */
        demo: c.api.mode === 'demo',
        address: k?.address ?? null,
        phone: k?.phone ?? null,
        whatsapp: k?.whatsapp ?? null,
        hours: k?.hours ?? null,
        lat: k?.lat ?? null,
        lon: k?.lon ?? null,
      };
    });
  }

  /** Online-bookable services of a branch; with `doctorId`, only the ones this doctor provides. */
  async services(clinicId: string, branchId: number, doctorId?: number) {
    const c = this.clinic(clinicId);
    const r = await c.api.bookingServices({ branch_id: branchId, staff_id: doctorId });
    const cats = new Map(r.categories.map((x) => [x.id, x.name]));
    return r.services
      .filter((x) => x.status !== 0)
      .map((x) => ({
        id: x.id,
        name: x.name,
        categoryId: x.cat_id,
        categoryName: cats.get(x.cat_id) ?? 'Другое',
        price: x.cost,
        priceFrom: x.minCost,
        priceTo: x.maxCost,
        durationMin: Math.round(x.duration / 60),
        firstDate: x.first_date,
      }));
  }

  async doctors(clinicId: string, branchId: number, serviceId?: number) {
    const c = this.clinic(clinicId);
    const list = await c.api.bookingStaff({ branch_id: branchId, service_ids: serviceId ? String(serviceId) : undefined });
    return list.map((m) => ({
      id: m.id,
      name: m.fullname,
      position: m.position ?? '',
      photo: m.photo,
      rating: m.rating,
      reviewsCount: m.reviews_count,
      price: m.cost,
      durationMin: m.duration ? Math.round(m.duration / 60) : null,
    }));
  }

  async slots(clinicId: string, branchId: number, serviceId: number, doctorId: number, date?: string) {
    if (date && !isDate(date)) throw new HttpError(400, 'Дата в формате ГГГГ-ММ-ДД.', 'validation');
    const c = this.clinic(clinicId);
    const today = todayLocal(this.now);
    const availability = (datetime?: string) => c.api.availability({ branch_id: branchId, service_ids: String(serviceId), staff_id: doctorId, datetime });
    const [first, outages] = await Promise.all([availability(date), this.deps.outages.active([clinicId], today)]);
    const open = (day: string) => day >= today && !outages.some((o) => outageHits(o, clinicId, branchId, [serviceId], day));
    const availableDates = first.available_dates.filter(open);
    // For “nearest”, skip the repair window. An explicitly chosen day must never silently change.
    const r = !date && first.date && !open(first.date) && availableDates.length ? await availability(availableDates[0]) : first;
    let duration = r.min_duration ?? 0;
    if (!duration) {
      const svc = (await c.api.services({ branch_id: branchId, id: serviceId }))[0];
      duration = (svc?.duration ?? 30) * 60;
    }
    const day = r.date && open(r.date) ? r.date : null;
    const minStart = r.date === today ? nowLocalSec(this.now) + 15 * 60 : 0;
    const times = day ? startTimes(r.slots, duration, minStart) : [];
    // No time on a day the doctor still works = booked out: the app offers the waiting list there.
    let full = false;
    if (!times.length && day) {
      const nowTs = Math.floor(this.now / 1000);
      const shifts = await c.api.worktime({ doc_id: doctorId, day: localDayStartTs(day), branch_id: branchId }).catch(() => []);
      full = shifts.some((w) => (w.doc_id || w.user_id) === doctorId && w.time_to > nowTs + 15 * 60);
    }
    return {
      date: day ?? date ?? null,
      durationMin: Math.round(duration / 60),
      times,
      full,
      availableDates,
    };
  }

  private remember(key: string | null, value: unknown) {
    if (key) this.idem.set(key, { exp: this.now + 10 * 60 * 1000, value });
    for (const [k, v] of this.idem) if (v.exp < this.now) this.idem.delete(k);
  }

  private linkedDoctors(clinicId: string, doctorId: number) {
    return this.deps.doctorLinks.find((links) => links[clinicId] === doctorId) ?? { [clinicId]: doctorId };
  }

  private withBookingLock<T>(s: Session, clinicId: string, doctorId: number, write: () => Promise<T>, extra: string[] = []) {
    const ids = Object.entries(this.linkedDoctors(clinicId, doctorId)).map(([id, doc]) => `doctor:${id}:${doc}`);
    return this.deps.bookingLocks.run([`patient:${s.phone}:${this.deps.secret}`, ...ids, ...new Set(extra)], write);
  }

  /** A preview is read-only. Always repeat the check under the write lock, bypassing journal caches. */
  private async validateSlot(s: Session, proposal: Proposal, patientId: number | undefined, fresh: boolean) {
    const { clinic, doctorId, date, time, travelMin } = proposal;
    if (!isDate(date) || !isTime(time) || ![0, 15, 30].includes(travelMin ?? 0)) {
      throw new HttpError(400, 'Неверная дата или время.', 'validation');
    }
    const outages = await this.deps.outages.active([clinic.id], todayLocal(this.now));
    const outageOn = (day: string) => outages.find((o) => outageHits(o, clinic.id, proposal.branchId, proposal.serviceIds, day));
    const broken = outageOn(date);
    if (broken) {
      throw new HttpError(409, `${broken.equipment} в этом филиале не работает до ${toRuDate(broken.date_to)} включительно. Выберите другой день или филиал.`, 'outage');
    }
    const { patients, child, card } = await this.bookingPeople(s, proposal, patientId, fresh);
    await checkBooking(proposal, this.deps.clinics, patients, this.linkedDoctors(clinic.id, doctorId), this.now, fresh, (day) => !outageOn(day));
    return { patientId: patients[clinic.id], child, card, outages };
  }

  private async bookingPeople(s: Session, proposal: Proposal, patientId: number | undefined, fresh: boolean) {
    const { clinic } = proposal;
    let patients = s.links;
    let child: RawPatient | undefined;
    let card: RawPatient | undefined;
    if (patientId !== undefined && patientId !== s.links[clinic.id]) {
      const kids = await this.childrenOf(s, true);
      child = kids.find((k) => k.c.id === clinic.id && k.p.id === patientId)?.p;
      if (!child) throw new HttpError(404, 'Ребёнок не найден среди ваших карточек.', 'not_found');
      patients = { [clinic.id]: child.id };
      for (const k of kids) if (child.iin && k.p.iin === child.iin) patients[k.c.id] = k.p.id;
    } else {
      // Another device may already have opened a card since this session was issued.
      const missing = this.deps.clinics.filter((c) => s.links[c.id] === undefined).map((c) => c.id);
      if (missing.length) {
        const { self } = await this.findFamily(s.phone, missing, fresh);
        patients = { ...this.linksOf(self), ...s.links };
      }
      if (patients[clinic.id] === undefined) {
        const sources = await this.findFamily(s.phone, Object.keys(s.links));
        card = [...sources.self.values()][0];
        if (!card) {
          // Registered in the app with no card anywhere: the profile becomes the card in this clinic.
          const p = await this.deps.profiles.get(s.phone);
          if (p) card = { id: 0, branch_id: proposal.branchId, fio: p.fio, dob: p.birth_date, sex: p.sex, phone: s.phone, iin: p.iin };
        }
        if (!card) throw new HttpError(403, 'Карточка пациента не найдена.', 'no_card');
      }
    }
    return { patients, child, card };
  }

  private newSlot(clinicId: string, b: Booking): Proposal {
    return { clinic: this.clinic(clinicId), branchId: b.branchId, serviceIds: [b.serviceId], doctorId: b.doctorId, date: b.date, time: b.time, travelMin: b.travelMin };
  }

  private movedSlot(c: ClinicRuntime, j: RawJournal, b: Move): Proposal {
    return {
      clinic: c, branchId: j.branch_id, doctorId: b.doctorId ?? j.master_id, date: b.date, time: b.time,
      serviceIds: j.details.filter((x) => x.detail_status !== 0).map((x) => x.service_id), travelMin: b.travelMin, original: j,
    };
  }

  async previewBooking(s: Session, clinicId: string, b: Booking | (Move & { moveId: number })) {
    this.patientOnly(s);
    if ('moveId' in b) {
      const { c, j } = await this.ownAppointment(s, clinicId, b.moveId);
      await this.validateSlot(s, this.movedSlot(c, j, b), j.patient_id, false);
    } else {
      await this.validateSlot(s, this.newSlot(clinicId, b), b.patientId, false);
    }
    return { available: true };
  }

  /**
   * Books a visit. A patient without a card in this clinic is registered from their card in another clinic
   * (MyDoc matches by IIN, so no duplicate is created). A repeated request with the same Idempotency-Key
   * returns the first result instead of booking twice.
   */
  async book(s: Session, clinicId: string, b: Booking, idemKey: string | null) {
    this.patientOnly(s, 'Запись доступна в режиме пациента.');
    const key = idemKey ? `${s.phone}:${clinicId}:${idemKey}` : null;
    return this.withBookingLock(s, clinicId, b.doctorId, () => this.createBooking(s, clinicId, b, key));
  }

  private async createBooking(s: Session, clinicId: string, b: Booking, key: string | null) {
    const seen = key ? this.idem.get(key) : undefined;
    if (seen && seen.exp > this.now) return seen.value;
    const proposal = this.newSlot(clinicId, b);
    const c = proposal.clinic;
    const { child, card, patientId } = await this.validateSlot(s, proposal, b.patientId, true);
    const base = {
      branch_id: b.branchId,
      master_id: b.doctorId,
      service_ids: String(b.serviceId),
      day: b.date,
      time_from: b.time,
      country_id: c.countryId,
      source: c.sourceId ?? pickSource(await c.api.patientSources()),
    };
    const body =
      patientId !== undefined
        ? { ...base, cl_id: patientId }
        : {
            ...base,
            cl_name: card!.fio,
            cl_dob: card!.dob ? toRuDate(card!.dob) : '',
            cl_sex: String(card!.sex ?? ''),
            cl_phone: s.phone,
            cl_resident: card!.iin ? 1 : 0,
            ...(card!.iin ? { cl_iin: card!.iin } : {}),
            cl_need_update: 0,
          };
    const created = await c.api.createAppointment(body);
    this.chats.forget(clinicId, created.patient_id);
    await this.audit(s, 'appointment_booked', clinicId, created.patient_id, { appointmentId: created.id, doctorId: b.doctorId, date: b.date, time: b.time });
    const links = child ? s.links : { ...s.links, [clinicId]: created.patient_id };
    const [j] = await c.api.journal({ id: created.id });
    const d = await this.dict(c, [b.branchId]);
    const appointment = j
      ? this.toAppointment(c, j, d, child)
      : {
          id: created.id,
          clinicId,
          clinicName: c.name,
          branchId: b.branchId,
          branchName: d.branches.get(b.branchId)?.name ?? '',
          date: created.day,
          timeFrom: created.time_from,
          timeTo: created.time_to,
          doctorId: created.master_id,
          doctorName: d.staff.get(created.master_id) ?? '',
          doctorPhoto: d.photos.get(created.master_id) ?? null,
          services: [{ id: b.serviceId, name: d.services.get(b.serviceId)?.name ?? '', price: created.total_cost }],
          total: created.total_cost,
          status: 'waiting',
          statusLabel: STATUS[1][1],
          isPast: false,
          canChange: true,
        };
    const result = {
      appointment,
      // A new card in this clinic, or a child booked from a token without the children list: a fresh session.
      session:
        (!child && s.links[clinicId] === undefined) || (child && s.kids === undefined)
          ? await this.issue('patient', s.phone, s.name, links, undefined, s.kids ?? this.kidIds((await this.findFamily(s.phone, Object.keys(s.links))).kids))
          : null,
    };
    this.remember(key, result);
    await this.dropWaits(s.phone, clinicId, b.doctorId, b.date);
    return result;
  }

  /** Only demo cards can receive generated values. Live clinics have no lab feed yet. */
  private cardLabs(c: ClinicRuntime, patientId: number, today: string) {
    return c.api.mode === 'demo' ? labsFor(c.id, c.name, patientId, today) : [];
  }

  async patientLabs(s: Session) {
    if (s.role === 'guest') return [];
    this.patientOnly(s);
    const today = todayLocal(this.now);
    return Object.entries(s.links)
      .flatMap(([clinicId, patientId]) => {
        const c = this.deps.clinics.find((x) => x.id === clinicId);
        return c ? this.cardLabs(c, patientId, today) : [];
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }

  /** Contracts and consents: no such method in MyDoc API v1.1 either, a stub answers (see stubs.ts). */
  async patientDocuments(s: Session) {
    if (s.role === 'guest') return [];
    this.patientOnly(s);
    const today = todayLocal(this.now);
    return Object.entries(s.links).flatMap(([clinicId, patientId]) => {
      const c = this.deps.clinics.find((x) => x.id === clinicId);
      return c?.api.mode === 'demo' ? documentsFor(c.id, c.name, patientId, today) : [];
    });
  }

  async patientAppointments(s: Session, scope: 'upcoming' | 'past') {
    if (s.role === 'guest') return [];
    if (s.role !== 'patient') throw new HttpError(403, 'Доступно в режиме пациента.', 'forbidden');
    const out: AppointmentDto[] = [];
    for (const [clinicId, patientId] of Object.entries(s.links)) {
      const c = this.deps.clinics.find((x) => x.id === clinicId);
      if (!c) continue;
      const journal = (await c.api.journal({ patient_id: patientId })).filter((j) => j.patient_id === patientId);
      const d = await this.dict(c, journal.map((j) => j.branch_id));
      out.push(...journal.map((j) => this.toAppointment(c, j, d)));
    }
    // The children's visits too, each marked with the child it is for.
    for (const { c, p } of await this.childrenOf(s)) {
      const journal = (await c.api.journal({ patient_id: p.id })).filter((j) => j.patient_id === p.id);
      const d = await this.dict(c, journal.map((j) => j.branch_id));
      out.push(...journal.map((j) => this.toAppointment(c, j, d, p)));
    }
    // Keep delayed visits visible past the original end time. Share settings reads across family visits.
    const today = todayLocal(this.now);
    const lines = new Map<string, ReturnType<QueueStore['read']>>();
    await Promise.all(out.map(async a => {
      if (!['waiting', 'confirmed', 'prepaid'].includes(a.status) || a.date < today) return;
      if (a.date !== today) {
        if (this.clinic(a.clinicId).api.mode !== 'demo' || a.date > addDays(today, 7)) return;
        a.queuePreview = true;
      }
      const scope = queueScope({ clinic: a.clinicId, branch: a.branchId, doctor: a.doctorId, date: a.date });
      if (!lines.has(scope)) lines.set(scope, this.deps.queue.read(scope).catch(() => []));
      const rows = await lines.get(scope)!;
      const delay = rows.find(r => r.state === 'settings')?.delay;
      const mark = rows.find(r => r.slot === a.id + ':' + (localDayStartTs(a.date) + hhmmToSec(a.timeFrom)));
      if (mark?.state === 'done') return;
      if (delay) a.delayMinutes = delay;
      const end = localDayStartTs(a.date) + hhmmToSec(a.timeTo) + (delay ?? 0) * 60;
      if (a.isPast && (mark?.state === 'here' || end * 1000 >= this.now)) {
        a.isPast = false;
        a.statusLabel = Object.values(STATUS).find(([status]) => status === a.status)?.[1] ?? a.statusLabel;
      }
    }));
    const upcoming = (a: AppointmentDto) => !a.isPast && a.status !== 'cancelled';
    if (scope === 'upcoming') {
      const list = out.filter(upcoming).sort((a, b) => (a.date + a.timeFrom).localeCompare(b.date + b.timeFrom));
      const outages = await this.deps.outages.active([...new Set(list.map((a) => a.clinicId))], todayLocal(this.now)).catch((e) => {
        console.error('outages unavailable', e);
        return [] as OutageRow[];
      });
      for (const a of list) {
        const o = outages.find((x) => outageHits(x, a.clinicId, a.branchId, a.services.map((v) => v.id), a.date));
        if (o) a.outage = { equipment: o.equipment, reason: o.reason, dateTo: o.date_to, phone: this.deps.clinics.find((c) => c.id === a.clinicId)?.contacts?.[a.branchId]?.phone ?? null };
      }
      return list;
    }
    const past = out.filter((a) => !upcoming(a)).sort((a, b) => (b.date + b.timeFrom).localeCompare(a.date + a.timeFrom));
    const oldest = addDays(todayLocal(this.now), -REVIEW_WINDOW_DAYS);
    for (const clinicId of new Set(past.map((a) => a.clinicId))) {
      const mine = past.filter((a) => a.clinicId === clinicId && a.status === 'arrived');
      const rows = await this.deps.reviews.byAppointments(clinicId, mine.map((a) => a.id));
      for (const a of mine) {
        const r = rows.find((x) => x.appointment_id === a.id);
        a.review = r ? { rating: r.rating, tags: r.tags, comment: r.comment } : null;
        a.canReview = a.date >= oldest;
      }
    }
    return past;
  }

  // ============ reviews ============

  /** A patient rates a visit that took place in the last 30 days. Rating it again replaces the review. */
  async reviewVisit(s: Session, clinicId: string, appointmentId: number, input: { rating: unknown; tags: unknown; comment: unknown }) {
    const { c, j } = await this.ownAppointment(s, clinicId, appointmentId);
    if (!(j.rec_status === 1 && j.status === 2 && j.timeto * 1000 < this.now)) {
      throw new HttpError(409, 'Оценить можно только состоявшийся приём.', 'not_reviewable');
    }
    if (tsToLocalDate(j.timefrom) < addDays(todayLocal(this.now), -REVIEW_WINDOW_DAYS)) {
      throw new HttpError(409, `Оценить приём можно в течение ${REVIEW_WINDOW_DAYS} дней.`, 'review_window');
    }
    const rating = Number(input.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new HttpError(400, 'Оценка — от 1 до 5 звёзд.', 'validation');
    const tags = Array.isArray(input.tags) ? [...new Set(input.tags.map((t) => String(t)))] : [];
    if (tags.length > 5 || tags.some((t) => !REVIEW_TAGS.includes(t))) throw new HttpError(400, 'Неизвестная метка отзыва.', 'validation');
    // Control characters out, length capped: the owner reads these comments as plain text.
    const comment = String(input.comment ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim();
    if (comment.length > 500) throw new HttpError(400, 'Комментарий — до 500 символов.', 'validation');
    const d = await this.dict(c, [j.branch_id]);
    await this.deps.reviews.put({
      clinic_id: c.id,
      appointment_id: j.id,
      doctor_id: j.master_id,
      doctor_name: d.staff.get(j.master_id) ?? `Врач №${j.master_id}`,
      rating,
      tags,
      comment,
      author_hash: await sha256Hex(`review:${s.phone}:${this.deps.secret}`),
      created_at: new Date(this.now).toISOString(),
    });
    return { rating, tags, comment };
  }

  private async ownAppointment(s: Session, clinicId: string, id: number, fresh = false): Promise<{ c: ClinicRuntime; j: RawJournal }> {
    this.patientOnly(s);
    const c = this.clinic(clinicId);
    const [j] = await c.api.journal({ id }, fresh);
    const mine = !!j && s.links[clinicId] !== undefined && j.patient_id === s.links[clinicId];
    const childs = !!j && !mine && (await this.childrenOf(s, true)).some((k) => k.c.id === clinicId && k.p.id === j.patient_id);
    if (!j || !(mine || childs)) throw new HttpError(404, 'Запись не найдена.', 'not_found');
    return { c, j };
  }

  // The patient supplies only an appointment id. Resolve all queue dimensions from the clinic.
  async patientQueue(s: Session, clinicId: string, id: number, input?: Record<string, unknown>) {
    this.patientOnly(s);
    const read = async () => {
      const { c, j } = await this.ownAppointment(s, clinicId, id, !!input);
      if (j.id !== id || !eligible(j)) throw new HttpError(409, 'Запись больше не в очереди.', 'queue_closed');
      const k = { clinic: c.id, doctor: j.master_id, branch: j.branch_id, date: tsToLocalDate(j.timefrom) };
      const preview = checkQueueDate(k.date, this.now, c.api.mode === 'demo');
      const [journal, marks] = await Promise.all([
        c.api.journal({ master_id: k.doctor, day: k.date, branch_id: k.branch }, !!input),
        this.deps.queue.read(queueScope(k)),
      ]);
      if (!journal.some(x => x.id === id && x.patient_id === j.patient_id && x.timefrom === j.timefrom)) {
        throw new HttpError(409, 'Данные записи изменились. Обновите расписание.', 'queue_changed');
      }
      const view = patientView(line(k, journal, marks), id, this.now, preview);
      if (!input) return view;
      if (view.state === 'done' || (!preview && this.now > (j.timeto + view.delay * 60) * 1000)) {
        throw new HttpError(409, 'Время регистрации прошло.', 'queue_closed');
      }
      // Already here or already invited in: a second scan changes nothing. Someone marked as not come may still arrive.
      if (view.state === 'here' || view.state === 'called') return view;
      const key = await this.limitKey('arrival:' + s.phone);
      const attempt = await this.deps.limits.get(key);
      if (attempt && attempt.until > this.now && attempt.count >= 5) {
        throw new HttpError(429, 'Слишком много попыток. Попробуйте через 5 минут.', 'locked');
      }
      if (!await matchesCode(k, input.code, this.now, this.deps.secret)) {
        const count = attempt && attempt.until > this.now ? attempt.count + 1 : 1;
        await this.deps.limits.put(key, { count, until: this.now + 300_000 });
        throw new HttpError(422, 'Код не подходит или устарел. Проверьте филиал и обновите код.', 'queue_code');
      }
      await this.deps.limits.delete(key);
      await this.deps.queue.save(queueRow(k, 'here', j));
      return { ...view, state: 'here' };
    };
    return input ? this.deps.bookingLocks.run([`visit:${clinicId}:${id}`, 'arrival:' + await this.limitKey(s.phone)], read) : read();
  }

  async doctorQueue(s: Session, clinicId: string, branch: number, date: string, input?: Record<string, unknown>) {
    const { c, userId } = this.doctorIn(s, clinicId);
    const preview = checkQueueDate(date, this.now, c.api.mode === 'demo');
    if (!(await c.api.users({ branch_id: branch })).some(u => u.id === userId)) {
      throw new HttpError(403, 'У вас нет доступа к этому филиалу.', 'forbidden');
    }
    const k: QueueKey = { clinic: clinicId, branch, date, doctor: userId };
    const store = this.deps.queue;
    const load = async (fresh: boolean) => {
      const [journal, marks] = await Promise.all([
        c.api.journal({ master_id: userId, branch_id: branch, day: date }, fresh),
        store.read(queueScope(k)),
      ]);
      return line(k, journal, marks);
    };
    if (!input) {
      const { visits, room, delay } = await load(false);
      return { room, delay, preview, visits: visits.map(({ j, state }) => ({ id: j.id, state })) };
    }
    if (input.action === 'qr') return branchCode(k, this.now, this.deps.secret);
    if (input.action === 'settings') {
      const { delay, room } = input;
      if (typeof delay !== 'number' || ![0, 5, 10, 15, 20, 30, 45, 60].includes(delay) ||
        typeof room !== 'string' || !/^[0-9A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі .-]{0,12}$/.test(room)) {
        throw new HttpError(422, 'Проверьте задержку и номер кабинета.', 'validation');
      }
      await store.save({ ...queueRow(k, 'settings'), delay, room: room.trim() });
      return { ok: true };
    }
    const id = input.appointmentId;
    // finish: out of the queue; call: «Пригласить в кабинет»; skip: did not come when called. None touches MyDoc.
    const next = ({ finish: 'done', call: 'called', skip: 'skipped' } as const)[String(input.action) as 'finish' | 'call' | 'skip'];
    if (!next || typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) {
      throw new HttpError(422, 'Проверьте данные приёма.', 'validation');
    }
    return this.deps.bookingLocks.run([`visit:${clinicId}:${id}`], async () => {
      const { visits } = await load(true);
      const visit = visits.find(v => v.j.id === id);
      if (!visit) throw new HttpError(404, 'Запись не найдена.', 'not_found');
      if (visit.state === 'done') {
        if (next === 'done') return { ok: true };
        throw new HttpError(409, 'Приём уже завершён.', 'queue_closed');
      }
      if (visit.state !== next) await store.save(queueRow(k, next, visit.j));
      return { ok: true };
    });
  }

  async cancelByPatient(s: Session, clinicId: string, id: number) {
    this.patientOnly(s);
    return this.deps.bookingLocks.run([`visit:${clinicId}:${id}`], () => this.cancelOwned(s, clinicId, id));
  }

  private async cancelOwned(s: Session, clinicId: string, id: number) {
    const { c, j } = await this.ownAppointment(s, clinicId, id, true);
    if (!this.canChange(j)) {
      throw new HttpError(409, `Отменить запись можно не позднее чем за ${this.deps.cancelMinHours} ч до приёма. Позвоните в клинику.`, 'too_late');
    }
    await c.api.cancelAppointment(id, { branch_id: j.branch_id, comment: 'Отменено пациентом в мобильном приложении' });
    await this.audit(s, 'appointment_cancelled', clinicId, j.patient_id, { appointmentId: id });
    const closed = await this.deps.outages.active([c.id], todayLocal(this.now)).then((rows) => incidents(c, j, rows).length > 0).catch(() => true);
    const waitlistNotified = closed ? 0 : await this.notifyWaitlist(c, j, s.phone);
    return { id, status: 'cancelled', waitlistNotified };
  }

  async moveByPatient(s: Session, clinicId: string, id: number, b: Move) {
    if (!isDate(b.date) || !isTime(b.time)) throw new HttpError(400, 'Неверная дата или время.', 'validation');
    this.patientOnly(s);
    const doctorId = b.doctorId ?? (await this.ownAppointment(s, clinicId, id)).j.master_id;
    return this.withBookingLock(s, clinicId, doctorId, () => this.moveBooking(s, clinicId, id, { ...b, doctorId }), [`visit:${clinicId}:${id}`]);
  }

  private async moveBooking(s: Session, clinicId: string, id: number, b: Move) {
    const { c, j } = await this.ownAppointment(s, clinicId, id, true);
    const d = await this.dict(c, [j.branch_id]);
    if (!this.toAppointment(c, j, d).canChange) {
      throw new HttpError(409, `Перенести запись можно не позднее чем за ${this.deps.cancelMinHours} ч до приёма.`, 'too_late');
    }
    const proposal = this.movedSlot(c, j, b);
    const { outages } = await this.validateSlot(s, proposal, j.patient_id, true);
    const result = await c.api.moveAppointment(id, {
      day: b.date,
      time_from: b.time,
      master_id: proposal.doctorId,
      service_ids: proposal.serviceIds.join(','),
    });
    const [moved] = await c.api.journal({ id }, true);
    await this.recordMove(s, c, j, proposal, outages, id, moved ? visitValue(moved) : result.total_cost);
    return this.toAppointment(c, moved ?? j, d);
  }

  private async recordMove(s: Session, c: ClinicRuntime, j: RawJournal, target: Proposal, outages: OutageRow[], replacementId: number, amount: number | null) {
    const outageIds = incidents(c, j, outages);
    this.chats.forget(c.id, j.patient_id);
    await this.audit(s, 'appointment_moved', c.id, j.patient_id, {
      appointmentId: j.id, replacementId, date: target.date, time: target.time, outageIds, amount,
    });
    if (!outageIds.length) await this.notifyWaitlist(c, j, s.phone);
    await this.dropWaits(s.phone, c.id, target.doctorId, target.date);
  }

  private async interruptedVisit(s: Session, clinicId: string, id: number) {
    const { c, j } = await this.ownAppointment(s, clinicId, id, true);
    if (!this.canChange(j)) throw new HttpError(409, 'Перенос недоступен. Свяжитесь с клиникой.', 'too_late');
    const outages = await this.deps.outages.active([clinicId], todayLocal(this.now));
    const affected = incidents(c, j, outages);
    if (!affected.length) throw changed();
    // The signed choice cannot be replayed for another account, visit or incident.
    const secret = JSON.stringify([this.deps.secret, 'outage-transfer', s.phone, clinicId, id, j.patient_id,
      j.timefrom, j.branch_id, j.master_id, j.status, servicesOf(j), affected.sort()]);
    return { c, j, outages, secret };
  }

  async alternativesFor(s: Session, clinicId: string, id: number) {
    const ctx = await this.interruptedVisit(s, clinicId, id);
    const { c, j } = ctx;
    const current = this.movedSlot(c, j, { date: tsToLocalDate(j.timefrom), time: tsToLocalTime(j.timefrom) });
    const { patients } = await this.bookingPeople(s, current, j.patient_id, false);
    return alternatives({ ...ctx, now: this.now, clinics: this.deps.clinics, patients, linked: (doc) => this.linkedDoctors(c.id, doc) });
  }

  async transfer(s: Session, clinicId: string, id: number, token: string) {
    const initial = await this.interruptedVisit(s, clinicId, id);
    const choice = await verifyToken<Choice>(token, initial.secret, this.now);
    if (!choice) throw changed();
    const { branchId, doctorId, date, time, serviceIds } = choice;
    const locks = [`visit:${clinicId}:${id}`, `outage:${clinicId}:${branchId}`, `outage:${clinicId}:${initial.j.branch_id}`];
    return this.withBookingLock(s, clinicId, doctorId, async () => {
      const { c, j, outages, secret } = await this.interruptedVisit(s, clinicId, id);
      if (initial.secret !== secret || choice.exp * 1000 <= this.now) throw changed();
      if (outages.some((o) => outageHits(o, clinicId, branchId, serviceIds, date))) throw changed();
      await confirmServices(c, j, choice);
      const proposal = { clinic: c, original: j, doctorId, branchId, serviceIds, date, time, travelMin: 15 };
      const { patients } = await this.bookingPeople(s, proposal, j.patient_id, true);
      const slots = await c.api.availability({ branch_id: branchId, service_ids: serviceIds.join(), staff_id: doctorId, datetime: date }, true);
      await checkBooking(proposal, this.deps.clinics, patients, this.linkedDoctors(c.id, doctorId), this.now, true, () => true, { slots, confirm: true });
      if (branchId === j.branch_id) {
        const result = await c.api.moveAppointment(id, { day: date, time_from: time, master_id: doctorId, service_ids: serviceIds.join() });
        if (result.id !== id || result.patient_id !== j.patient_id || result.day !== date || result.master_id !== doctorId ||
            result.time_from.slice(0, 5) !== time) throw new HttpError(409, 'Проверьте результат переноса в клинике.', 'transfer_uncertain');
        await this.recordMove(s, c, j, proposal, outages, id, result.total_cost);
        return { id };
      }
      const replacement = await replaceBranch(c, j, choice, c.sourceId ?? pickSource(await c.api.patientSources()));
      await this.recordMove(s, c, j, proposal, outages, replacement.id, visitValue(replacement));
      return { id: replacement.id };
    }, locks);
  }

  async patientVisits(s: Session) {
    if (s.role === 'guest') return [];
    if (s.role !== 'patient') throw new HttpError(403, 'Доступно в режиме пациента.', 'forbidden');
    const out: VisitDto[] = [];
    for (const [clinicId, patientId] of Object.entries(s.links)) {
      const c = this.deps.clinics.find((x) => x.id === clinicId);
      if (!c) continue;
      const visits = await this.seeings(c, patientId);
      if (!visits.length) continue;
      const journal = await c.api.journal({ patient_id: patientId });
      const d = await this.dict(c, [...visits.map((v) => v.branch_id), ...journal.map((j) => j.branch_id)]);
      out.push(...visits.map((v) => this.toVisit(c, v, d, journal)));
    }
    return out.sort((a, b) => b.date.localeCompare(a.date));
  }

  // ============ repeat visits (patient) ============

  /** The service to offer for a repeat visit: a "Повторный …" one of this doctor, else the service of the first visit. */
  private async followUpService(c: ClinicRuntime, branchId: number, doctorId: number, source?: RawJournal) {
    const list = await this.services(c.id, branchId, doctorId);
    const repeat = list.find((x) => /повторн/i.test(x.name));
    const original = source ? list.find((x) => source.details.some((d) => d.service_id === x.id)) : undefined;
    return repeat ?? original ?? list[0] ?? null;
  }

  /** Free start times on `date` or, when that day is full, on the nearest later day with time. */
  private async timesFrom(c: ClinicRuntime, branchId: number, serviceId: number, doctorId: number, date: string) {
    const first = await this.slots(c.id, branchId, serviceId, doctorId, date);
    if (first.date === date && first.times.length) return { date, times: first.times };
    const next = first.availableDates.find((x) => x > date);
    if (!next) return { date, times: [] as string[] };
    const r = await this.slots(c.id, branchId, serviceId, doctorId, next);
    return { date: next, times: r.times };
  }

  /**
   * Repeat visits recommended in protocols ("Повторный приём: dd.mm.yyyy") that the patient has not booked yet.
   * Each comes with free times of that day, so the app books it in one tap.
   */
  async patientFollowUps(s: Session) {
    if (s.role === 'guest') return [];
    if (s.role !== 'patient') throw new HttpError(403, 'Доступно в режиме пациента.', 'forbidden');
    const today = todayLocal(this.now);
    const out = [];
    for (const [clinicId, patientId] of Object.entries(s.links)) {
      const c = this.deps.clinics.find((x) => x.id === clinicId);
      if (!c) continue;
      const visits = await this.seeings(c, patientId);
      // The newest recommendation of each doctor; very old ones are not worth a reminder.
      const latest = new Map<number, { v: RawSeeing; date: string }>();
      for (const v of [...visits].sort((a, b) => b.create_date - a.create_date)) {
        const date = nextVisitDate(v);
        if (date && date >= addDays(today, -30) && !latest.has(v.user_id)) latest.set(v.user_id, { v, date });
      }
      if (!latest.size) continue;
      const journal = (await c.api.journal({ patient_id: patientId })).filter((j) => j.patient_id === patientId);
      const d = await this.dict(c, [...[...latest.values()].map((x) => x.v.branch_id), ...journal.map((j) => j.branch_id)]);
      for (const { v, date } of latest.values()) {
        const source = v.token ? journal.find((j) => j.token === v.token) : undefined;
        const visitDate = source ? tsToLocalDate(source.timefrom) : tsToLocalDate(v.create_date);
        const booked = journal.some((j) => j.master_id === v.user_id && j.rec_status === 1 && j.status !== 3 && tsToLocalDate(j.timefrom) > visitDate);
        if (booked) continue;
        const branchId = source?.branch_id ?? v.branch_id;
        const service = await this.followUpService(c, branchId, v.user_id, source);
        if (!service) continue;
        const doctor = (await this.doctors(c.id, branchId)).find((x) => x.id === v.user_id);
        const slot = await this.timesFrom(c, branchId, service.id, v.user_id, date < today ? today : date).catch(() => ({ date, times: [] as string[] }));
        out.push({
          id: `${c.id}:${v.id}`,
          clinicId: c.id,
          clinicName: c.name,
          branchId,
          branchName: d.branches.get(branchId)?.name ?? '',
          doctorId: v.user_id,
          doctorName: doctor?.name ?? d.staff.get(v.user_id) ?? `Врач №${v.user_id}`,
          doctorPosition: doctor?.position ?? '',
          doctorPhoto: doctor?.photo ?? null,
          serviceId: service.id,
          serviceName: service.name,
          price: service.price,
          durationMin: service.durationMin,
          visitDate,
          recommendedDate: date,
          overdue: date < today,
          slotDate: slot.date,
          times: slot.times.slice(0, 4),
        });
      }
    }
    return out.sort((a, b) => a.recommendedDate.localeCompare(b.recommendedDate));
  }

  // ============ waiting list (patient) ============

  private purgedOn = '';

  private async waitViews(entries: WaitEntry[]) {
    const doctors = new Map<string, Awaited<ReturnType<Gateway['doctors']>>>();
    const services = new Map<string, Awaited<ReturnType<Gateway['services']>>>();
    const out = [];
    for (const e of entries) {
      const c = this.deps.clinics.find((x) => x.id === e.clinic_id);
      if (!c) continue;
      const bk = `${c.id}:${e.branch_id}`;
      if (!doctors.has(bk)) doctors.set(bk, await this.doctors(c.id, e.branch_id).catch(() => []));
      const sk = `${bk}:${e.doctor_id}`;
      if (!services.has(sk)) services.set(sk, await this.services(c.id, e.branch_id, e.doctor_id).catch(() => []));
      const doc = doctors.get(bk)!.find((x) => x.id === e.doctor_id);
      const svc = services.get(sk)!.find((x) => x.id === e.service_id);
      let times: string[] = [];
      try {
        const r = await this.slots(c.id, e.branch_id, e.service_id, e.doctor_id, e.date);
        if (r.date === e.date) times = r.times;
      } catch {
        // The doctor or the service may be gone from online booking: the request just keeps waiting.
      }
      out.push({
        id: e.id,
        clinicId: c.id,
        clinicName: c.name,
        branchId: e.branch_id,
        doctorId: e.doctor_id,
        doctorName: doc?.name ?? `Врач №${e.doctor_id}`,
        doctorPosition: doc?.position ?? '',
        doctorPhoto: doc?.photo ?? null,
        serviceId: e.service_id,
        serviceName: svc?.name ?? `Услуга №${e.service_id}`,
        price: svc?.price ?? null,
        durationMin: svc?.durationMin ?? null,
        date: e.date,
        status: times.length ? 'offered' : 'waiting',
        times: times.slice(0, 6),
        createdAt: e.created_at,
      });
    }
    return out;
  }

  async myWaitlist(s: Session) {
    if (s.role === 'guest') return [];
    if (s.role !== 'patient') throw new HttpError(403, 'Доступно в режиме пациента.', 'forbidden');
    const today = todayLocal(this.now);
    if (this.purgedOn !== today) {
      await this.deps.waitlist.purgeBefore(today).catch((e) => console.error('waitlist purge failed', e));
      this.purgedOn = today;
    }
    const mine = (await this.deps.waitlist.byPhone(s.phone)).filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));
    return this.waitViews(mine);
  }

  /** "Tell me when time frees up": the doctor's day is full, the patient waits for a cancellation. */
  async joinWaitlist(s: Session, b: { clinicId: string; branchId: number; doctorId: number; serviceId: number; date: string }) {
    this.patientOnly(s);
    const today = todayLocal(this.now);
    if (!isDate(b.date) || b.date < today || b.date > addDays(today, WAIT_HORIZON_DAYS)) {
      throw new HttpError(400, `Выберите день в ближайшие ${WAIT_HORIZON_DAYS} дней.`, 'validation');
    }
    const c = this.clinic(b.clinicId);
    if (!(await this.services(c.id, b.branchId, b.doctorId)).some((x) => x.id === b.serviceId)) {
      throw new HttpError(409, 'Врач не принимает по этой услуге в выбранном филиале.', 'conflict');
    }
    const mine = (await this.deps.waitlist.byPhone(s.phone)).filter((e) => e.date >= today);
    const same = mine.find((e) => e.clinic_id === c.id && e.doctor_id === b.doctorId && e.service_id === b.serviceId && e.date === b.date);
    if (!same && mine.length >= MAX_WAITS) throw new HttpError(409, `В листе ожидания уже ${MAX_WAITS} заявок. Удалите ненужные.`, 'too_many');
    const e =
      same ??
      (await this.deps.waitlist.add({ phone: s.phone, clinic_id: c.id, branch_id: b.branchId, doctor_id: b.doctorId, service_id: b.serviceId, date: b.date }));
    return (await this.waitViews([e]))[0];
  }

  async leaveWaitlist(s: Session, id: string) {
    this.patientOnly(s);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || !(await this.deps.waitlist.remove(s.phone, id))) {
      throw new HttpError(404, 'Заявка не найдена.', 'not_found');
    }
    return { id, removed: true };
  }

  /** Booked the day the patient waited for: the request is fulfilled. Never fails the booking itself. */
  private async dropWaits(phone: string, clinicId: string, doctorId: number, date: string) {
    try {
      for (const e of await this.deps.waitlist.byPhone(phone)) {
        if (e.clinic_id === clinicId && e.doctor_id === doctorId && e.date === date) await this.deps.waitlist.remove(phone, e.id);
      }
    } catch (e) {
      console.error('waitlist cleanup failed', e);
    }
  }

  /**
   * A visit was cancelled or moved: everyone waiting for that doctor and day hears about the free time.
   * The time goes to whoever books first, so nobody holds a slot hostage. Returns how many were told.
   */
  private async notifyWaitlist(c: ClinicRuntime, j: RawJournal, exceptPhone: string): Promise<number> {
    const date = tsToLocalDate(j.timefrom);
    if (date < todayLocal(this.now)) return 0;
    try {
      const waiting = (await this.deps.waitlist.byClinic(c.id, date)).filter((e) => e.date === date && e.doctor_id === j.master_id && e.phone !== exceptPhone);
      if (!waiting.length) return 0;
      const doctor = (await this.dict(c, [j.branch_id])).staff.get(j.master_id);
      const told: string[] = [];
      for (const e of waiting) {
        const r = await this.slots(c.id, e.branch_id, e.service_id, e.doctor_id, e.date).catch(() => null);
        if (!r || r.date !== e.date || !r.times.length) continue;
        await this.deps.sender.send(
          e.phone,
          `MyDoc: освободилось время${doctor ? ` у врача ${shortFio(doctor)}` : ''} на ${ruDayMonth(date)} — ${r.times.slice(0, 3).join(', ')}. ` +
            'Откройте приложение, чтобы записаться: время достанется тому, кто запишется первым.',
        );
        told.push(e.id);
      }
      if (told.length) await this.deps.waitlist.markNotified(told, new Date(this.now).toISOString());
      return told.length;
    } catch (e) {
      console.error('waitlist notification failed', e);
      return 0;
    }
  }

  // ============ doctor ============

  private doctorIn(s: Session, clinicId: string): { c: ClinicRuntime; userId: number } {
    if (s.role !== 'doctor') throw new HttpError(403, 'Доступно в режиме врача.', 'forbidden');
    const userId = s.links[clinicId];
    if (userId === undefined) throw new HttpError(403, 'У вас нет доступа к этой клинике.', 'forbidden');
    return { c: this.clinic(clinicId), userId };
  }

  private async doctorBranches(c: ClinicRuntime, userId: number) {
    const out: { id: number; name: string }[] = [];
    for (const b of await c.api.branches()) {
      const users = await c.api.users({ branch_id: b.id });
      if (users.some((u) => u.id === userId)) out.push({ id: b.id, name: b.name });
    }
    return out;
  }

  async doctorClinics(s: Session) {
    if (s.role !== 'doctor') throw new HttpError(403, 'Доступно в режиме врача.', 'forbidden');
    const out = [];
    for (const [clinicId, userId] of Object.entries(s.links)) {
      const c = this.deps.clinics.find((x) => x.id === clinicId);
      if (!c) continue;
      out.push({ id: c.id, name: c.name, mode: c.api.mode, branches: await this.doctorBranches(c, userId) });
    }
    return out;
  }

  async doctorSchedule(s: Session, clinicId: string, date: string, branchId?: number) {
    if (!isDate(date)) throw new HttpError(400, 'Дата в формате ГГГГ-ММ-ДД.', 'validation');
    const { c, userId } = this.doctorIn(s, clinicId);
    if (branchId !== undefined && !(await this.doctorBranches(c, userId)).some((b) => b.id === branchId)) {
      throw new HttpError(403, 'У вас нет доступа к этому филиалу.', 'forbidden');
    }
    const journal = (await c.api.journal({ master_id: userId, day: date, branch_id: branchId })).filter(
      (j) => j.master_id === userId && tsToLocalDate(j.timefrom) === date && (branchId === undefined || j.branch_id === branchId),
    );
    const work = (await c.api.worktime({ doc_id: userId, day: localDayStartTs(date), branch_id: branchId })).filter((w) => (w.doc_id || w.user_id) === userId);
    const d = await this.dict(c, [...journal.map((j) => j.branch_id), ...(branchId ? [branchId] : [])]);
    const patients = new Map<number, RawPatient>();
    for (const pid of [...new Set(journal.map((j) => j.patient_id))].slice(0, 20)) {
      const [p] = await c.api.patients({ id: pid });
      if (p) patients.set(pid, p);
    }
    return {
      date,
      workHours: work.map((w) => ({ from: tsToLocalTime(w.time_from), to: tsToLocalTime(w.time_to) })),
      appointments: journal
        .sort((a, b) => a.timefrom - b.timefrom)
        .map((j) => this.toAppointment(c, j, d, patients.get(j.patient_id) ?? { id: j.patient_id, fio: `Пациент №${j.patient_id}`, dob: null } as RawPatient)),
    };
  }

  /** Dates where the doctor has active visits, for jumping past empty stretches or straight to history. */
  async doctorDates(s: Session, clinicId: string, branchId?: number) {
    const { c, userId } = this.doctorIn(s, clinicId);
    if (branchId !== undefined && !(await this.doctorBranches(c, userId)).some((b) => b.id === branchId)) {
      throw new HttpError(403, 'У вас нет доступа к этому филиалу.', 'forbidden');
    }
    const journal = (await c.api.journal({ master_id: userId, branch_id: branchId })).filter(
      (j) => j.master_id === userId && (branchId === undefined || j.branch_id === branchId),
    );
    return { dates: summarizeVisitDates(journal) };
  }

  /**
   * The doctor's own patients, built from /journal?master_id=userId so real cards open in one tap without typing.
   * Only patients ever booked to this doctor are included; phone and IIN stay masked just like search results.
   */
  async doctorPatients(s: Session, clinicId: string, opts: { branchId?: number; limit?: number; offset?: number; audit?: boolean } = {}) {
    const { c, userId } = this.doctorIn(s, clinicId);
    const { branchId } = opts;
    if (branchId !== undefined && !(await this.doctorBranches(c, userId)).some((b) => b.id === branchId)) {
      throw new HttpError(403, 'У вас нет доступа к этому филиалу.', 'forbidden');
    }
    const limit = Math.min(Math.max(opts.limit ?? 12, 1), 30);
    const offset = Math.max(opts.offset ?? 0, 0);
    const journal = (await c.api.journal({ master_id: userId, branch_id: branchId })).filter(
      (j) => j.master_id === userId && (branchId === undefined || j.branch_id === branchId),
    );
    type Group = { id: number; visitCount: number; cancelledCount: number; lastActive: RawJournal | null; lastAny: RawJournal };
    const byId = new Map<number, Group>();
    for (const j of journal) {
      const g = byId.get(j.patient_id) ?? { id: j.patient_id, visitCount: 0, cancelledCount: 0, lastActive: null, lastAny: j };
      if (j.rec_status === 1) {
        g.visitCount += 1;
        if (!g.lastActive || j.timefrom > g.lastActive.timefrom) g.lastActive = j;
      } else {
        g.cancelledCount += 1;
      }
      if (j.timefrom > g.lastAny.timefrom) g.lastAny = j;
      byId.set(j.patient_id, g);
    }
    const groups = [...byId.values()]
      .map((g) => {
        const latest = g.lastActive ?? g.lastAny;
        return { ...g, latest, lastDate: tsToLocalDate(latest.timefrom), lastTime: tsToLocalTime(latest.timefrom) };
      })
      .sort((a, b) => (b.visitCount > 0 ? 1 : 0) - (a.visitCount > 0 ? 1 : 0) || (b.lastDate + b.lastTime).localeCompare(a.lastDate + a.lastTime) || b.id - a.id);
    const page = groups.slice(offset, offset + limit);
    const d = await this.dict(c, page.map((g) => g.latest.branch_id));
    const patients = new Map<number, RawPatient>();
    for (const g of page) {
      const [p] = await c.api.patients({ id: g.id });
      if (p) patients.set(g.id, p);
    }
    const today = todayLocal(this.now);
    // Warm-up reads the list in advance: it is nobody's search and leaves no trace in the audit log.
    if (opts.audit !== false) await this.audit(s, 'patients_searched', clinicId, null, { kind: 'list', results: page.length });
    return {
      patients: page.map((g) => {
        const p = patients.get(g.id);
        return {
          id: g.id,
          fio: p?.fio ?? `Пациент №${g.id}`,
          age: p ? ageOn(p.dob, today) : null,
          phone: p?.phone ? maskPhone(normPhone(p.phone)) : null,
          iin: p?.iin ? `••••${p.iin.slice(-4)}` : null,
          visitCount: g.visitCount,
          cancelledCount: g.cancelledCount,
          lastDate: g.lastDate,
          lastTime: g.lastTime,
          lastBranchName: d.branches.get(g.latest.branch_id)?.name ?? '',
          lastServices: g.latest.details.filter((x) => x.detail_status !== 0).map((x) => d.services.get(x.service_id)?.name ?? '').filter(Boolean),
        };
      }),
      total: groups.length,
      offset,
      truncated: offset + page.length < groups.length,
      dates: summarizeVisitDates(journal),
    };
  }

  /** A doctor opens a card only for patients who have (or had) a visit with them in this clinic. */
  /**
   * A doctor looks a patient up by IIN, phone or name. Only the doctor's own patients come back (anyone ever booked
   * to them), the same rule as the card: a search cannot reach a stranger's records. The audit keeps what kind of
   * search it was, not the query.
   */
  async doctorSearch(s: Session, clinicId: string, rawQuery: string) {
    const { c, userId } = this.doctorIn(s, clinicId);
    const q = rawQuery.trim();
    const digits = q.replace(/\D/g, '');
    let kind: 'iin' | 'phone' | 'name';
    let found: RawPatient[];
    if (/^\d{12}$/.test(digits) && digits.length === q.replace(/\s/g, '').length) {
      kind = 'iin';
      found = await c.api.patients({ iin: digits });
    } else if (digits.length >= 10 && digits.length <= 11 && /^[\d\s()+-]+$/.test(q)) {
      kind = 'phone';
      found = await c.api.patients({ phone: normPhone(digits) });
    } else if (q.replace(/[^A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]/g, '').length >= 3) {
      kind = 'name';
      found = await c.api.patients({ fio: q.replace(/\s+/g, ' ') });
    } else {
      throw new HttpError(422, 'Введите ИИН (12 цифр), номер телефона или хотя бы 3 буквы фамилии.', 'validation');
    }
    const mine = new Set((await c.api.journal({ master_id: userId })).filter((j) => j.master_id === userId).map((j) => j.patient_id));
    const today = todayLocal(this.now);
    await this.audit(s, 'patients_searched', clinicId, null, { kind, results: found.filter((p) => mine.has(p.id)).length });
    return found
      .filter((p) => mine.has(p.id))
      .slice(0, 20)
      .map((p) => ({ id: p.id, fio: p.fio, age: ageOn(p.dob, today), phone: p.phone ? maskPhone(normPhone(p.phone)) : null, iin: p.iin ? `••••${p.iin.slice(-4)}` : null }));
  }

  async doctorPatient(s: Session, clinicId: string, patientId: number) {
    const { c, userId } = this.doctorIn(s, clinicId);
    const journal = (await c.api.journal({ patient_id: patientId })).filter((j) => j.patient_id === patientId);
    if (!journal.some((j) => j.master_id === userId)) {
      throw new HttpError(403, 'Пациент не записан к вам — карточка недоступна.', 'forbidden');
    }
    const [p] = await c.api.patients({ id: patientId });
    if (!p) throw new HttpError(404, 'Пациент не найден.', 'not_found');
    await this.audit(s, 'card_opened', clinicId, patientId, {});
    const visits = await this.seeings(c, patientId);
    const d = await this.dict(c, [...journal.map((j) => j.branch_id), ...visits.map((v) => v.branch_id)]);
    const today = todayLocal(this.now);
    return {
      patient: {
        id: p.id,
        fio: p.fio,
        dob: p.dob,
        age: ageOn(p.dob, today),
        sex: p.sex === 1 ? 'm' : p.sex === 0 ? 'f' : null,
        phone: p.phone ? '+' + normPhone(p.phone) : null,
        iin: p.iin,
      },
      labs: this.cardLabs(c, patientId, today),
      appointments: journal.map((j) => this.toAppointment(c, j, d)).sort((a, b) => (b.date + b.timeFrom).localeCompare(a.date + a.timeFrom)),
      visits: visits.map((v) => this.toVisit(c, v, d, journal)).sort((a, b) => b.date.localeCompare(a.date)),
    };
  }

  templates() {
    return TEMPLATES;
  }

  /**
   * The doctor dictated the visit: spread the text over the template's fields. Nothing is saved here, the doctor
   * checks the fields and saves the protocol as usual. The text itself goes nowhere but the structurer.
   */
  async draftProtocol(s: Session, clinicId: string, b: { appointmentId: number; templateId: string; text: string }) {
    const { c, userId } = this.doctorIn(s, clinicId);
    const t = findTemplate(b.templateId);
    if (!t) throw new HttpError(400, 'Шаблон не найден.', 'validation');
    const text = b.text.trim();
    if (text.length < 10) throw new HttpError(422, 'Надиктуйте хотя бы пару фраз о приёме.', 'validation');
    if (text.length > DICTATION_MAX) throw new HttpError(422, `Диктовка длиннее ${DICTATION_MAX} знаков. Разбейте её на части.`, 'validation');
    const [j] = await c.api.journal({ id: b.appointmentId });
    if (!j || j.master_id !== userId) throw new HttpError(403, 'Протокол можно заполнить только по своей записи.', 'forbidden');
    // Each Claude call costs money: forty drafts an hour per doctor is far above a working day's pace.
    const k = await this.limitKey(`dictation:${s.phone}`);
    const f = await this.deps.limits.get(k);
    const window = f && f.until > this.now ? f : { count: 0, until: this.now + 3_600_000 };
    if (window.count >= DICTATION_PER_HOUR) {
      throw new HttpError(429, `Лимит разборов на этот час исчерпан. Попробуйте через ${Math.ceil((window.until - this.now) / 60000)} мин.`, 'locked');
    }
    await this.deps.limits.put(k, { count: window.count + 1, until: window.until });
    const draft = await this.deps.dictation.draft(t, text, todayLocal(this.now));
    await this.audit(s, 'protocol_drafted', clinicId, j.patient_id, { appointmentId: j.id, templateId: t.id, engine: draft.engine, fields: draft.filled.length });
    return draft;
  }

  async saveProtocol(s: Session, clinicId: string, b: { appointmentId: number; templateId: string; values: Record<string, unknown> }) {
    const { c, userId } = this.doctorIn(s, clinicId);
    const t = findTemplate(b.templateId);
    if (!t) throw new HttpError(400, 'Шаблон не найден.', 'validation');
    const [j] = await c.api.journal({ id: b.appointmentId });
    if (!j || j.master_id !== userId) throw new HttpError(403, 'Протокол можно заполнить только по своей записи.', 'forbidden');
    if (j.rec_status !== 1) throw new HttpError(409, 'Запись отменена — протокол заполнить нельзя.', 'cancelled');
    const { details, errors } = buildDetails(t, b.values ?? {});
    if (errors.length) throw new HttpError(422, errors.join(' '), 'validation');
    const body = { branch_id: j.branch_id, patient_id: j.patient_id, user_id: userId, journal_id: j.id, journal_token: j.token ?? null, template_id: t.id, details };
    let savedTo: 'mydoc' | 'demo' | 'app' = c.api.mode === 'live' ? 'mydoc' : 'demo';
    let saved: { id: number };
    try {
      saved = await c.api.saveProtocol(body);
    } catch (e) {
      // MyDoc answers 501 Not Implemented to POST /patientseeing: the protocol waits in the app, visible to the
      // patient and the doctor, until MyDoc can take it. Any other failure is a real error.
      if (!(e instanceof MyDocError && e.status === 501)) throw e;
      const row = await this.deps.protocols.add({ clinic_id: c.id, branch_id: j.branch_id, patient_id: j.patient_id, doctor_id: userId, journal_id: j.id, journal_token: j.token ?? null, template_id: t.id, details });
      saved = { id: KEPT_ID_BASE + (row.id ?? 0) };
      savedTo = 'app';
    }
    await this.audit(s, 'protocol_saved', clinicId, j.patient_id, { appointmentId: j.id, templateId: t.id, savedTo });
    const followUpDate = typeof b.values?.next_visit === 'string' && isDate(b.values.next_visit) ? b.values.next_visit : null;
    let followUpNotice = false;
    if (followUpDate) followUpNotice = await this.tellAboutFollowUp(c, j.patient_id, s.name, followUpDate);
    return { id: saved.id, savedTo, patientId: j.patient_id, followUpDate, followUpNotice };
  }

  /** WhatsApp to the patient: the doctor recommends a repeat visit; the app already shows it with free times. */
  private async tellAboutFollowUp(c: ClinicRuntime, patientId: number, doctorName: string, date: string): Promise<boolean> {
    try {
      const [p] = await c.api.patients({ id: patientId });
      const phone = normPhone(p?.phone ?? '');
      if (!/^7\d{10}$/.test(phone)) return false;
      return await this.deps.sender.send(
        phone,
        `MyDoc: ${shortFio(doctorName)} рекомендует повторный приём ${ruDayMonth(date)}. ` +
          'В приложении MyDoc на главном экране уже есть свободное время — запись в одно касание.',
      );
    } catch (e) {
      console.error('follow-up notice failed', e);
      return false;
    }
  }

  // ============ clinic owner: «Пульс клиники» ============

  private managerIn(s: Session, clinicId: string): ClinicRuntime {
    if (s.role !== 'manager') throw new HttpError(403, 'Доступно руководителю клиники.', 'forbidden');
    if (s.links[clinicId] === undefined) throw new HttpError(403, 'У вас нет доступа к этой клинике.', 'forbidden');
    return this.clinic(clinicId);
  }

  async managerClinics(s: Session) {
    if (s.role !== 'manager') throw new HttpError(403, 'Доступно руководителю клиники.', 'forbidden');
    const out = [];
    for (const id of Object.keys(s.links)) {
      const c = this.deps.clinics.find((x) => x.id === id);
      if (!c) continue;
      out.push({ id: c.id, name: c.name, mode: c.api.mode, branches: (await c.api.branches()).map((b) => ({ id: b.id, name: b.name })) });
    }
    return out;
  }

  private async branchScope(c: ClinicRuntime, branchId?: number): Promise<number[]> {
    const ids = (await c.api.branches()).map((b) => b.id);
    if (branchId === undefined) return ids;
    if (!ids.includes(branchId)) throw new HttpError(404, 'Филиал не найден.', 'not_found');
    return [branchId];
  }

  private async people(c: ClinicRuntime, branchIds: number[]): Promise<People> {
    const people: People = { names: new Map(), positions: new Map(), photos: new Map() };
    for (const b of branchIds) {
      for (const u of await c.api.users({ branch_id: b })) people.names.set(u.id, u.fullname);
      for (const m of await c.api.bookingStaff({ branch_id: b }).catch(() => [])) {
        people.names.set(m.id, m.fullname);
        people.positions.set(m.id, m.position ?? '');
        people.photos.set(m.id, m.photo ?? null);
      }
    }
    return people;
  }

  /** Dates with active appointments across the clinic or one branch (no patient data). */
  async managerDates(s: Session, clinicId: string, branchId?: number) {
    const c = this.managerIn(s, clinicId);
    const branches = await this.branchScope(c, branchId);
    const journal = (await c.api.journal({ branch_id: branchId })).filter((j) => branches.includes(j.branch_id));
    return { dates: summarizeVisitDates(journal) };
  }

  /** One day: load, statuses, expected revenue, free time left and who has it. */
  async clinicPulse(s: Session, clinicId: string, date = todayLocal(this.now), branchId?: number) {
    if (!isDate(date)) throw new HttpError(400, 'Дата в формате ГГГГ-ММ-ДД.', 'validation');
    const c = this.managerIn(s, clinicId);
    const branches = await this.branchScope(c, branchId);
    const journal = (await c.api.journal({ day: date, branch_id: branchId })).filter(
      (j) => tsToLocalDate(j.timefrom) === date && branches.includes(j.branch_id),
    );
    const people = await this.people(c, branches);
    // Only those who see patients count: the live clinic also keeps shifts of its administrator, who has no services.
    const work = (await c.api.worktime({ day: localDayStartTs(date), branch_id: branchId })).filter(
      (w) => !people.positions.size || people.positions.has(w.doc_id || w.user_id) || journal.some((j) => j.master_id === (w.doc_id || w.user_id)),
    );
    const nowTs = Math.floor(this.now / 1000);
    const waiting = (await this.deps.waitlist.byClinic(c.id, date).catch(() => [] as WaitEntry[])).filter(
      (e) => e.date === date && branches.includes(e.branch_id),
    );
    return {
      clinicId: c.id,
      clinicName: c.name,
      mode: c.api.mode,
      branchId: branchId ?? null,
      date,
      isToday: date === todayLocal(this.now),
      ...dayPulse(journal, work, people, Math.max(localDayStartTs(date), nowTs)),
      waitlist: new Set(waiting.map((e) => e.phone)).size,
    };
  }

  /** What happened with patient data in a clinic on a day. Staff appear by name, patients only by their number. */
  async clinicAudit(s: Session, clinicId: string, date = todayLocal(this.now)) {
    if (!isDate(date)) throw new HttpError(400, 'Дата в формате ГГГГ-ММ-ДД.', 'validation');
    const c = this.managerIn(s, clinicId);
    const from = new Date(localDayStartTs(date) * 1000).toISOString();
    const to = new Date(localDayStartTs(addDays(date, 1)) * 1000).toISOString();
    const rows = await this.deps.audit.byClinic(c.id, from, to, 200);
    const titles: Partial<Record<AuditAction, string>> = {
      card_opened: 'Открыта карточка пациента',
      protocol_saved: 'Сохранён протокол',
      appointment_booked: 'Запись на приём',
      appointment_cancelled: 'Отмена записи',
      appointment_moved: 'Перенос записи',
      guardian_confirmed: 'Подтверждён представитель ребёнка',
      guardian_rejected: 'Отклонён представитель ребёнка',
    };
    const roles: Record<string, string> = { doctor: 'врач', manager: 'руководитель', patient: 'пациент в приложении' };
    return rows.map((r) => ({
      id: r.id,
      at: r.at,
      time: tsToLocalTime(Math.floor(Date.parse(r.at) / 1000)),
      action: r.action,
      title: titles[r.action] ?? r.action,
      patientId: r.patient_id,
      // A patient acting on their own visit stays anonymous here; staff are named.
      actor: r.actor_role === 'patient' ? `Пациент №${r.patient_id ?? '—'}` : shortFio(r.actor_name || 'Сотрудник'),
      actorRole: roles[r.actor_role] ?? r.actor_role,
    }));
  }

  // ============ family mode ============

  private async familyLimit(s: Session) {
    const k = await this.limitKey(`family-lookup:${s.phone}`);
    const f = await this.deps.limits.get(k);
    const w = f && f.until > this.now ? f : { count: 0, until: this.now + 3_600_000 };
    if (w.count >= FAMILY_LOOKUPS_PER_HOUR) throw new HttpError(429, `Слишком много поисков по ИИН. Попробуйте через ${Math.ceil((w.until - this.now) / 60000)} мин.`, 'locked');
    await this.deps.limits.put(k, { count: w.count + 1, until: w.until });
  }

  /** Cards with this IIN in every clinic. Throws when there are none, or when they are the patient's own. */
  private async cardsByIin(s: Session, rawIin: unknown) {
    const iin = String(rawIin ?? '').replace(/\D/g, '');
    if (!/^\d{12}$/.test(iin)) throw new HttpError(422, 'ИИН: 12 цифр.', 'validation');
    const cards: { c: ClinicRuntime; p: RawPatient }[] = [];
    for (const c of this.deps.clinics) {
      try {
        for (const p of await c.api.patients({ iin })) if (p.iin === iin) cards.push({ c, p });
      } catch (e) {
        console.error(`iin lookup failed for clinic ${c.id}`, e);
      }
    }
    if (!cards.length) throw new HttpError(404, 'Карточку с таким ИИН не нашли ни в одной клинике. Пусть человек один раз запишется сам или через регистратуру.', 'not_found');
    if (cards.some(({ c, p }) => s.links[c.id] === p.id)) throw new HttpError(409, 'Это ваша собственная карточка.', 'own_card');
    return { iin, cards };
  }

  /** Before adding: whose card this IIN opens, shown with initials so a typo is caught and nothing more is revealed. */
  async familyLookup(s: Session, rawIin: unknown) {
    this.patientOnly(s);
    await this.familyLimit(s);
    const { cards } = await this.cardsByIin(s, rawIin);
    const p = cards[0].p;
    const age = ageOn(p.dob, todayLocal(this.now));
    const phone = cards.map((x) => normPhone(x.p.phone ?? '')).find((x) => /^7\d{10}$/.test(x)) ?? null;
    return {
      name: shortFio(p.fio),
      age,
      minor: (age ?? 99) < 18,
      clinics: [...new Set(cards.map((x) => x.c.name))],
      phone: phone ? maskPhone(phone) : null,
      consent: (age ?? 99) < 18 ? 'clinic' : phone === s.phone ? 'own_phone' : phone ? 'code' : 'clinic',
    };
  }

  private async sendFamilyCode(s: Session, row: FamilyRow) {
    // The code goes to someone else's phone: at most one a minute and FAMILY_CODES_PER_HOUR an hour to that number,
    // whoever asks, so the family mode cannot be used to flood a stranger's WhatsApp.
    await this.throttleSend(`family-to:${row.member_phone}`);
    const k = await this.limitKey(`family-to-hour:${row.member_phone}`);
    const f = await this.deps.limits.get(k);
    const w = f && f.until > this.now ? f : { count: 0, until: this.now + 3_600_000 };
    if (w.count >= FAMILY_CODES_PER_HOUR) throw new HttpError(429, `На этот номер уже отправили несколько кодов. Попробуйте через ${Math.ceil((w.until - this.now) / 60000)} мин.`, 'locked');
    await this.deps.limits.put(k, { count: w.count + 1, until: w.until });
    const code = randomDigits(6);
    const updated = await this.deps.family.update(s.phone, row.id!, {
      code_hash: await sha256Hex(`family:${row.id}:${code}:${this.deps.secret}`),
      code_expires: this.now + FAMILY_CODE_MS,
      attempts: 0,
    });
    const text =
      `MyDoc: ${s.name} хочет добавить вас в семейный доступ. Он сможет видеть ваши записи и заключения врачей и записывать вас к врачу. ` +
      `Если вы согласны, сообщите ему код ${code}. Код действует 30 минут. Не согласны — просто не сообщайте его.`;
    const delivered = await this.deps.sender.send(row.member_phone!, text).catch(() => false);
    if (!delivered && !this.deps.demo) throw new HttpError(503, 'Не удалось отправить код в WhatsApp. Попробуйте позже или подтвердите через клинику.', 'delivery_failed');
    return { row: updated ?? row, demoCode: delivered ? undefined : code };
  }

  private familyDto(row: FamilyRow) {
    const age = ageOn(row.birth_date, todayLocal(this.now));
    return {
      id: row.id,
      name: row.member_name,
      age,
      relation: row.relation,
      status: row.status,
      phone: row.member_phone ? maskPhone(row.member_phone) : null,
      clinics: row.cards.map((x) => ({ clinicId: x.clinic_id, clinicName: this.deps.clinics.find((c) => c.id === x.clinic_id)?.name ?? x.clinic_id, patientId: x.patient_id })),
    };
  }

  async familyList(s: Session) {
    if (s.role === 'guest') return [];
    this.patientOnly(s);
    return (await this.deps.family.byOwner(s.phone)).map((r) => this.familyDto(r));
  }

  /**
   * Adds a relative by IIN. A child, or an adult without a phone, waits for the clinic's confirmation; an adult with a
   * phone gets a WhatsApp code to pass on; an adult whose card carries the patient's own phone opens at once.
   */
  async familyAdd(s: Session, b: { iin: unknown; relation: unknown }) {
    this.patientOnly(s);
    const relation = RELATIONS.includes(b.relation as Relation) ? (b.relation as Relation) : null;
    if (!relation) throw new HttpError(422, 'Укажите, кем вам приходится этот человек.', 'validation');
    // Counted here too: otherwise adding and removing in a loop would look IINs up past the hourly limit.
    await this.familyLimit(s);
    const { iin, cards } = await this.cardsByIin(s, b.iin);
    const existing = (await this.deps.family.byOwner(s.phone)).find((r) => r.member_iin === iin);
    if (existing) throw new HttpError(409, 'Этот человек уже в вашей семье.', 'exists');
    const p = cards[0].p;
    const minor = (ageOn(p.dob, todayLocal(this.now)) ?? 99) < 18;
    const phone = cards.map((x) => normPhone(x.p.phone ?? '')).find((x) => /^7\d{10}$/.test(x)) ?? null;
    const status = minor || !phone ? 'clinic' : phone === s.phone ? 'confirmed' : 'code';
    let row = await this.deps.family.add({
      owner_phone: s.phone, member_iin: iin, member_name: p.fio, birth_date: p.dob, sex: p.sex, relation,
      cards: cards.map(({ c, p: x }) => ({ clinic_id: c.id, patient_id: x.id })), member_phone: phone, status,
      code_hash: null, code_expires: null, attempts: 0, created_at: new Date(this.now).toISOString(), confirmed_at: status === 'confirmed' ? new Date(this.now).toISOString() : null,
    });
    if (status === 'clinic') {
      // The front desk checks the birth certificate or a power of attorney; the owner confirms in the app.
      for (const { c, p: x } of cards) {
        await this.deps.guardians.request({
          clinic_id: c.id, child_id: x.id, child_name: x.fio, child_age: ageOn(x.dob, todayLocal(this.now)), parent_phone: s.phone, parent_name: s.name,
          status: 'pending', requested_at: new Date(this.now).toISOString(), decided_at: null, decided_by: null,
        });
      }
    }
    let demoCode: string | undefined;
    if (status === 'code') {
      try {
        ({ row, demoCode } = await this.sendFamilyCode(s, row));
      } catch (e) {
        // No code went out: the relative is not left half-added.
        await this.deps.family.remove(s.phone, row.id!).catch(() => {});
        throw e;
      }
    }
    await this.audit(s, 'family_added', cards[0].c.id, cards[0].p.id, { relation, consent: status });
    return { member: this.familyDto(row), ...(demoCode ? { demoCode } : {}) };
  }

  async familyResend(s: Session, id: number) {
    this.patientOnly(s);
    const row = (await this.deps.family.byOwner(s.phone)).find((r) => r.id === id);
    if (!row || row.status !== 'code') throw new HttpError(404, 'Ожидающего кода нет.', 'not_found');
    await this.throttleSend(`family:${id}`);
    const { demoCode } = await this.sendFamilyCode(s, row);
    return { sent: true, ...(demoCode ? { demoCode } : {}) };
  }

  /** The relative's code: their consent. Five wrong tries burn it. */
  async familyConfirm(s: Session, id: number, rawCode: unknown) {
    this.patientOnly(s);
    const row = (await this.deps.family.byOwner(s.phone)).find((r) => r.id === id);
    if (!row || row.status !== 'code' || !row.code_hash) throw new HttpError(404, 'Ожидающего кода нет.', 'not_found');
    if (!row.code_expires || row.code_expires < this.now) throw new HttpError(401, 'Код истёк. Отправьте новый.', 'code_expired');
    if (row.attempts >= 5) throw new HttpError(429, 'Слишком много попыток. Отправьте новый код.', 'locked');
    const code = String(rawCode ?? '').replace(/\D/g, '');
    if (row.code_hash !== (await sha256Hex(`family:${id}:${code}:${this.deps.secret}`))) {
      await this.deps.family.update(s.phone, id, { attempts: row.attempts + 1 });
      throw new HttpError(401, 'Неверный код.', 'bad_code');
    }
    const done = await this.deps.family.update(s.phone, id, { status: 'confirmed', code_hash: null, code_expires: null, confirmed_at: new Date(this.now).toISOString() });
    await this.audit(s, 'family_confirmed', row.cards[0]?.clinic_id ?? null, row.cards[0]?.patient_id ?? null, { by: 'code' });
    return this.familyDto(done ?? row);
  }

  async familyRemove(s: Session, id: number) {
    this.patientOnly(s);
    const row = (await this.deps.family.byOwner(s.phone)).find((r) => r.id === id);
    if (!row || !(await this.deps.family.remove(s.phone, id))) throw new HttpError(404, 'Такого члена семьи нет.', 'not_found');
    await this.audit(s, 'family_removed', row.cards[0]?.clinic_id ?? null, row.cards[0]?.patient_id ?? null, {});
    return { ok: true };
  }

  // ============ family screening («Обследование для семьи») ============

  /**
   * Recommendations from the patient's own conclusions of the last year: an ICD code from screening.ts, or the doctor's
   * tick in the protocol. The diagnosis is the patient's own record, so the patient sees it here in full.
   */
  private async screeningRecs(s: Session) {
    const since = addDays(todayLocal(this.now), -365);
    const out: { key: string; rule: ScreeningRule; visit: VisitDto; diagnosis: string | null }[] = [];
    for (const v of await this.patientVisits(s)) {
      if (v.date < since) continue;
      const text = v.sections.map((x) => `${x.title}: ${x.text}`).join('\n');
      for (const rule of rulesFor(text)) {
        const diagnosis = v.sections.find((x) => /диагноз/i.test(x.title))?.text ?? v.sections.find((x) => /заключение/i.test(x.title))?.text ?? null;
        out.push({ key: `${v.clinicId}:${v.id}:${rule.id}`, rule, visit: v, diagnosis });
      }
    }
    return out;
  }

  /** Relatives who can get a recommendation: adults in the family who gave consent and have a phone of their own. */
  private async screeningRelatives(s: Session) {
    const today = todayLocal(this.now);
    return (await this.deps.family.byOwner(s.phone)).filter(
      (r) => r.status === 'confirmed' && !!r.member_phone && r.member_phone !== s.phone && (ageOn(r.birth_date, today) ?? 99) >= 18,
    );
  }

  async screeningList(s: Session) {
    if (s.role === 'guest') return { recommendations: [], relatives: [] };
    this.patientOnly(s);
    const [recs, relatives, sent] = await Promise.all([this.screeningRecs(s), this.screeningRelatives(s), this.deps.screening.sentBy(s.phone)]);
    const nameOf = (phone: string) => shortFio(relatives.find((r) => r.member_phone === phone)?.member_name ?? '') || maskPhone(phone);
    return {
      recommendations: recs.map((r) => ({
        key: r.key,
        title: r.rule.title,
        reason: r.rule.reason,
        who: r.rule.who,
        tests: r.rule.tests,
        search: r.rule.search,
        clinicName: r.visit.clinicName,
        date: r.visit.date,
        doctorName: r.visit.doctorName,
        diagnosis: r.diagnosis,
        sentTo: sent.filter((x) => x.rec_key === r.key).map((x) => ({ name: nameOf(x.to_phone), at: x.created_at })),
      })),
      relatives: relatives.map((r) => ({ id: r.id, name: shortFio(r.member_name), relation: r.relation })),
    };
  }

  /**
   * The patient sends a recommendation to the relatives they picked. The message names the tests; the reason goes only
   * with the patient's consent and never the conclusion. One relative gets one recommendation once.
   */
  async screeningShare(s: Session, b: { key: unknown; memberIds: unknown; withReason: unknown }) {
    this.patientOnly(s);
    const ids = [...new Set(Array.isArray(b.memberIds) ? b.memberIds.filter((x): x is number => Number.isSafeInteger(x)) : [])];
    if (!ids.length || ids.length > 10) throw new HttpError(422, 'Выберите, кому отправить рекомендацию.', 'validation');
    const rec = (await this.screeningRecs(s)).find((r) => r.key === b.key);
    if (!rec) throw new HttpError(404, 'Рекомендация не найдена.', 'not_found');
    const relatives = await this.screeningRelatives(s);
    const chosen = ids.map((id) => relatives.find((r) => r.id === id));
    if (chosen.some((r) => !r)) throw new HttpError(404, 'Этого человека нет среди родственников, давших согласие.', 'not_found');
    const k = await this.limitKey(`screening-from:${s.phone}`);
    const f = await this.deps.limits.get(k);
    const w = f && f.until > this.now ? f : { count: 0, until: this.now + 3_600_000 };
    if (w.count + chosen.length > SCREENING_SHARES_PER_HOUR) throw new HttpError(429, 'Слишком много рекомендаций за час. Попробуйте позже.', 'locked');
    const already = await this.deps.screening.sentBy(s.phone);
    const reason = b.withReason === true ? rec.rule.reason : null;
    const results: { memberId: number; name: string; status: 'sent' | 'already' }[] = [];
    for (const r of chosen as FamilyRow[]) {
      const phone = r.member_phone!;
      if (already.some((x) => x.rec_key === rec.key && x.to_phone === phone)) {
        results.push({ memberId: r.id!, name: shortFio(r.member_name), status: 'already' });
        continue;
      }
      await this.throttleSend(`screening-to:${phone}`);
      // Insert first so the unique constraint blocks duplicate WhatsApp sends from concurrent requests too.
      try {
        await this.deps.screening.add({
          from_phone: s.phone, from_name: shortFio(s.name), to_phone: phone, rec_key: rec.key, tests: rec.rule.tests, search: rec.rule.search,
          reason, created_at: new Date(this.now).toISOString(), dismissed_at: null,
        });
      } catch (e) {
        if (/409|23505|duplicate/i.test(String(e))) {
          results.push({ memberId: r.id!, name: shortFio(r.member_name), status: 'already' });
          continue;
        }
        throw e;
      }
      const text =
        `MyDoc: ${shortFio(s.name)} советует вам пройти обследование: ${rec.rule.tests.join(', ')}.` +
        (reason ? ` Причина: ${reason}.` : '') +
        ' Записаться можно в приложении MyDoc.';
      await this.deps.sender.send(phone, text).catch(() => false);
      results.push({ memberId: r.id!, name: shortFio(r.member_name), status: 'sent' });
    }
    await this.deps.limits.put(k, { count: w.count + results.filter((x) => x.status === 'sent').length, until: w.until });
    // The audit keeps which rule and how many, not the diagnosis or the relatives' numbers.
    await this.audit(s, 'screening_shared', rec.visit.clinicId, null, { rule: rec.rule.id, sent: results.filter((x) => x.status === 'sent').length, withReason: !!reason });
    return { results };
  }

  /** Recommendations relatives sent to this patient: the tests, the sender's name and, if allowed, the reason. */
  async screeningInvites(s: Session) {
    if (s.role === 'guest') return [];
    this.patientOnly(s);
    return (await this.deps.screening.sentTo(s.phone))
      .filter((r) => !r.dismissed_at)
      .map((r) => ({ id: r.id, fromName: r.from_name, tests: r.tests, reason: r.reason, search: r.search, date: r.created_at }));
  }

  async screeningDismiss(s: Session, id: number) {
    this.patientOnly(s);
    if (!(await this.deps.screening.dismiss(s.phone, id, new Date(this.now).toISOString()))) throw new HttpError(404, 'Приглашение не найдено.', 'not_found');
    return { ok: true };
  }

  // ============ children ============

  /** The patient's children: their cards, and whether the clinic confirmed the parent as representative. */
  async patientChildren(s: Session) {
    if (s.role === 'guest') return [];
    if (s.role !== 'patient') throw new HttpError(403, 'Доступно в режиме пациента.', 'forbidden');
    const today = todayLocal(this.now);
    const out: { clinicId: string; clinicName: string; id: number; name: string; age: number | null; access: string; kind: 'phone' | 'added'; relation: Relation; memberId: number | null }[] = [];
    for (const { c, p } of await this.phoneChildren(s, true)) {
      const g = await this.deps.guardians.get(c.id, p.id, s.phone);
      out.push({ clinicId: c.id, clinicName: c.name, id: p.id, name: p.fio, age: ageOn(p.dob, today), access: g?.status ?? 'none', kind: 'phone', relation: 'child', memberId: null });
    }
    for (const { c, p, row, open } of await this.familyCards(s, false)) {
      if (out.some((k) => k.clinicId === c.id && k.id === p.id)) continue;
      const g = row.status === 'clinic' ? await this.deps.guardians.get(c.id, p.id, s.phone) : null;
      const access = open ? 'confirmed' : row.status === 'code' ? 'code' : (g?.status ?? 'pending');
      out.push({ clinicId: c.id, clinicName: c.name, id: p.id, name: p.fio, age: ageOn(p.dob, today), access, kind: 'added', relation: row.relation, memberId: row.id ?? null });
    }
    return out;
  }

  /** The parent asks the clinic to open the child's records; the owner confirms after the front desk checks documents. */
  async requestChildAccess(s: Session, clinicId: string, childId: number) {
    const { c, p } = await this.childIn(s, clinicId, childId);
    const row = await this.deps.guardians.request({
      clinic_id: c.id,
      child_id: p.id,
      child_name: p.fio,
      child_age: ageOn(p.dob, todayLocal(this.now)),
      parent_phone: s.phone,
      parent_name: s.name,
      status: 'pending',
      requested_at: new Date(this.now).toISOString(),
      decided_at: null,
      decided_by: null,
    });
    return { access: row.status };
  }

  /** A child's conclusions, only for a confirmed representative. */
  async childVisits(s: Session, clinicId: string, childId: number) {
    const { c, p } = await this.childIn(s, clinicId, childId);
    const consented = (await this.familyCards(s, true)).some((m) => m.c.id === c.id && m.p.id === p.id);
    const g = consented ? null : await this.deps.guardians.get(c.id, p.id, s.phone);
    if (!consented && g?.status !== 'confirmed') {
      throw new HttpError(403, 'Медкарта ребёнка откроется, когда клиника подтвердит, что вы законный представитель.', g?.status === 'pending' ? 'guardian_pending' : 'guardian_required');
    }
    const visits = await this.seeings(c, p.id);
    const journal = await c.api.journal({ patient_id: p.id });
    const d = await this.dict(c, [...visits.map((v) => v.branch_id), ...journal.map((j) => j.branch_id)]);
    await this.audit(s, 'card_opened', c.id, p.id, { by: 'guardian' });
    return visits.map((v) => this.toVisit(c, v, d, journal)).sort((a, b) => b.date.localeCompare(a.date));
  }

  // ============ representatives (clinic owner) ============

  private guardianDto(r: GuardianRow) {
    return {
      id: r.id,
      childName: r.child_name,
      childAge: r.child_age,
      parentName: r.parent_name,
      parentPhone: maskPhone(r.parent_phone),
      status: r.status,
      requestedAt: r.requested_at,
      decidedAt: r.decided_at,
      decidedBy: r.decided_by,
    };
  }

  /** Requests to open children's records: pending first, then the decisions of the last 30 days. */
  async clinicGuardians(s: Session, clinicId: string) {
    const c = this.managerIn(s, clinicId);
    const since = new Date(this.now - 30 * 86400_000).toISOString();
    const rows = (await this.deps.guardians.byClinic(c.id, 200)).filter((r) => r.status === 'pending' || (r.decided_at ?? '') >= since);
    return rows.sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || b.requested_at.localeCompare(a.requested_at)).map((r) => this.guardianDto(r));
  }

  async decideGuardian(s: Session, clinicId: string, id: number, decision: unknown) {
    const c = this.managerIn(s, clinicId);
    if (decision !== 'confirm' && decision !== 'reject') throw new HttpError(400, 'Решение: confirm или reject.', 'validation');
    const status = decision === 'confirm' ? 'confirmed' : 'rejected';
    const row = await this.deps.guardians.decide(c.id, id, status, s.name, new Date(this.now).toISOString());
    if (!row) throw new HttpError(404, 'Заявка не найдена.', 'not_found');
    await this.audit(s, status === 'confirmed' ? 'guardian_confirmed' : 'guardian_rejected', c.id, row.child_id, {});
    return this.guardianDto(row);
  }

  // ============ clinic news ============

  /** Posts of these clinics plus the fictional ones of demo clinics, newest first. */
  private async newsOf(clinicIds: string[], limit: number) {
    const known = clinicIds.filter((id) => this.deps.clinics.some((c) => c.id === id));
    const stored = await this.deps.news.byClinics(known, limit);
    const demo = demoNewsRows(known.filter((id) => this.clinic(id).api.mode === 'demo'), this.now);
    const all = [
      ...stored.map((r) => ({ key: `n${r.id}`, fictional: false, ...r })),
      ...demo.map((r) => ({ key: r.demoId, fictional: true, ...r })),
    ].sort((a, b) => b.created_at.localeCompare(a.created_at));
    return all.slice(0, limit).map((r) => ({
      id: r.key,
      clinicId: r.clinic_id,
      clinicName: this.clinic(r.clinic_id).name,
      title: r.title,
      body: r.body,
      date: r.created_at,
      /** A fictional post of a demo clinic: it cannot be deleted. */
      demo: r.fictional,
    }));
  }

  /** News of the clinics where the patient has a card. */
  async patientNews(s: Session) {
    if (s.role === 'guest') return [];
    if (s.role !== 'patient') throw new HttpError(403, 'Доступно в режиме пациента.', 'forbidden');
    return this.newsOf(Object.keys(s.links), 20);
  }

  async clinicNews(s: Session, clinicId: string) {
    return this.newsOf([this.managerIn(s, clinicId).id], 50);
  }

  /** The owner posts a note for the clinic's patients: plain text, no patient data. */
  async publishNews(s: Session, clinicId: string, input: { title: unknown; body: unknown }) {
    const c = this.managerIn(s, clinicId);
    const clean = (v: unknown) => String(v ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim();
    const title = clean(input.title);
    const body = clean(input.body);
    if (title.length < 3 || title.length > 120) throw new HttpError(400, 'Заголовок — от 3 до 120 символов.', 'validation');
    if (body.length > 1000) throw new HttpError(400, 'Текст — до 1000 символов.', 'validation');
    const row = await this.deps.news.add({ clinic_id: c.id, title, body, author_name: s.name, created_at: new Date(this.now).toISOString() });
    return { id: `n${row.id}`, clinicId: c.id, clinicName: c.name, title, body, date: row.created_at, demo: false };
  }

  async deleteNews(s: Session, clinicId: string, newsId: string) {
    const c = this.managerIn(s, clinicId);
    const m = /^n(\d+)$/.exec(newsId);
    if (!m || !(await this.deps.news.remove(c.id, Number(m[1])))) throw new HttpError(404, 'Новость не найдена.', 'not_found');
    return { ok: true };
  }

  // ============ equipment outages ============

  /** Doctors can report shared machines only in branches where they are on staff. */
  private async outageScope(s: Session, clinicId: string, branchId?: number) {
    if (s.role === 'doctor') {
      const { c, userId } = this.doctorIn(s, clinicId);
      const branches = await this.doctorBranches(c, userId);
      if (!branches.length || (branchId !== undefined && !branches.some((b) => b.id === branchId))) {
        throw new HttpError(403, 'У вас нет доступа к этому филиалу.', 'forbidden');
      }
      return { c, branches };
    }
    const c = this.managerIn(s, clinicId);
    const branches = await c.api.branches();
    if (branchId !== undefined && !branches.some((b) => b.id === branchId)) throw new HttpError(404, 'Филиал не найден.', 'not_found');
    return { c, branches };
  }

  private async outageServices(c: ClinicRuntime, branchId: number) {
    return (await c.api.services({ branch_id: branchId }))
      .filter((x) => x.branch_id === branchId && x.status !== 0)
      .map((x) => ({ id: x.id, name: x.name }));
  }

  async outageEquipment(s: Session, clinicId: string, branchId: number) {
    const { c } = await this.outageScope(s, clinicId, branchId);
    const services = await this.outageServices(c, branchId);
    return {
      equipment: EQUIPMENT.map((e) => ({ id: e.id, name: e.name, serviceIds: services.filter((x) => e.re.test(x.name)).map((x) => x.id) })).filter((e) => e.serviceIds.length),
      services,
    };
  }

  private async outageInput(c: ClinicRuntime, b: OutageInput) {
    const equipment = b.equipment.replace(/[\u0000-\u001F\u007F]/g, '').trim();
    const reason = b.reason.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim();
    if (equipment.length < 3 || equipment.length > 80) throw new HttpError(400, 'Название оборудования — от 3 до 80 символов.', 'validation');
    if (reason.length > 300) throw new HttpError(400, 'Причина — до 300 символов.', 'validation');
    if (!isDate(b.dateFrom) || !isDate(b.dateTo) || b.dateTo < b.dateFrom) throw new HttpError(400, 'Укажите даты поломки: с какого и по какой день.', 'validation');
    const today = todayLocal(this.now);
    if (b.dateTo < today) throw new HttpError(400, 'Поломка в прошлом: записи на эти дни уже прошли.', 'validation');
    if (addDays(b.dateFrom, 31) < b.dateTo) throw new HttpError(400, 'Не больше 31 дня за раз. Продлите поломку позже, если ремонт затянется.', 'validation');
    const known = new Set((await this.outageServices(c, b.branchId)).map((x) => x.id));
    const serviceIds = [...new Set(b.serviceIds)];
    if (!serviceIds.length || serviceIds.some((id) => !known.has(id))) {
      throw new HttpError(400, 'Выберите услуги, которые делают на этом оборудовании.', 'validation');
    }
    const active = await this.deps.outages.active([c.id], today);
    if (active.some((o) => o.branch_id === b.branchId && o.date_from <= b.dateTo && o.date_to >= b.dateFrom &&
      serviceIds.some((id) => o.service_ids.includes(id)))) {
      throw new HttpError(409, 'На эти даты поломка уже отмечена. Проверьте услуги и даты.', 'outage_exists');
    }
    return { branchId: b.branchId, equipment, reason, serviceIds, dateFrom: b.dateFrom < today ? today : b.dateFrom, dateTo: b.dateTo };
  }

  /** Active visits from now on in the window that include one of the services. Re-read from MyDoc, not from cache. */
  private async outageVisits(c: ClinicRuntime, branchId: number, serviceIds: number[], from: string, to: string): Promise<RawJournal[]> {
    const ids = new Set(serviceIds);
    const nowTs = Math.floor(this.now / 1000);
    const out: RawJournal[] = [];
    for (let day = from; day <= to; day = addDays(day, 1)) {
      for (const j of await c.api.journal({ day, branch_id: branchId }, true)) {
        if (j.branch_id !== branchId || j.rec_status !== 1 || j.timefrom < nowTs || tsToLocalDate(j.timefrom) !== day) continue;
        if (j.details.some((x) => x.detail_status !== 0 && ids.has(x.service_id))) out.push(j);
      }
    }
    return out.sort((a, b) => a.timefrom - b.timefrom);
  }

  /** A shared machine can affect other doctors' patients. Only the manager sees an itemised preview. */
  async outagePreview(s: Session, clinicId: string, b: OutageInput) {
    const { c } = await this.outageScope(s, clinicId, b.branchId);
    const v = await this.outageInput(c, b);
    const visits = await this.outageVisits(c, v.branchId, v.serviceIds, v.dateFrom, v.dateTo);
    const patients = new Set(visits.map((j) => j.patient_id)).size;
    if (s.role === 'doctor') return { count: visits.length, patients, visits: [] };
    const d = await this.dict(c, [v.branchId]);
    const names = new Map<number, string>();
    for (const id of new Set(visits.slice(0, 50).map((j) => j.patient_id))) {
      const [p] = await c.api.patients({ id });
      names.set(id, p ? shortFio(p.fio) : `Карта №${id}`);
    }
    return {
      count: visits.length,
      impact: exposure(visits.map(visitValue)),
      patients,
      visits: visits.slice(0, 50).map((j) => ({
        id: j.id,
        date: tsToLocalDate(j.timefrom),
        timeFrom: tsToLocalTime(j.timefrom),
        patient: names.get(j.patient_id) ?? '',
        doctorName: shortFio(d.staff.get(j.master_id) ?? ''),
        services: j.details.filter((x) => x.detail_status !== 0 && v.serviceIds.includes(x.service_id)).map((x) => d.services.get(x.service_id)?.name ?? `Услуга №${x.service_id}`),
      })),
    };
  }

  /** Marks the machine broken and writes to every patient booked on it in the window, one message per patient. */
  async announceOutage(s: Session, clinicId: string, b: OutageInput) {
    const { c } = await this.outageScope(s, clinicId, b.branchId);
    // A doctor and a manager may report the same failure at the same time.
    return this.deps.bookingLocks.run([`outage:${c.id}:${b.branchId}`], () => this.publishOutage(s, c, b));
  }

  private async publishOutage(s: Session, c: ClinicRuntime, b: OutageInput) {
    const v = await this.outageInput(c, b);
    const visits = await this.outageVisits(c, v.branchId, v.serviceIds, v.dateFrom, v.dateTo);
    const d = await this.dict(c, [v.branchId]);
    const branch = d.branches.get(v.branchId)?.name ?? `Филиал №${v.branchId}`;
    const phone = c.contacts?.[v.branchId]?.phone ?? null;
    const period = v.dateFrom === v.dateTo ? toRuDate(v.dateFrom) : `с ${toRuDate(v.dateFrom)} по ${toRuDate(v.dateTo)}`;
    const byPatient = new Map<number, RawJournal[]>();
    for (const j of visits) byPatient.set(j.patient_id, [...(byPatient.get(j.patient_id) ?? []), j]);
    let notified = 0;
    for (const [patientId, list] of byPatient) {
      const [p] = await c.api.patients({ id: patientId });
      const to = normPhone(p?.phone ?? '');
      if (!/^7\d{10}$/.test(to)) continue;
      const when = list
        .map((j) => `${toRuDate(tsToLocalDate(j.timefrom))} в ${tsToLocalTime(j.timefrom)}, ${j.details.filter((x) => v.serviceIds.includes(x.service_id)).map((x) => d.services.get(x.service_id)?.name ?? 'услуга').join(', ')}`)
        .join('; ');
      const text =
        `${c.name}: ${v.equipment.toLowerCase().startsWith('аппарат') ? v.equipment : `«${v.equipment}»`} в филиале «${branch}» не работает ${period}.` +
        `${v.reason ? ` ${v.reason.replace(/\.$/, '')}.` : ''}\n` +
        `Ваша запись: ${when}. Перенесите или отмените её в приложении MyDoc${phone ? ` или по телефону ${phone}` : ''}. Простите за неудобство.`;
      if (await this.deps.sender.send(to, text).catch(() => false)) notified++;
    }
    const row = await this.deps.outages.add({
      clinic_id: c.id, branch_id: v.branchId, equipment: v.equipment, service_ids: v.serviceIds, date_from: v.dateFrom, date_to: v.dateTo,
      reason: v.reason, author_name: s.name, affected: visits.length, notified, created_at: new Date(this.now).toISOString(), resolved_at: null,
    });
    await this.audit(s, 'outage_announced', c.id, null, { outageId: row.id, branchId: v.branchId, equipment: v.equipment, affected: visits.length, notified,
      prices: visits.map((j) => [j.id, visitValue(j)]),
    });
    return { id: row.id, affected: visits.length, patients: byPatient.size, notified };
  }

  async clinicOutages(s: Session, clinicId: string) {
    const { c, branches } = await this.outageScope(s, clinicId);
    const names = new Map(branches.map((b) => [b.id, b.name]));
    const today = todayLocal(this.now);
    const rows = s.role === 'doctor'
      ? (await this.deps.outages.active([c.id], today)).filter((o) => names.has(o.branch_id))
      : await this.deps.outages.byClinic(c.id, 30);
    const events = s.role === 'manager' && rows.length
      ? await this.deps.audit.movements(c.id, rows.map((o) => o.created_at).sort()[0]).catch(() => null)
      : null;
    return rows.map((o) => ({
      ...(s.role === 'manager' ? { impact: events ? outageImpact(o.id!, events) : null } : {}),
      id: o.id, branchId: o.branch_id, branchName: names.get(o.branch_id) ?? `Филиал №${o.branch_id}`, equipment: o.equipment,
      dateFrom: o.date_from, dateTo: o.date_to, reason: o.reason, affected: o.affected, notified: o.notified,
      active: !o.resolved_at && o.date_to >= today, resolvedAt: o.resolved_at, createdAt: o.created_at, author: o.author_name,
    }));
  }

  /** The machine is fixed: bookings on its services open again. Patients already told keep their own choice. */
  async resolveOutage(s: Session, clinicId: string, id: number) {
    const c = this.managerIn(s, clinicId);
    if (!(await this.deps.outages.resolve(c.id, id, new Date(this.now).toISOString()))) throw new HttpError(404, 'Открытой поломки с таким номером нет.', 'not_found');
    await this.audit(s, 'outage_resolved', c.id, null, { outageId: id });
    return { ok: true };
  }

  /** Reviews of the last `days` days: average, stars, tags, doctors and the latest comments, without authors. */
  async clinicReviews(s: Session, clinicId: string, days = 30) {
    if (!Number.isInteger(days) || days < 1 || days > 365) throw new HttpError(400, 'Период — от 1 до 365 дней.', 'validation');
    const c = this.managerIn(s, clinicId);
    const from = new Date(this.now - days * 86400_000).toISOString();
    const to = new Date(this.now + 60_000).toISOString();
    const rows: ReviewRow[] = await this.deps.reviews.byClinic(c.id, from, to, 1000);
    if (c.api.mode === 'demo') {
      const doctors = new Map<number, string>();
      for (const b of await c.api.branches()) for (const u of await c.api.users({ branch_id: b.id })) doctors.set(u.id, u.fullname);
      rows.push(...demoReviewRows(c.id, [...doctors], this.now, days));
    }
    return summarize(rows, days);
  }

  /** Seven days up to `to`: visits, no-shows, cancellations, revenue, top services and doctors, tips. */
  async clinicWeek(s: Session, clinicId: string, to = todayLocal(this.now), branchId?: number) {
    if (!isDate(to)) throw new HttpError(400, 'Дата в формате ГГГГ-ММ-ДД.', 'validation');
    const c = this.managerIn(s, clinicId);
    const branches = await this.branchScope(c, branchId);
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const date = addDays(to, -i);
      const journal = (await c.api.journal({ day: date, branch_id: branchId })).filter(
        (j) => tsToLocalDate(j.timefrom) === date && branches.includes(j.branch_id),
      );
      days.push({ date, journal });
    }
    const services = new Map<number, RawService>();
    for (const b of branches) for (const x of await c.api.services({ branch_id: b })) services.set(x.id, x);
    const people = await this.people(c, branches);
    const waiting = (await this.deps.waitlist.byClinic(c.id, todayLocal(this.now)).catch(() => [] as WaitEntry[])).filter((e) =>
      branches.includes(e.branch_id),
    );
    return {
      clinicId: c.id,
      clinicName: c.name,
      mode: c.api.mode,
      branchId: branchId ?? null,
      ...weekPulse(days, services, people, new Set(waiting.map((e) => e.phone)).size),
    };
  }
}
