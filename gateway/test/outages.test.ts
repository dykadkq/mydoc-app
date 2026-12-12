/** The ultrasound machine breaks: everyone booked on it hears about it, nobody new books onto it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CaptureSender, setup } from './helpers.ts';

const OWNER = '77000000009';
const TIMUR = '87000000003';
const ALIYA = '77000000001';

test('a broken machine: preview, one message per patient, a banner on the visit, bookings refused until it is fixed', async () => {
  const sender = new CaptureSender();
  const { call, login } = setup({}, undefined, { sender });
  const timur = await login('patient', TIMUR);
  const booked = await call('POST', '/patient/clinics/samal/appointments', { token: timur, body: { branchId: 1, serviceId: 201, doctorId: 8, date: '2026-12-10', time: '14:00' } });
  assert.equal(booked.status, 200, JSON.stringify(booked.body));
  const visitId = booked.body.appointment.id;
  sender.sent.length = 0;

  const owner = await login('manager', OWNER);
  const eq = await call('GET', '/manager/clinics/samal/outages/equipment?branchId=1', { token: owner });
  assert.equal(eq.status, 200, JSON.stringify(eq.body));
  const us = eq.body.equipment.find((e: any) => e.id === 'us');
  assert.ok(us.serviceIds.includes(201) && us.serviceIds.includes(202), 'ultrasound services are recognised by name');

  const input = { branchId: 1, equipment: us.name, serviceIds: us.serviceIds, dateFrom: '2026-12-10', dateTo: '2026-12-11', reason: 'Датчик на ремонте у сервисного инженера' };
  const preview = await call('POST', '/manager/clinics/samal/outages/preview', { token: owner, body: input });
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  const mine = preview.body.visits.find((v: any) => v.id === visitId);
  assert.ok(mine, 'the booked ultrasound is in the preview');
  assert.match(mine.patient, /^[А-ЯЁ][а-яё]+ [А-ЯЁ]\.( [А-ЯЁ]\.)?$/, 'the manager sees initials only');
  assert.equal(sender.sent.length, 0, 'a preview sends nothing');

  const sent = await call('POST', '/manager/clinics/samal/outages', { token: owner, body: input });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal(sent.body.affected, preview.body.count);
  assert.equal(sent.body.notified, sent.body.patients, 'one WhatsApp message per patient, whatever the number of visits');
  const msg = sender.sent.find((m) => m.phone === '77000000003');
  assert.ok(msg, 'Timur got a message');
  assert.match(msg.text, /Аппарат УЗИ в филиале «[^»]+» не работает с 10\.12\.2026 по 11\.12\.2026/);
  assert.match(msg.text, /10\.12\.2026 в 14:00, УЗИ органов брюшной полости/);
  assert.match(msg.text, /Перенесите или отмените её в приложении MyDoc/);

  const upcoming = (await call('GET', '/patient/appointments?scope=upcoming', { token: timur })).body;
  const visit = upcoming.find((a: any) => a.id === visitId);
  assert.equal(visit.outage.equipment, 'Аппарат УЗИ');
  assert.equal(visit.outage.dateTo, '2026-12-11');
  assert.ok(upcoming.filter((a: any) => a.id !== visitId).every((a: any) => !a.outage), 'other visits are not flagged');

  const aliya = await login('patient', ALIYA);
  const refused = await call('POST', '/patient/clinics/samal/appointments', { token: aliya, body: { branchId: 1, serviceId: 202, doctorId: 8, date: '2026-12-11', time: '15:00' } });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.code, 'outage');
  const otherBranch = await call('POST', '/patient/clinics/samal/appointments/check', { token: aliya, body: { branchId: 2, serviceId: 1201, doctorId: 8, date: '2026-12-11', time: '15:00' } });
  assert.notEqual(otherBranch.body?.error?.code, 'outage', 'the other branch has its own machine');

  const list = (await call('GET', '/manager/clinics/samal/outages', { token: owner })).body;
  assert.equal(list[0].active, true);
  assert.equal((await call('DELETE', `/manager/clinics/samal/outages/${list[0].id}`, { token: owner })).status, 200);
  assert.equal((await call('DELETE', `/manager/clinics/samal/outages/${list[0].id}`, { token: owner })).status, 404, 'already fixed');
  const again = await call('POST', '/patient/clinics/samal/appointments', { token: aliya, body: { branchId: 1, serviceId: 202, doctorId: 8, date: '2026-12-11', time: '15:00' } });
  assert.equal(again.status, 200, JSON.stringify(again.body));
});

test('outage input is checked and only the manager may announce one', async () => {
  const { call, login } = setup();
  const owner = await login('manager', OWNER);
  const base = { branchId: 1, equipment: 'Аппарат УЗИ', serviceIds: [201], dateFrom: '2026-12-10', dateTo: '2026-12-11', reason: '' };
  const bad = async (body: object) => (await call('POST', '/manager/clinics/samal/outages/preview', { token: owner, body })).status;
  assert.equal(await bad({ ...base, dateTo: '2026-12-01' }), 400, 'ends before it starts');
  assert.equal(await bad({ ...base, dateFrom: '2026-12-01', dateTo: '2026-12-05' }), 400, 'in the past');
  assert.equal(await bad({ ...base, dateTo: '2027-02-01' }), 400, 'longer than a month');
  assert.equal(await bad({ ...base, serviceIds: [999999] }), 400, 'no such service in the branch');
  assert.equal(await bad({ ...base, branchId: 77 }), 404);
  const patient = await login('patient', ALIYA);
  assert.equal((await call('POST', '/manager/clinics/samal/outages', { token: patient, body: base })).status, 403);
});
