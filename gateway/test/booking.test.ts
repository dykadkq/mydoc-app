import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';
import { MemoryDemoStateStore } from '../src/mydoc/persistent.ts';
import { MemoryStore } from '../src/store.ts';
import { BookingLocks } from '../src/booking-locks.ts';
import { Postgrest } from '../src/supabase.ts';
import { MyDocError } from '../src/mydoc/api.ts';

const date = '2026-12-14'; // Monday, both of the doctor's clinics have working hours.
const a = '/patient/clinics/samal/appointments';
const b = '/patient/clinics/bereke/appointments';
const samal = { branchId: 1, serviceId: 101, doctorId: 7, date, time: '12:00' };
const bereke = { branchId: 1, serviceId: 701, doctorId: 23, date, time: '12:15' };
const other = { ...bereke, serviceId: 601, doctorId: 22 };
const aliya = '77000000001';

test('patient conflicts cover both ends of a visit, travel is optional and applies only between locations', async () => {
  const { call, login } = setup();
  const token = await login('patient', aliya);
  const first = await call('POST', a, { token, body: samal });
  assert.equal(first.status, 200);
  const preview = (time: string, travelMin = 0) => call('POST', b + '/check', { token, body: { ...other, time, travelMin } });
  for (const time of ['11:45', '12:00', '12:15']) {
    const conflict = await preview(time);
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.error.details.reason, 'patient');
  }
  for (const time of ['11:30', '12:30']) {
    assert.equal((await preview(time)).status, 200);
    assert.equal((await preview(time, 15)).body.error.details.reason, 'travel');
  }
  assert.equal((await preview('12:45', 15)).status, 200);
  assert.equal((await preview('12:45', 30)).status, 409);
  assert.equal((await preview('12:45', -1)).status, 400);
  assert.equal((await preview('12:45', 45)).status, 400);
  assert.equal((await call('POST', a + '/check', { token, body: { ...samal, time: '12:30', travelMin: 30 } })).status, 200);
  assert.equal((await call('POST', a + '/check', { token, body: { ...samal, branchId: 2, serviceId: 1101, time: '12:30', travelMin: 30 } })).status, 409);
  assert.equal((await call('DELETE', a + '/' + first.body.appointment.id, { token })).status, 200);
  assert.equal((await call('POST', b, { token, body: other })).status, 200);
});

test('a doctor can have different ids across clinics, and a different patient sees only free times', async () => {
  const { call, login } = setup();
  const token = await login('patient', aliya);
  const timur = await login('patient', '77000000003');
  assert.equal((await call('POST', a, { token, body: samal })).status, 200);
  const clash = await call('POST', b, { token: timur, body: bereke });
  assert.equal(clash.status, 409);
  const { reason, alternatives, ...privateData } = clash.body.error.details;
  assert.equal(reason, 'doctor');
  assert.deepEqual(privateData, {});
  assert.ok(alternatives.length > 0);
  for (const slot of alternatives) {
    assert.equal((await call('POST', b + '/check', { token: timur, body: { ...bereke, ...slot } })).status, 200);
  }
  assert.equal((await call('POST', b, { token: timur, body: other })).status, 200, 'a different doctor remains free');
});

test('moving checks the original patient and excludes only the visit being moved', async () => {
  const { call, login } = setup();
  const token = await login('patient', aliya);
  const first = await call('POST', a, { token, body: samal });
  const second = await call('POST', b, { token, body: { ...other, time: '15:00' } });
  const moveId = second.body.appointment.id;
  const path = b + '/' + moveId;
  const preview = await call('POST', b + '/check', { token, body: { moveId, date, time: '12:15' } });
  assert.equal(preview.status, 409);
  assert.equal((await call('PATCH', path, { token, body: { date, time: '12:15' } })).status, 409);
  const unchanged = (await call('GET', '/patient/appointments', { token })).body.find((v: any) => v.clinicId === 'bereke' && v.id === moveId);
  assert.equal(unchanged.timeFrom, '15:00');
  const moved = await call('PATCH', path, { token, body: { date, time: '15:15' } });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.timeTo, '15:45');
  const duplicate = await call('POST', a, { token, body: { ...samal, moveId: first.body.appointment.id } });
  assert.equal(duplicate.status, 409, 'a forged moveId cannot bypass checks on insert');
});

test('a child and parent have distinct calendars, including when moving', async () => {
  const { call, login } = setup();
  const token = await login('patient', aliya);
  assert.equal((await call('POST', b, { token, body: other })).status, 200);
  const child = { ...bereke, patientId: 557, serviceId: 501, doctorId: 21 };
  assert.equal((await call('POST', b, { token, body: child })).status, 200);
  const next = await call('POST', b, { token, body: { ...child, time: '13:30' } });
  const moved = await call('PATCH', b + '/' + next.body.appointment.id, { token, body: { date, time: '12:30' } });
  assert.equal(moved.body.error.details.reason, 'patient');
  assert.equal((await call('POST', b + '/check', { token, body: { ...child, patientId: 556 } })).status, 404);
});

test('simultaneous cross-clinic writes protect both the patient and the shared doctor', async () => {
  for (const samePatient of [false, true]) {
    const { call, login } = setup();
    const token = await login('patient', aliya);
    const second = samePatient ? token : await login('patient', '77000000003');
    const results = await Promise.all([
      call('POST', a, { token, body: samal }),
      call('POST', b, { token: second, body: samePatient ? other : bereke }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  }
});

test('a write discovers a visit booked on a different isolate after the preview was cached', async () => {
  const shared = { demoStore: new MemoryDemoStateStore(), store: new MemoryStore() };
  const one = setup({}, undefined, shared);
  const two = setup({}, undefined, shared);
  const token = await one.login('patient', aliya);
  assert.equal((await two.call('POST', b + '/check', { token, body: other })).status, 200);
  assert.equal((await one.call('POST', a, { token, body: samal })).status, 200);
  assert.equal((await two.call('POST', b, { token, body: other })).status, 409);
});

test('an older token still protects a first visit created on another phone in a new clinic', async () => {
  const shared = { demoStore: new MemoryDemoStateStore(), store: new MemoryStore() };
  const one = setup({}, undefined, shared);
  const two = setup({}, undefined, shared);
  const token = await one.login('patient', '77000000003');
  assert.equal((await two.call('POST', a + '/check', { token, body: samal })).status, 200);
  const created = await one.call('POST', b, { token, body: other });
  assert.ok(created.body.session);
  const result = await two.call('POST', a, { token, body: samal });
  assert.equal(result.status, 409);
  assert.equal(result.body.error.details.reason, 'patient');
});

test('when the only local slot conflicts, the preview suggests a checked later day', async () => {
  const { gateway, call, login } = setup();
  const token = await login('patient', aliya);
  assert.equal((await call('POST', a, { token, body: samal })).status, 200);
  const api = gateway.clinic('bereke').api;
  const available = api.availability.bind(api);
  api.availability = async (q) => {
    const r = await available(q);
    if (q.datetime === date) r.slots = [{ from: 43200, to: 44400, from_time: '12:00', to_time: '12:20' }];
    return r;
  };
  const result = await call('POST', b + '/check', { token, body: { ...bereke, time: '12:00' } });
  const options = result.body.error.details.alternatives;
  assert.equal(options.length, 3);
  assert.ok(options.every((s: any) => s.date === '2026-12-16'));
  assert.equal((await call('POST', b, { token, body: { ...bereke, ...options[0] } })).status, 200);
});

test('a clinic lookup failure does not turn into an unverified booking', async () => {
  const { gateway, call, login } = setup();
  const token = await login('patient', aliya);
  const api = gateway.clinic('samal').api;
  const original = api.journal.bind(api);
  api.journal = async () => { throw new MyDocError('Нет связи', 503); };
  assert.equal((await call('POST', b, { token, body: bereke })).status, 503);
  api.journal = original;
  assert.equal((await call('POST', b, { token, body: bereke })).status, 200);
});

test('two cloud isolates claim hashed patient and doctor keys atomically, clean up on errors and retry', async () => {
  const held = new Map<string, string>();
  const db = new Postgrest({ url: 'https://example.test', key: 'test' }, async (url, init) => {
    const params = new URL(String(url)).searchParams;
    if (init?.method === 'POST') {
      const rows = JSON.parse(String(init.body));
      assert.equal(rows.length, 2);
      assert.ok(rows.every((r: any) => /^[a-f0-9]{64}$/.test(r.key)));
      if (rows.some((r: any) => held.has(r.key))) return new Response(null, { status: 409 });
      for (const r of rows) held.set(r.key, r.owner);
    } else if (params.has('owner')) {
      for (const [k, v] of held) if ('eq.' + v === params.get('owner')) held.delete(k);
    }
    return new Response(null, { status: 204 });
  });
  const one = new BookingLocks(db);
  const two = new BookingLocks(db);
  await assert.rejects(one.run(['patient1', 'doctor1'], async () => {
    await assert.rejects(two.run(['patient2', 'doctor1'], async () => 42), { code: 'booking_busy' });
    assert.equal(held.size, 2);
    throw new Error('cancelled');
  }), /cancelled/);
  assert.equal(held.size, 0);
  assert.equal(await two.run(['patient2', 'doctor1'], async () => 42), 42);
  assert.equal(held.size, 0);
});
