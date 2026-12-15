/** Sign-in limits shared by every isolate, and the audit log of work with patient data. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOW, setup, TODAY } from './helpers.ts';
import { MemoryStore } from '../src/store.ts';
import { MemoryLimits } from '../src/limits.ts';
import type { Limit } from '../src/limits.ts';
import { MemoryAudit } from '../src/audit.ts';

test('five wrong passwords lock the login in every isolate, and no phone number lands in the limits table', async () => {
  const keys: string[] = [];
  const limits = new (class extends MemoryLimits {
    override async put(key: string, v: Limit) {
      keys.push(key);
      return super.put(key, v);
    }
  })();
  const shared = { store: new MemoryStore(), limits };
  const a = setup({}, undefined, shared);
  const b = setup({}, undefined, shared);
  for (let i = 0; i < 5; i++) {
    const r = await (i % 2 ? a : b).call('POST', '/auth/login', { body: { login: '77000000001', password: 'nope' } });
    assert.equal(r.status, 401);
  }
  // The lock set by the failures above holds in an isolate that saw only some of them.
  const locked = await a.call('POST', '/auth/login', { body: { login: '77000000001', password: 'demo2026' } });
  assert.equal(locked.status, 429);
  assert.ok(keys.length > 0 && keys.every((k) => /^[0-9a-f]{64}$/.test(k)), 'keys are hashes');
});

test('a WhatsApp code cannot be re-sent within a minute from another isolate', async () => {
  const shared = { store: new MemoryStore(), limits: new MemoryLimits() };
  const a = setup({}, undefined, shared);
  const b = setup({}, undefined, shared);
  assert.equal((await a.call('POST', '/auth/code', { body: { login: '77000000004' } })).status, 200);
  assert.equal((await b.call('POST', '/auth/code', { body: { login: '77000000004' } })).status, 429);
});

test('the owner sees who opened a card or saved a protocol, with patients as numbers only', async () => {
  const audit = new MemoryAudit();
  const { call, login } = setup({}, undefined, { audit });
  const doc = await login('doctor', '77000000002');
  const day = (await call('GET', `/doctor/clinics/samal/schedule?date=${TODAY}`, { token: doc })).body;
  const appt = day.appointments.find((x: any) => x.patient.id === 124);
  assert.equal((await call('GET', '/doctor/clinics/samal/patients/124', { token: doc })).status, 200);
  const values = { complaints: 'Головная боль', state: 'удовлетворительное', diagnosis: 'Мигрень', recommendations: 'Сон 8 часов' };
  assert.equal((await call('POST', '/doctor/clinics/samal/protocols', { token: doc, body: { appointmentId: appt.id, templateId: 'consult_general', values } })).status, 200);

  const owner = await login('manager', '77000000009');
  const log = await call('GET', '/manager/clinics/samal/audit', { token: owner });
  assert.equal(log.status, 200, JSON.stringify(log.body));
  assert.deepEqual(log.body.map((e: any) => e.action), ['protocol_saved', 'card_opened'], 'newest first');
  assert.equal(log.body[0].actor, 'Ахметова Д. С.');
  assert.equal(log.body[0].patientId, 124);
  assert.ok(!JSON.stringify(log.body).includes('Оспанов'), 'no patient names for the owner');
  assert.ok(audit.rows.some((r) => r.action === 'login' && r.actor_role === 'doctor'), 'sign-ins are logged too');

  assert.equal((await call('GET', '/manager/clinics/samal/audit', { token: doc })).status, 403);
});

test('demo mode sends WhatsApp only to allowed numbers; others see the code on screen', async () => {
  const { createGateway } = await import('../src/config.ts');
  const { createHandler } = await import('../src/app.ts');
  const { NOW } = await import('./helpers.ts');
  const sent: string[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    if (String(url).includes('/sendMessage/')) sent.push(JSON.parse(String(init.body)).chatId);
    return new Response('{"idMessage":"1"}', { status: 200 });
  }) as unknown as typeof fetch;
  const env = { DEMO_TRAFFIC: '0', GREEN_API_INSTANCE: '7201000001', GREEN_API_TOKEN: 'test-token', WHATSAPP_ALLOW: '+7 700 000 00 04' };
  const { gateway, ready } = createGateway(env, { now: () => NOW, store: new MemoryStore(), fetchImpl });
  const handle = createHandler(gateway, ready);
  const ask = async (login: string) => (await handle(new Request('http://t/api/auth/code', { method: 'POST', body: JSON.stringify({ login }) }))).json();

  const allowed = await ask('77000000004');
  assert.deepEqual(sent, ['77000000004@c.us'], 'the team phone gets a real message');
  assert.equal(allowed.demoCode, undefined, 'and no code on screen: it is read from WhatsApp');

  const other = await ask('77000000002');
  assert.equal(sent.length, 1, 'made-up demo numbers never get messages');
  assert.match(other.demoCode, /^\d{6}$/);
});

test('an oversized request body is refused before it is parsed', async () => {
  const { call } = setup();
  const big = await call('POST', '/auth/code', { body: { login: '77000000001', pad: 'x'.repeat(130 * 1024) } });
  assert.equal(big.status, 413);
  assert.equal(big.body.error.code, 'too_large');
});

test('legacy doctor codes and patient passwords share the hourly cap with sign-in codes', async () => {
  let t = NOW;
  const { call } = setup({}, () => t);
  const statuses: number[] = [];
  for (let i = 0; i < 7; i++) {
    statuses.push((await call('POST', '/auth/doctor/code', { body: { phone: '77000000004' } })).status);
    t += 61_000;
  }
  assert.ok(statuses.slice(0, 5).every((s) => s === 200), JSON.stringify(statuses));
  assert.equal(statuses[5], 429, 'the sixth code within an hour is refused');
  const pw: number[] = [];
  for (let i = 0; i < 7; i++) {
    pw.push((await call('POST', '/auth/patient/password', { body: { phone: '77000000003' } })).status);
    t += 61_000;
  }
  assert.equal(pw[5], 429, JSON.stringify(pw));
});

test('login_locked audit row hashes the identifier instead of storing raw phone numbers', async () => {
  const audit = new MemoryAudit();
  const { call } = setup({}, undefined, { audit });
  for (let i = 0; i < 5; i++) {
    assert.equal((await call('POST', '/auth/login', { body: { login: '77000000001', password: 'wrong' } })).status, 401);
  }
  const locked = audit.rows.find((r) => r.action === 'login_locked');
  assert.ok(locked, 'lockout audited');
  assert.match(locked.actor_phone, /^hash:[0-9a-f]{12}$/);
  assert.ok(!locked.actor_phone.includes('77000000001'));
});

test('streamed body over 128 KB without Content-Length is rejected and security headers are set', async () => {
  const { createGateway } = await import('../src/config.ts');
  const { createHandler } = await import('../src/app.ts');
  const { gateway, ready } = createGateway({}, { now: () => NOW });
  const handle = createHandler(gateway, ready);
  const ok = await handle(new Request('http://t/api/health'));
  assert.equal(ok.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(ok.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(ok.headers.get('x-frame-options'), 'DENY');
  const chunk = new TextEncoder().encode('a'.repeat(40 * 1024));
  const stream = new ReadableStream({
    start(ctrl) {
      for (let i = 0; i < 5; i++) ctrl.enqueue(chunk);
      ctrl.close();
    },
  });
  const res = await handle(new Request('http://t/api/auth/code', { method: 'POST', body: stream, duplex: 'half' } as RequestInit));
  assert.equal(res.status, 413);
});

test('warmClinics throttle is shared across isolates and live mode does not enumerate staff on /auth/code', async () => {
  const { createGateway } = await import('../src/config.ts');
  const { hashPassword } = await import('../src/crypto.ts');
  const limits = new MemoryLimits();
  const MYDOC_LOGINS = JSON.stringify([
    { phone: '77000000083', role: 'doctor', clinicId: 'connected', id: 83, passwordHash: await hashPassword('warm-unit-test') },
  ]);
  const env = { CLINICS: JSON.stringify([{ id: 'connected', name: 'MyDoc', token: 'unit-test' }]), SESSION_SECRET: 'only-for-the-local-unit-tests', MYDOC_LOGINS };
  const opts = {
    liveOnly: true,
    limits,
    now: () => NOW,
    background: () => undefined,
    fetchImpl: async () => Response.json({ IsSuccess: true, Data: [] }),
  };
  const a = createGateway(env, opts);
  const b = createGateway(env, opts);
  await a.ready();
  await b.ready();
  assert.deepEqual(await a.gateway.warmClinics(), { started: true });
  assert.deepEqual(await b.gateway.warmClinics(), { started: false }, 'shared limit blocks a cold isolate');
  const res = await a.gateway.requestCode('77001112233', 'doctor');
  assert.deepEqual(res, { sent: true, channel: 'none' });
});

test('concurrent OTP guesses share atomic attempt accounting', async () => {
  const { call } = setup();
  const login = '77000000004';
  const { body } = await call('POST', '/auth/code', { body: { login } });
  const code = body.demoCode === '000000' ? '111111' : '000000';
  const guess = () => call('POST', '/auth/code/verify', { body: { login, code } });
  const results = await Promise.all([guess(), guess()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [401, 429]);
});

test('two simultaneous requests can send and redeem a code only once', async () => {
  const { call } = setup();
  const login = '77000000004';
  const send = () => call('POST', '/auth/code', { body: { login } });
  const sent = await Promise.all([send(), send()]);
  assert.deepEqual(sent.map((r) => r.status).sort(), [200, 429]);
  const code = sent.find((r) => r.status === 200)!.body.demoCode;
  assert.match(code, /^\d{6}$/);
  const verify = () => call('POST', '/auth/code/verify', { body: { login, code } });
  const results = await Promise.all([verify(), verify()]);
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.ok([401, 429].includes(results.find((r) => r.status !== 200)!.status));
});

test('an earlier code verification cannot remove or increment a replacement code', async () => {
  const store = new MemoryStore();
  const old = { phone: '77000000004', code_hash: 'previous', expires_at: NOW + 60000, attempts: 0 };
  const fresh = { ...old, code_hash: 'replacement', expires_at: NOW + 120000 };
  await store.putOtp(old);
  await store.putOtp(fresh);
  assert.equal(await store.updateOtp(old, 'increment'), false);
  assert.equal(await store.updateOtp(old, 'consume'), false);
  assert.deepEqual(await store.getOtp(old.phone), fresh);
});
