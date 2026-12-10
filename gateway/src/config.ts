/**
 * Builds the gateway from environment variables (same code for Node and Supabase Edge Functions).
 *
 * CLINICS            JSON array: [{"id":"samal","name":"...","token":"<MyDoc token>","countryId":1,"sourceId":21}]
 *                    A clinic with "demo": true uses the built-in demo data instead of the live API.
 *                    Not set → both demo clinics.
 * DEMO_MODE          "1": seed demo logins and show passwords/codes on screen. Default: on when CLINICS is not set.
 * SESSION_SECRET     Signing key for sessions. On Supabase it may stay unset: the key is then derived
 *                    from the project's secret key. Required elsewhere outside demo mode.
 * SUPABASE_URL + SUPABASE_SECRET_KEYS (or the legacy SUPABASE_SERVICE_ROLE_KEY)
 *                    Set automatically inside Supabase Edge Functions. With them, logins and demo-clinic
 *                    state live in Postgres; without them, in memory (local development, tests).
 * DEMO_TRAFFIC       "0": demo clinics start with only the scripted visits (tests). Default: a lived-in schedule
 *                    with background patients, so the clinic dashboard has numbers to show.
 * GREEN_API_INSTANCE, GREEN_API_TOKEN       WhatsApp delivery of passwords and codes.
 * MYDOC_BASE_URL     Default https://api.my-doc.kz/api
 * CANCEL_MIN_HOURS   Default 2.  SESSION_TTL_HOURS  Default 12.
 */

import { Gateway } from './service.ts';
import type { ClinicRuntime } from './service.ts';
import type { MyDocApi } from './mydoc/api.ts';
import { RealMyDoc } from './mydoc/real.ts';
import { MockMyDoc } from './mydoc/mock.ts';
import { PersistentDemoMyDoc, SupabaseDemoStateStore } from './mydoc/persistent.ts';
import type { DemoStateStore } from './mydoc/persistent.ts';
import { DEMO_ACCOUNTS, DEMO_CLINICS } from './mydoc/fixtures.ts';
import { MemoryStore, SupabaseStore } from './store.ts';
import type { AccountStore } from './store.ts';
import { MemoryWaitlist, SupabaseWaitlist } from './waitlist.ts';
import type { WaitlistStore } from './waitlist.ts';
import { GreenApiSender, NoopSender } from './sender.ts';
import type { MessageSender } from './sender.ts';
import { supabaseCredsFromEnv } from './supabase.ts';
import { hashPassword } from './crypto.ts';

export type Env = Record<string, string | undefined>;

type ClinicConfig = { id: string; name: string; token?: string; demo?: boolean; countryId?: number; sourceId?: number };

export type GatewayOptions = {
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** Overrides for tests: account storage and demo-clinic state storage. */
  store?: AccountStore;
  demoStore?: DemoStateStore;
  waitlist?: WaitlistStore;
  sender?: MessageSender;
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
  const demo = (env.DEMO_MODE ?? (env.CLINICS ? '0' : '1')) === '1';
  const traffic = env.DEMO_TRAFFIC !== '0';

  const creds = supabaseCredsFromEnv(env);
  const demoStore = opts.demoStore ?? (creds ? new SupabaseDemoStateStore(creds, opts.fetchImpl) : undefined);

  const clinics: ClinicRuntime[] = configs.map((cfg) => {
    if (!cfg.id || !cfg.name) throw new Error('Each clinic needs "id" and "name"');
    let api: MyDocApi;
    if (cfg.token) {
      api = new RealMyDoc({ token: cfg.token, baseUrl: env.MYDOC_BASE_URL, fetchImpl: opts.fetchImpl, now });
    } else if (cfg.demo) {
      const seed = DEMO_CLINICS.find((d) => d.id === cfg.id)?.seed;
      if (!seed) throw new Error(`Demo clinic "${cfg.id}" not found; use one of: ${DEMO_CLINICS.map((d) => d.id).join(', ')}`);
      // In the cloud every request may land in a different isolate: keep demo state in Postgres there.
      api = demoStore ? new PersistentDemoMyDoc(cfg.id, seed, demoStore, now, 2000, traffic) : new MockMyDoc(seed, now, undefined, traffic);
    } else {
      throw new Error(`Clinic "${cfg.id}" has neither a token nor "demo": true`);
    }
    return { id: cfg.id, name: cfg.name, api, countryId: cfg.countryId ?? 1, sourceId: cfg.sourceId ?? 21 };
  });

  // The public demo secret is only for local runs: in the cloud sessions are signed with a key
  // derived from the project's secret key, which never leaves the server.
  const secret = env.SESSION_SECRET ?? (creds ? `mydoc-session:${creds.key}` : demo ? 'demo-only-session-secret' : '');
  if (!secret || secret.length < 16) throw new Error('SESSION_SECRET (16+ chars) is required outside demo mode');

  const store = opts.store ?? (creds ? new SupabaseStore(creds, opts.fetchImpl) : new MemoryStore());
  const waitlist = opts.waitlist ?? (creds ? new SupabaseWaitlist(creds, opts.fetchImpl) : new MemoryWaitlist());
  const sender =
    opts.sender ??
    (env.GREEN_API_INSTANCE && env.GREEN_API_TOKEN
      ? new GreenApiSender(env.GREEN_API_INSTANCE, env.GREEN_API_TOKEN, env.GREEN_API_URL, opts.fetchImpl)
      : new NoopSender());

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
    store,
    waitlist,
    sender,
    secret,
    demo,
    now,
    cancelMinHours: Number(env.CANCEL_MIN_HOURS ?? 2),
    sessionTtlSec: Number(env.SESSION_TTL_HOURS ?? 12) * 3600,
    demoAccounts: demoClinicIds.size ? demoAccounts : [],
  });

  // Seeding runs once per process; if the database is briefly unavailable, the next request retries it.
  let seeding: Promise<void> | null = null;
  const ready = (): Promise<void> => {
    if (!demo) return Promise.resolve();
    seeding ??= seedDemoAccounts(store, clinics).catch((e) => {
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
