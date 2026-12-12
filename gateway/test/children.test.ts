/**
 * A parent and a child: the child's card carries the parent's phone. Booking the child works at once;
 * the child's records open only after the clinic owner confirms the parent as legal representative.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, NOW } from './helpers.ts';
import { MemoryAudit } from '../src/audit.ts';
import { MemoryGuardians } from '../src/guardians.ts';

const ALIYA = '77000000001';
const TIMUR = '77000000003';
const OWNER = '77000000009';
const AISULU = 557;
const PAEDIATRICIAN = 21;

test("a parent sees the child, books the paediatrician and manages the child's visit", async () => {
  const { call, login } = setup();
  const aliya = await login('patient', ALIYA);
  const me = (await call('GET', '/me', { token: aliya })).body;
  assert.equal(me.name, 'Серикова Алия Каиратовна', "the mother's own card, not the daughter's, though both carry the number");

  const kids = (await call('GET', '/patient/children', { token: aliya })).body;
  assert.deepEqual(kids, [{ clinicId: 'bereke', clinicName: 'Медцентр «Береке»', id: AISULU, name: 'Серикова Айсулу Ерлановна', age: 6, access: 'none', kind: 'phone', relation: 'child', memberId: null }]);

  const slots = (await call('GET', `/clinics/bereke/branches/1/slots?serviceId=501&doctorId=${PAEDIATRICIAN}&date=2026-12-10`, { token: aliya })).body;
  const time = slots.times[0];
  assert.ok(time, 'the paediatrician has free time tomorrow');
  const booked = await call('POST', '/patient/clinics/bereke/appointments', {
    token: aliya,
    body: { branchId: 1, serviceId: 501, doctorId: PAEDIATRICIAN, date: '2026-12-10', time, patientId: AISULU },
  });
  assert.equal(booked.status, 200, JSON.stringify(booked.body));
  assert.equal(booked.body.appointment.patient.fio, 'Серикова Айсулу Ерлановна');
  assert.equal(booked.body.session, null, "the mother's session keeps her own card");

  const upcoming = (await call('GET', '/patient/appointments', { token: aliya })).body;
  const visit = upcoming.find((a: any) => a.id === booked.body.appointment.id);
  assert.equal(visit.patient.age, 6, 'the visit is marked with the child');
  assert.ok(upcoming.some((a: any) => !a.patient), "the mother's own visits are still there");

  assert.equal((await call('DELETE', `/patient/clinics/bereke/appointments/${visit.id}`, { token: aliya })).status, 200, 'the parent can cancel it');
});

test("the child's records open only after the owner confirms the parent", async () => {
  const audit = new MemoryAudit();
  const guardians = new MemoryGuardians();
  const { call, login } = setup({}, undefined, { audit, guardians });
  const aliya = await login('patient', ALIYA);
  const owner = await login('manager', OWNER);
  const visits = () => call('GET', `/patient/children/bereke/${AISULU}/visits`, { token: aliya });

  const before = await visits();
  assert.equal(before.status, 403);
  assert.equal(before.body.error.code, 'guardian_required');
  assert.deepEqual((await call('POST', `/patient/children/bereke/${AISULU}/access`, { token: aliya })).body, { access: 'pending' });
  assert.equal((await visits()).body.error.code, 'guardian_pending');

  const requests = (await call('GET', '/manager/clinics/bereke/guardians', { token: owner })).body;
  assert.equal(requests.length, 1);
  assert.equal(requests[0].childName, 'Серикова Айсулу Ерлановна');
  assert.equal(requests[0].parentName, 'Серикова Алия Каиратовна');
  assert.ok(!JSON.stringify(requests).includes(ALIYA) && requests[0].parentPhone.includes('*'), 'the phone is masked');

  const decided = await call('POST', `/manager/clinics/bereke/guardians/${requests[0].id}`, { token: owner, body: { decision: 'confirm' } });
  assert.equal(decided.body.status, 'confirmed');
  const open = await visits();
  assert.equal(open.status, 200);
  assert.match(open.body[0].sections.map((x: any) => x.text).join(' '), /ОРВИ/);
  assert.ok(audit.rows.some((r) => r.action === 'guardian_confirmed' && r.patient_id === AISULU));
  assert.ok(audit.rows.some((r) => r.action === 'card_opened' && r.patient_id === AISULU && r.actor_role === 'patient'));
  assert.equal((await call('GET', '/patient/children', { token: aliya })).body[0].access, 'confirmed');
});

test('a rejected request can be sent again; strangers never reach the child', async () => {
  const { call, login } = setup();
  const aliya = await login('patient', ALIYA);
  const owner = await login('manager', OWNER);
  await call('POST', `/patient/children/bereke/${AISULU}/access`, { token: aliya });
  const [req] = (await call('GET', '/manager/clinics/bereke/guardians', { token: owner })).body;
  assert.equal((await call('POST', `/manager/clinics/bereke/guardians/${req.id}`, { token: owner, body: { decision: 'maybe' } })).status, 400);
  await call('POST', `/manager/clinics/bereke/guardians/${req.id}`, { token: owner, body: { decision: 'reject' } });
  assert.equal((await call('GET', '/patient/children', { token: aliya })).body[0].access, 'rejected');
  assert.deepEqual((await call('POST', `/patient/children/bereke/${AISULU}/access`, { token: aliya })).body, { access: 'pending' });

  const timur = await login('patient', TIMUR);
  assert.deepEqual((await call('GET', '/patient/children', { token: timur })).body, []);
  assert.equal((await call('GET', `/patient/children/bereke/${AISULU}/visits`, { token: timur })).status, 404);
  assert.equal((await call('POST', `/patient/children/bereke/${AISULU}/access`, { token: timur })).status, 404);
  const strange = await call('POST', '/patient/clinics/bereke/appointments', {
    token: timur,
    body: { branchId: 1, serviceId: 501, doctorId: PAEDIATRICIAN, date: '2026-12-10', time: '09:00', patientId: AISULU },
  });
  assert.equal(strange.status, 404, 'no booking for somebody else’s child');
  assert.equal((await call('GET', '/manager/clinics/bereke/guardians', { token: aliya })).status, 403);
});

test('a token from before families: lists stay fast, explicit actions find the child, booking refreshes the token', async () => {
  const { signToken, verifyToken } = await import('../src/crypto.ts');
  const { call, login } = setup();
  const fresh = await login('patient', ALIYA);
  const secret = 'demo-only-session-secret';
  const payload = (await verifyToken<any>(fresh, secret, NOW))!;
  assert.deepEqual(payload.kids, { bereke: [AISULU] }, 'new tokens carry the children');
  const { kids: _drop, ...old } = payload;
  const legacy = await signToken(old, secret);

  const upcoming = (await call('GET', '/patient/appointments', { token: legacy })).body;
  assert.ok(upcoming.every((a: any) => !a.patient), 'no slow lookup on the hot path');
  assert.equal((await call('GET', '/patient/children', { token: legacy })).body[0].id, AISULU, 'the profile still finds the child');

  const slots = (await call('GET', `/clinics/bereke/branches/1/slots?serviceId=501&doctorId=${PAEDIATRICIAN}&date=2026-12-10`, { token: legacy })).body;
  const booked = await call('POST', '/patient/clinics/bereke/appointments', {
    token: legacy,
    body: { branchId: 1, serviceId: 501, doctorId: PAEDIATRICIAN, date: '2026-12-10', time: slots.times[0], patientId: AISULU },
  });
  assert.equal(booked.status, 200);
  const next = booked.body.session.token;
  assert.deepEqual((await verifyToken<any>(next, secret, NOW))!.kids, { bereke: [AISULU] }, 'the app swaps in a token with the children');
  const after = (await call('GET', '/patient/appointments', { token: next })).body;
  assert.ok(after.some((a: any) => a.patient?.id === AISULU));
});
