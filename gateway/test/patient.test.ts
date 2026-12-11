import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, NOW, TODAY } from './helpers.ts';

const ALIYA = '+7 700 000 00 01'; // card in both demo clinics
const TIMUR = '87000000003'; // card in "samal" only, typed with a leading 8

test('wrong password is rejected and repeated failures lock the number', async () => {
  const { call } = setup();
  for (let i = 0; i < 5; i++) {
    const r = await call('POST', '/auth/patient/login', { body: { phone: ALIYA, password: 'nope' } });
    assert.equal(r.status, 401);
  }
  const locked = await call('POST', '/auth/patient/login', { body: { phone: ALIYA, password: 'demo2026' } });
  assert.equal(locked.status, 429);
});

test('patient sees every clinic where a card with their phone exists', async () => {
  const { call } = setup();
  const r = await call('POST', '/auth/patient/login', { body: { phone: ALIYA, password: 'demo2026' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.clinics.map((c: any) => c.id).sort(), ['bereke', 'samal']);
  const timur = await call('POST', '/auth/patient/login', { body: { phone: TIMUR, password: 'demo2026' } });
  assert.deepEqual(timur.body.clinics.map((c: any) => c.id), ['samal']);
});

test('password request answers the same for unknown numbers and shows the password only in demo', async () => {
  const { call } = setup();
  const unknown = await call('POST', '/auth/patient/password', { body: { phone: '77009999999' } });
  assert.equal(unknown.status, 200);
  assert.equal(unknown.body.demoPassword, undefined);
  const known = await call('POST', '/auth/patient/password', { body: { phone: ALIYA } });
  assert.equal(known.body.demoPassword, 'demo2026', 'documented test logins are never rotated');
  const again = await call('POST', '/auth/patient/password', { body: { phone: ALIYA } });
  assert.equal(again.status, 429);
  const login = await call('POST', '/auth/patient/login', { body: { phone: ALIYA, password: 'demo2026' } });
  assert.equal(login.status, 200);
});

test('a real patient without an account gets a fresh password', async () => {
  const { call } = setup();
  const r = await call('POST', '/auth/patient/password', { body: { phone: '77000000005' } }); // Zhanna: card, no account
  assert.match(r.body.demoPassword, /^[A-Za-z2-9]{8}$/);
  const login = await call('POST', '/auth/patient/login', { body: { phone: '77000000005', password: r.body.demoPassword } });
  assert.equal(login.status, 200);
  assert.equal(login.body.name, 'Бекова Жанна Ериковна');
});

test('services can be narrowed to one doctor (booking from a doctor card)', async () => {
  const { call, login } = setup();
  const token = await login('patient', ALIYA);
  const all = await call('GET', '/clinics/samal/branches/1/services', { token });
  const kim = await call('GET', '/clinics/samal/branches/1/services?doctorId=8', { token });
  assert.equal(kim.status, 200);
  assert.ok(all.body.length > kim.body.length);
  assert.deepEqual(kim.body.map((s: any) => s.id).sort(), [201, 202]);
  const doctors = await call('GET', '/clinics/samal/branches/1/doctors', { token });
  assert.deepEqual(doctors.body.map((d: any) => d.id).sort(), [7, 8, 9], 'without a service: every doctor with free time');
});

test('slots skip busy time and the past', async () => {
  const { call, login } = setup();
  const token = await login('patient', ALIYA);
  const services = await call('GET', '/clinics/samal/branches/1/services', { token });
  assert.ok(services.body.some((s: any) => s.id === 101 && s.categoryName === 'Терапия'));
  const doctors = await call('GET', '/clinics/samal/branches/1/doctors?serviceId=101', { token });
  assert.deepEqual(doctors.body.map((d: any) => d.id), [7]);
  const slots = await call('GET', `/clinics/samal/branches/1/slots?serviceId=101&doctorId=7&date=${TODAY}`, { token });
  assert.equal(slots.status, 200);
  const times: string[] = slots.body.times;
  assert.ok(times.length > 0);
  assert.ok(times.every((t) => t >= '10:15'), 'nothing earlier than now + 15 min');
  assert.ok(!times.includes('11:00'), '11:00 is taken by an existing visit');
  assert.ok(!times.includes('15:30'));
});

test('booking is idempotent per key and a taken slot is refused', async () => {
  const { call, login } = setup();
  const token = await login('patient', ALIYA);
  const body = { branchId: 1, serviceId: 101, doctorId: 7, date: '2026-12-10', time: '12:00' };
  const first = await call('POST', '/patient/clinics/samal/appointments', { token, body, headers: { 'Idempotency-Key': 'k1' } });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.appointment.timeFrom, '12:00');
  assert.equal(first.body.appointment.doctorName, 'Ахметова Динара Сериковна');
  const retry = await call('POST', '/patient/clinics/samal/appointments', { token, body, headers: { 'Idempotency-Key': 'k1' } });
  assert.equal(retry.body.appointment.id, first.body.appointment.id);
  const clash = await call('POST', '/patient/clinics/samal/appointments', { token, body, headers: { 'Idempotency-Key': 'k2' } });
  assert.equal(clash.status, 409);
  const upcoming = await call('GET', '/patient/appointments?scope=upcoming', { token });
  assert.equal(upcoming.body.filter((a: any) => a.id === first.body.appointment.id).length, 1);
});

test('booking in a new clinic registers the patient from the existing card and refreshes the session', async () => {
  const { call, login } = setup();
  const token = await login('patient', TIMUR);
  const r = await call('POST', '/patient/clinics/bereke/appointments', { token, body: { branchId: 1, serviceId: 601, doctorId: 22, date: '2026-12-10', time: '13:00' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.session?.token, 'a new session with the new clinic link');
  assert.deepEqual(r.body.session.clinics.map((c: any) => c.id).sort(), ['bereke', 'samal']);
  const upcoming = await call('GET', '/patient/appointments?scope=upcoming', { token: r.body.session.token });
  assert.ok(upcoming.body.some((a: any) => a.clinicId === 'bereke' && a.timeFrom === '13:00'));
});

test('cancel: own visit yes, foreign visit no, too late no', async () => {
  const { call, login } = setup();
  const aliya = await login('patient', ALIYA);
  const timur = await login('patient', TIMUR);
  const list = (await call('GET', '/patient/appointments?scope=upcoming', { token: aliya })).body;
  const soon = list.find((a: any) => a.clinicId === 'samal' && a.date === TODAY && a.timeFrom === '11:00');
  assert.ok(soon, 'today 11:00 visit exists');
  assert.equal(soon.canChange, false, 'within 2 hours');
  assert.equal((await call('DELETE', `/patient/clinics/samal/appointments/${soon.id}`, { token: aliya })).status, 409);

  const later = list.find((a: any) => a.clinicId === 'samal' && a.canChange);
  assert.equal((await call('DELETE', `/patient/clinics/samal/appointments/${later.id}`, { token: timur })).status, 404);
  const ok = await call('DELETE', `/patient/clinics/samal/appointments/${later.id}`, { token: aliya });
  assert.equal(ok.status, 200);
  const past = (await call('GET', '/patient/appointments?scope=past', { token: aliya })).body;
  assert.equal(past.find((a: any) => a.id === later.id).status, 'cancelled');
});

test('a visit that is over but never marked by the clinic is not "waiting" any more', async () => {
  let now = NOW;
  const { call, login } = setup({}, () => now);
  const aliya = await login('patient', ALIYA);
  const soon = (await call('GET', '/patient/appointments?scope=upcoming', { token: aliya })).body.find((a: any) => a.clinicId === 'samal' && a.date === TODAY && a.timeFrom === '11:00');
  assert.equal(soon.statusLabel, 'Ожидает приёма');
  now = NOW + 4 * 3600_000; // 14:00, the clinic still has not marked the 11:00 visit
  const past = (await call('GET', '/patient/appointments?scope=past', { token: aliya })).body.find((a: any) => a.id === soon.id);
  assert.equal(past.isPast, true);
  assert.equal(past.status, 'waiting', 'the MyDoc status itself is untouched');
  assert.equal(past.statusLabel, 'Визит не отмечен');
});

test('move keeps services and checks the new slot', async () => {
  const { call, login } = setup();
  const token = await login('patient', ALIYA);
  const list = (await call('GET', '/patient/appointments?scope=upcoming', { token })).body;
  const appt = list.find((a: any) => a.clinicId === 'samal' && a.canChange);
  const moved = await call('PATCH', `/patient/clinics/samal/appointments/${appt.id}`, { token, body: { date: '2026-12-12', time: '12:00' } });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  assert.equal(moved.body.timeFrom, '12:00');
  assert.deepEqual(moved.body.services.map((s: any) => s.id), appt.services.map((s: any) => s.id));
});

test('patient sees protocols of past visits from both clinics', async () => {
  const { call, login } = setup();
  const token = await login('patient', ALIYA);
  const visits = (await call('GET', '/patient/visits', { token })).body;
  assert.equal(visits.length, 3);
  assert.deepEqual([...new Set(visits.map((v: any) => v.clinicId))].sort(), ['bereke', 'samal']);
  assert.ok(visits[0].date >= visits[1].date);
  assert.ok(visits.some((v: any) => v.sections.some((s: any) => s.text.includes('D50.9'))));
});

test('tokens are checked: none, tampered, wrong role', async () => {
  const { call, login } = setup();
  assert.equal((await call('GET', '/patient/appointments')).status, 401);
  const token = await login('patient', ALIYA);
  assert.equal((await call('GET', '/patient/appointments', { token: token.slice(0, -2) + 'xx' })).status, 401);
  assert.equal((await call('GET', '/doctor/clinics', { token })).status, 403);
});
