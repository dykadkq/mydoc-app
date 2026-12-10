import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Postgrest, authHeaders, supabaseCredsFromEnv } from '../src/supabase.ts';
import { SupabaseDemoStateStore } from '../src/mydoc/persistent.ts';
import { SupabaseStore } from '../src/store.ts';
import { SupabaseWaitlist } from '../src/waitlist.ts';
import { MockMyDoc } from '../src/mydoc/mock.ts';
import { DEMO_CLINICS } from '../src/mydoc/fixtures.ts';
import { createGateway } from '../src/config.ts';
import { NOW } from './helpers.ts';

type Call = { url: string; method: string; headers: Record<string, string>; body?: string };

function fakeFetch(answer: (c: Call) => { status: number; body?: unknown }) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const c: Call = { url, method: init.method ?? 'GET', headers: init.headers as Record<string, string>, body: init.body as string | undefined };
    calls.push(c);
    const a = answer(c);
    return new Response(a.body === undefined ? null : JSON.stringify(a.body), { status: a.status });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const CREDS = { url: 'https://ref.supabase.co', key: 'sb_secret_TESTONLY' };

test('credentials prefer the new secret key and fall back to the legacy one', () => {
  assert.deepEqual(
    supabaseCredsFromEnv({ SUPABASE_URL: 'https://ref.supabase.co/', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_a"}', SUPABASE_SERVICE_ROLE_KEY: 'eyJ.legacy' }),
    { url: 'https://ref.supabase.co', key: 'sb_secret_a' },
  );
  assert.equal(supabaseCredsFromEnv({ SUPABASE_URL: 'https://ref.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'eyJ.legacy' })?.key, 'eyJ.legacy');
  assert.equal(supabaseCredsFromEnv({ SUPABASE_SECRET_KEYS: '{"default":"sb_secret_a"}' }), null);
});

test('new secret keys never go into the Authorization header', () => {
  assert.deepEqual(authHeaders('sb_secret_a'), { apikey: 'sb_secret_a' });
  assert.deepEqual(authHeaders('eyJ.legacy'), { apikey: 'eyJ.legacy', Authorization: 'Bearer eyJ.legacy' });
});

test('database errors never carry phone numbers from the query string', async () => {
  const { fetchImpl } = fakeFetch(() => ({ status: 500, body: { message: 'boom' } }));
  const store = new SupabaseStore(CREDS, fetchImpl);
  await assert.rejects(store.get('77000000001', 'patient'), (e: unknown) => e instanceof Error && !e.message.includes('77000000001') && e.message.includes('/app_accounts'));
});

test('demo state saves with an optimistic version check', async () => {
  const snapshot = new MockMyDoc(DEMO_CLINICS[0].seed, () => NOW).snapshot();
  const won = fakeFetch(() => ({ status: 200, body: [{ version: 4 }] }));
  assert.equal(await new SupabaseDemoStateStore(CREDS, won.fetchImpl).save('samal', snapshot, 3), true);
  assert.equal(won.calls[0].method, 'PATCH');
  assert.ok(won.calls[0].url.includes('clinic_id=eq.samal') && won.calls[0].url.includes('version=eq.3'));
  assert.equal(JSON.parse(won.calls[0].body!).version, 4);
  assert.deepEqual(won.calls[0].headers.apikey, 'sb_secret_TESTONLY');
  assert.equal(won.calls[0].headers.Authorization, undefined);

  const lost = fakeFetch(() => ({ status: 200, body: [] }));
  assert.equal(await new SupabaseDemoStateStore(CREDS, lost.fetchImpl).save('samal', snapshot, 3), false);

  const inserted = fakeFetch(() => ({ status: 409, body: { code: '23505' } }));
  assert.equal(await new SupabaseDemoStateStore(CREDS, inserted.fetchImpl).save('samal', snapshot, null), false, 'another isolate inserted first');
});

test('in the cloud sessions are not signed with the public demo secret', () => {
  const { fetchImpl } = fakeFetch(() => ({ status: 200, body: [] }));
  const cloud = createGateway({ SUPABASE_URL: 'https://ref.supabase.co', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}' }, { fetchImpl });
  assert.notEqual(cloud.gateway.deps.secret, 'demo-only-session-secret');
  assert.ok(cloud.gateway.deps.secret.length >= 16);
  const local = createGateway({});
  assert.equal(local.gateway.deps.secret, 'demo-only-session-secret');
});

test('Postgrest client parses JSON and empty answers', async () => {
  const { fetchImpl } = fakeFetch((c) => (c.method === 'GET' ? { status: 200, body: [{ a: 1 }] } : { status: 204 }));
  const db = new Postgrest(CREDS, fetchImpl);
  assert.deepEqual(await db.call('GET', '/t?x=eq.1'), [{ a: 1 }]);
  assert.equal(await db.call('DELETE', '/t?x=eq.1'), null);
});

test('waiting list keeps one request per patient, doctor, service and day', async () => {
  const row = { id: '3f0c2b1a-7d4e-4c5b-9a8f-1e2d3c4b5a69', phone: '77000000001', clinic_id: 'bereke', branch_id: 1, doctor_id: 22, service_id: 601, date: '2026-12-10', created_at: 'now', notified_at: null };
  const { calls, fetchImpl } = fakeFetch((c) => ({ status: c.method === 'POST' ? 201 : 200, body: [row] }));
  const w = new SupabaseWaitlist(CREDS, fetchImpl);
  const added = await w.add({ phone: '77000000001', clinic_id: 'bereke', branch_id: 1, doctor_id: 22, service_id: 601, date: '2026-12-10' });
  assert.equal(added.id, row.id);
  assert.equal(calls[0].method, 'POST');
  assert.ok(calls[0].url.endsWith('/rest/v1/waitlist?on_conflict=phone,clinic_id,doctor_id,service_id,date'));
  assert.match(calls[0].headers.Prefer, /resolution=merge-duplicates/);

  assert.equal(await w.remove('77000000001', row.id), true);
  assert.ok(calls[1].url.includes(`id=eq.${row.id}`) && calls[1].url.includes('phone=eq.77000000001'), 'a patient removes only their own request');
  await w.markNotified([row.id], '2026-12-09T05:00:00.000Z');
  assert.equal(calls[2].method, 'PATCH');
  assert.ok(calls[2].url.includes(`id=in.(${row.id})`));

  const failing = new SupabaseWaitlist(CREDS, fakeFetch(() => ({ status: 500, body: { message: 'boom' } })).fetchImpl);
  await assert.rejects(failing.byPhone('77000000001'), (e: unknown) => e instanceof Error && !e.message.includes('77000000001'));
});
