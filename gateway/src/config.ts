/**
 * Builds the gateway from environment variables (same code for Node and Supabase Edge Functions).
 *
 * CLINICS            JSON array: [{"id":"samal","name":"...","token":"<MyDoc token>","countryId":1,"sourceId":21}]
 *                    A clinic with "demo": true uses the built-in demo data instead of the live API.
 *                    "sourceId" is optional: without it bookings take a source from the clinic's /patientsources.
 *                    Not set → both demo clinics.
 * DEMO_MODE          "1": seed demo logins and show passwords/codes on screen. Default: on when CLINICS is not set.
 * SESSION_SECRET     Signing key for sessions. On Supabase it may stay unset: the key is then derived
 *                    from the project's secret key. Required elsewhere outside demo mode.
 * SUPABASE_URL + SUPABASE_SECRET_KEYS (or the legacy SUPABASE_SERVICE_ROLE_KEY)
 *                    Set automatically inside Supabase Edge Functions. With them, logins and demo-clinic
 *                    state live in Postgres; without them, in memory (local development, tests).
 * ACCOUNTS           JSON: logins for live clinics, created at start-up if missing (links and e-mail kept up to date,
 *                    a changed password is never overwritten). Doctors and owners have no phones in MyDoc, so the
 *                    clinic names them here:
 *                    [{"phone":"77001234567","role":"doctor","password":"…","name":"…","links":{"clinic":436},
 *                      "email":"…","demo":true,"label":"…"}]
 *                    "demo": true also lists the login on the sign-in screen (test clinics only).
 * MYDOC_LOGINS       Private clinic accounts. JSON array of {phone, role, passwordHash, clinicId, id}.
 *                    The gateway rechecks the patient phone or staff username against this MyDoc ID.
 * DEMO_TRAFFIC       "0": demo clinics start with only the scripted visits (tests). Default: a lived-in schedule
 *                    with background patients, so the clinic dashboard has numbers to show.
 * GREEN_API_INSTANCE, GREEN_API_TOKEN       WhatsApp delivery of passwords and codes.
 * WHATSAPP_ALLOW     Comma-separated phones. In demo mode WhatsApp messages go only to these numbers (the team's
 *                    phones): demo data uses made-up numbers that may belong to real people. Others see the code
 *                    on screen. Outside demo mode everyone gets messages and nothing is shown on screen.
 * MYDOC_BASE_URL     Default https://api.my-doc.kz/api
 * CANCEL_MIN_HOURS   Default 2.  SESSION_TTL_HOURS  Default 12.
 */

import { Gateway } from './service.ts';
import { MemoryChats, SupabaseChats } from './chats.ts';
import type { ChatStore } from './chats.ts';
import { MemoryProtocols, SupabaseProtocols } from './protocols.ts';
import type { ProtocolStore } from './protocols.ts';
import { Dictation } from './dictation.ts';
import type { Structurer } from './dictation.ts';
import { MemoryOutages, SupabaseOutages } from './outages.ts';
import type { OutageStore } from './outages.ts';
import { MemoryProfiles, SupabaseProfiles } from './profiles.ts';
import type { ProfileStore } from './profiles.ts';
import { MemoryFamily, SupabaseFamily } from './family.ts';
import { MemoryScreening, SupabaseScreening } from './screening.ts';
import type { ScreeningStore } from './screening.ts';
import type { FamilyStore } from './family.ts';
import type { BranchContact, ClinicRuntime } from './service.ts';
import type { MyDocApi } from './mydoc/api.ts';
import { RealMyDoc } from './mydoc/real.ts';
import { MockMyDoc } from './mydoc/mock.ts';
import { PersistentDemoMyDoc, SupabaseDemoStateStore } from './mydoc/persistent.ts';
import type { DemoStateStore } from './mydoc/persistent.ts';
import { SupabaseMyDocCache } from './mydoc/sharedcache.ts';
import { DEMO_ACCOUNTS, DEMO_CLINICS, DEMO_CONTACTS } from './mydoc/fixtures.ts';
import { BookingLocks } from './booking-locks.ts';
import { MemoryStore, SupabaseStore } from './store.ts';
import type { AccountStore } from './store.ts';
import { MemoryWaitlist, SupabaseWaitlist } from './waitlist.ts';
import type { WaitlistStore } from './waitlist.ts';
import { MemoryLimits, SupabaseLimits } from './limits.ts';
import type { LimitStore } from './limits.ts';
import { MemoryAudit, SupabaseAudit } from './audit.ts';
import { MemoryReviews, SupabaseReviews } from './reviews.ts';
import type { ReviewStore } from './reviews.ts';
import { MemoryNews, SupabaseNews } from './news.ts';
import { MemoryQueue, SupabaseQueue, type QueueStore } from './queue.ts';
import type { NewsStore } from './news.ts';
import { MemoryGuardians, SupabaseGuardians } from './guardians.ts';
import type { GuardianStore } from './guardians.ts';
import type { AuditLog } from './audit.ts';
import { AllowListSender, GreenApiSender, NoopSender } from './sender.ts';
import type { MessageSender } from './sender.ts';
import { Postgrest, supabaseCredsFromEnv } from './supabase.ts';
import { hashPassword, normPhone } from './crypto.ts';

export type Env = Record<string, string | undefined>;

type ClinicConfig = {
  id: string;
  name: string;
  token?: string;
  demo?: boolean;
  countryId?: number;
  sourceId?: number;
  /** Optional contacts of the branches: [{"id":1,"address":"...","phone":"+7...","hours":"...","lat":43.2,"lon":76.9}]. */
  branches?: ({ id: number } & BranchContact)[];
};

/** Keeps only well-formed branch contacts from CLINICS: an address, and a map point only when both numbers are sane. */
function contactsFrom(list: ClinicConfig['branches']): Record<number, BranchContact> {
  const out: Record<number, BranchContact> = {};
  for (const b of Array.isArray(list) ? list : []) {
    if (!Number.isInteger(b?.id) || typeof b.address !== 'string' || !b.address.trim()) continue;
    const point = typeof b.lat === 'number' && typeof b.lon === 'number' && Math.abs(b.lat) <= 90 && Math.abs(b.lon) <= 180;
    const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    out[b.id] = { address: b.address.trim(), phone: text(b.phone), whatsapp: text(b.whatsapp), hours: text(b.hours), lat: point ? b.lat : null, lon: point ? b.lon : null };
  }
  return out;
}

type ExtraAccount = {
  phone: string;
  role: 'patient' | 'doctor' | 'manager';
  password: string;
  passwordHash?: string;
  name: string;
  links: Record<string, number>;
  email?: string;
  demo?: boolean;
  label?: string;
};

function parseAccounts(raw: string | undefined): ExtraAccount[] {
  if (!raw) return [];
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    throw new Error('ACCOUNTS must be a JSON array');
  }
  if (!Array.isArray(list)) throw new Error('ACCOUNTS must be a JSON array');
  return list.map((a, i) => {
    const phone = normPhone(a?.phone);
    if (!/^7\d{10}$/.test(phone)) throw new Error(`ACCOUNTS[${i}]: phone must be +7 and 10 digits`);
    if (!['patient', 'doctor', 'manager'].includes(a.role)) throw new Error(`ACCOUNTS[${i}]: role is patient, doctor or manager`);
    if (typeof a.password !== 'string' || a.password.length < 6) throw new Error(`ACCOUNTS[${i}]: password of 6+ characters`);
    return {
      phone,
      role: a.role,
      password: a.password,
      name: String(a.name ?? ''),
      links: a.links && typeof a.links === 'object' ? a.links : {},
      email: typeof a.email === 'string' ? a.email.trim().toLowerCase() : undefined,
      demo: a.demo === true,
      label: typeof a.label === 'string' ? a.label : undefined,
    };
  });
}

export type GatewayOptions = {
  /** Public deployment. Ignore demo clinics, public test credentials and demo code delivery. */
  liveOnly?: boolean;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** Overrides for tests: account storage and demo-clinic state storage. */
  store?: AccountStore;
  demoStore?: DemoStateStore;
  waitlist?: WaitlistStore;
  limits?: LimitStore;
  audit?: AuditLog;
  reviews?: ReviewStore;
  news?: NewsStore;
  queue?: QueueStore;
  guardians?: GuardianStore;
  chats?: ChatStore;
  protocols?: ProtocolStore;
  dictation?: Structurer;
  outages?: OutageStore;
  profiles?: ProfileStore;
  family?: FamilyStore;
  screening?: ScreeningStore;
  sender?: MessageSender;
  /** Runs warm-up reads after the answer is sent. Only the cloud entry sets it. */
  background?: (job: Promise<unknown>) => void;
};

export function createGateway(env: Env, opts: GatewayOptions = {}) {
  const now = opts.now ?? Date.now;
  let configs: ClinicConfig[];
  if (env.CLINICS) {
    try {
      configs = JSON.parse(env.CLINICS);
    } catch {
      throw new Error('CLINICS must be a JSON array');
    }
    if (!Array.isArray(configs) || !configs.length) throw new Error('CLINICS must be a non-empty JSON array');
  } else {
    configs = DEMO_CLINICS.map((c) => ({ id: c.id, name: c.name, demo: true }));
  }
  if (opts.liveOnly) {
    configs = configs.filter((c) => !c.demo && typeof c.token === 'string' && c.token.trim());
    if (!configs.length) throw new Error('CLINICS needs a live MyDoc connection');
  }
  const demo = !opts.liveOnly && (env.DEMO_MODE ?? (env.CLINICS ? '0' : '1')) === '1';
  const traffic = env.DEMO_TRAFFIC !== '0';

  const creds = supabaseCredsFromEnv(env);
  const demoStore = opts.demoStore ?? (creds ? new SupabaseDemoStateStore(creds, opts.fetchImpl) : undefined);

  const clinics: ClinicRuntime[] = configs.map((cfg) => {
    if (!cfg.id || !cfg.name) throw new Error('Each clinic needs "id" and "name"');
    let api: MyDocApi;
    if (cfg.token) {
      // Cloud workers live for seconds: keep MyDoc answers in the database, sealed, so the next worker does not start cold.
      const shared = creds ? new SupabaseMyDocCache(creds, cfg.id, env.SESSION_SECRET ?? creds.key, opts.fetchImpl) : undefined;
      api = new RealMyDoc({ token: cfg.token, baseUrl: env.MYDOC_BASE_URL, fetchImpl: opts.fetchImpl, now, shared });
    } else if (cfg.demo) {
      const seed = DEMO_CLINICS.find((d) => d.id === cfg.id)?.seed;
      if (!seed) throw new Error(`Demo clinic "${cfg.id}" not found; use one of: ${DEMO_CLINICS.map((d) => d.id).join(', ')}`);
      // In the cloud every request may land in a different isolate: keep demo state in Postgres there.
      api = demoStore ? new PersistentDemoMyDoc(cfg.id, seed, demoStore, now, 2000, traffic) : new MockMyDoc(seed, now, undefined, traffic);
    } else {
      throw new Error(`Clinic "${cfg.id}" has neither a token nor "demo": true`);
    }
    const contacts = cfg.branches ? contactsFrom(cfg.branches) : cfg.demo ? DEMO_CONTACTS[cfg.id] ?? {} : {};
    return { id: cfg.id, name: cfg.name, api, countryId: cfg.countryId ?? 1, sourceId: cfg.sourceId, contacts };
  });

  // The public demo secret is only for local runs: in the cloud sessions are signed with a key
  // derived from the project's secret key, which never leaves the server.
  const secret = env.SESSION_SECRET ?? (creds ? `mydoc-session:${creds.key}` : demo ? 'demo-only-session-secret' : '');
  if (!secret || secret.length < 16) throw new Error('SESSION_SECRET (16+ chars) is required outside demo mode');

  const store = opts.store ?? (creds ? new SupabaseStore(creds, opts.fetchImpl) : new MemoryStore());
  const waitlist = opts.waitlist ?? (creds ? new SupabaseWaitlist(creds, opts.fetchImpl) : new MemoryWaitlist());
  const limits = opts.limits ?? (creds ? new SupabaseLimits(creds, opts.fetchImpl) : new MemoryLimits());
  const audit = opts.audit ?? (creds ? new SupabaseAudit(creds, opts.fetchImpl) : new MemoryAudit());
  const reviews = opts.reviews ?? (creds ? new SupabaseReviews(creds, opts.fetchImpl) : new MemoryReviews());
  const news = opts.news ?? (creds ? new SupabaseNews(creds, opts.fetchImpl) : new MemoryNews());
  const guardians = opts.guardians ?? (creds ? new SupabaseGuardians(creds, opts.fetchImpl) : new MemoryGuardians());
  const chats = opts.chats ?? (creds ? new SupabaseChats(creds, opts.fetchImpl) : new MemoryChats());
  const protocols = opts.protocols ?? (creds ? new SupabaseProtocols(creds, opts.fetchImpl) : new MemoryProtocols(now));
  const green =
    env.GREEN_API_INSTANCE && env.GREEN_API_TOKEN ? new GreenApiSender(env.GREEN_API_INSTANCE.trim(), env.GREEN_API_TOKEN.trim(), env.GREEN_API_URL, opts.fetchImpl) : null;
  const allow = (env.WHATSAPP_ALLOW ?? '')
    .split(',')
    .map((p) => normPhone(p))
    .filter((p) => /^7\d{10}$/.test(p));
  const sender = opts.sender ?? (green ? (demo ? new AllowListSender(green, allow) : green) : new NoopSender());

  const extra = parseAccounts(env.ACCOUNTS).filter((a) => !opts.liveOnly || !a.demo);
  const bindings = new Map<string, { clinicId: string; id: number }>();
  if (opts.liveOnly && env.MYDOC_LOGINS) {
    let entries;
    try { entries = JSON.parse(env.MYDOC_LOGINS); } catch { throw new Error('Invalid MYDOC_LOGINS JSON'); }
    if (!Array.isArray(entries)) throw new Error('MYDOC_LOGINS must be an array');
    for (const item of entries) {
      const phone = normPhone(item?.phone);
      const { role, passwordHash, clinicId, id } = item ?? {};
      if (!/^7\d{10}$/.test(phone) || !['doctor', 'manager', 'patient'].includes(role) ||
          !Number.isSafeInteger(id) || id < 1 || !clinics.some(c => c.id === clinicId) ||
          typeof passwordHash !== 'string' || !/^pbkdf2\$[1-9]\d{4,5}\$[a-f0-9]{32}\$[a-f0-9]{64}$/.test(passwordHash) ||
          extra.some(a => a.role === role && a.phone === phone)) {
        throw new Error('Invalid or duplicate MYDOC_LOGINS account');
      }
      bindings.set(`${role}:${phone}`, { clinicId, id });
      extra.push({ role, phone, passwordHash, password: '', name: '', links: { [clinicId]: id } });
    }
  }
  const demoClinicIds = new Set(clinics.filter((c) => c.api.mode === 'demo').map((c) => c.id));
  const demoAccounts = DEMO_ACCOUNTS.filter((a) => a.role === 'patient' || Object.keys(a.links).some((id) => demoClinicIds.has(id))).map((a) => ({
    role: a.role,
    phone: a.phone,
    password: a.password,
    label: a.label,
    email: a.email ?? null,
  }));

  const gateway = new Gateway({
    clinics,
    queue: opts.queue ?? (creds ? new SupabaseQueue(creds, opts.fetchImpl) : new MemoryQueue()),
    bookingLocks: new BookingLocks(creds ? new Postgrest(creds, opts.fetchImpl) : undefined),
    doctorLinks: [
      ...extra.filter((a) => a.role === 'doctor').map((a) => a.links),
      ...DEMO_ACCOUNTS.filter((a) => a.role === 'doctor').map((a) =>
        Object.fromEntries(Object.entries(a.links).filter(([id]) => demoClinicIds.has(id)))),
    ],
    store,
    waitlist,
    limits,
    audit,
    reviews,
    news,
    guardians,
    chats,
    protocols,
    dictation: opts.dictation ?? Dictation.fromKey(env.ANTHROPIC_API_KEY),
    family: opts.family ?? (creds ? new SupabaseFamily(creds, opts.fetchImpl) : new MemoryFamily()),
    screening: opts.screening ?? (creds ? new SupabaseScreening(creds, opts.fetchImpl) : new MemoryScreening()),
    profiles: opts.profiles ?? (creds ? new SupabaseProfiles(creds, opts.fetchImpl) : new MemoryProfiles()),
    outages: opts.outages ?? (creds ? new SupabaseOutages(creds, opts.fetchImpl) : new MemoryOutages()),
    sender,
    // Tokens and outstanding OTPs issued in the mixed demo environment cannot authorize live access.
    secret: opts.liveOnly ? `live-only:v1:${secret}` : secret,
    liveLogins: opts.liveOnly ? new Set(extra.map((a) => `${a.role}:${a.phone}`)) : undefined,
    bindings,
    background: opts.background,
    demo,
    now,
    cancelMinHours: Number(env.CANCEL_MIN_HOURS ?? 2),
    sessionTtlSec: Number(env.SESSION_TTL_HOURS ?? 12) * 3600,
    demoAccounts: [
      ...(demoClinicIds.size ? demoAccounts : []),
      // Test logins of live (test) clinics, marked "demo" in ACCOUNTS.
      ...extra.filter((a) => a.demo).map((a) => ({ role: a.role, phone: a.phone, password: a.password, label: a.label ?? a.name, email: a.email ?? null })),
    ],
  });

  // Seeding runs once per process; if the database is briefly unavailable, the next request retries it.
  let seeding: Promise<void> | null = null;
  const ready = (): Promise<void> => {
    if (!demo && !extra.length) return Promise.resolve();
    seeding ??= (async () => {
      if (demo) await seedDemoAccounts(store, clinics);
      await seedExtraAccounts(store, clinics, extra);
    })().catch((e) => {
      seeding = null;
      throw e;
    });
    return seeding;
  };
  return { gateway, ready };
}

/** Creates the documented demo logins for demo clinics, without overwriting changed passwords. */
async function seedDemoAccounts(store: AccountStore, clinics: ClinicRuntime[]) {
  const demoIds = new Set(clinics.filter((c) => c.api.mode === 'demo').map((c) => c.id));
  if (!demoIds.size) return;
  for (const a of DEMO_ACCOUNTS) {
    const links = Object.fromEntries(Object.entries(a.links).filter(([id]) => demoIds.has(id)));
    if (a.role !== 'patient' && !Object.keys(links).length) continue;
    const existing = await store.get(a.phone, a.role);
    if (existing) {
      // Accounts created before staff e-mail existed get their demo address; the password stays as it is.
      if (a.email && existing.email !== a.email) await store.put({ ...existing, email: a.email });
      continue;
    }
    await store.put({ phone: a.phone, role: a.role, password_hash: await hashPassword(a.password), links, display_name: a.name, email: a.email ?? null });
  }
}

/** Ordinary ACCOUNTS retain their passwords. Explicitly managed hashes follow the clinic's configuration. */
async function seedExtraAccounts(store: AccountStore, clinics: ClinicRuntime[], list: ExtraAccount[]) {
  const known = new Set(clinics.map((c) => c.id));
  for (const a of list) {
    const links = Object.fromEntries(Object.entries(a.links).filter(([id]) => known.has(id)));
    if (a.role !== 'patient' && !Object.keys(links).length) continue;
    const existing = await store.get(a.phone, a.role);
    if (existing) {
      const password_hash = a.passwordHash ?? existing.password_hash;
      const same = JSON.stringify(existing.links) === JSON.stringify(links) && (existing.email ?? null) === (a.email ?? null)
        && existing.display_name === a.name && existing.password_hash === password_hash;
      if (!same) await store.put({ ...existing, password_hash, links, email: a.email ?? null, display_name: a.name });
      continue;
    }
    await store.put({ phone: a.phone, role: a.role, password_hash: a.passwordHash ?? await hashPassword(a.password), links, display_name: a.name, email: a.email ?? null });
  }
}
