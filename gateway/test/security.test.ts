/** Sign-in limits shared by every isolate, and the audit log of work with patient data. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, TODAY } from './helpers.ts';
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
