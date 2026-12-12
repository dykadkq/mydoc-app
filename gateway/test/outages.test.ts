/** The ultrasound machine breaks: everyone booked on it hears about it, nobody new books onto it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CaptureSender, setup } from './helpers.ts';
import { MemoryAudit } from '../src/audit.ts';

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

test('outage input is checked and patients may not announce one', async () => {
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

const report = {
  branchId: 1, equipment: 'Аппарат УЗИ', serviceIds: [201, 202],
  dateFrom: '2026-12-09', dateTo: '2026-12-11', reason: 'Идёт ремонт',
};
const doctorPath = '/doctor/clinics/samal/outages';
const managerPath = '/manager/clinics/samal/outages';

test('a doctor reports a branch outage without seeing colleagues’ patients, manager reopens it', async () => {
  const sender = new CaptureSender();
  const audit = new MemoryAudit();
  const { call, login } = setup({}, undefined, { sender, audit });
  const doc = await login('doctor', '77000000002');
  const owner = await login('manager', OWNER);
  const timur = await login('patient', TIMUR);
  const booking = { branchId: 1, serviceId: 201, doctorId: 8, date: '2026-12-10', time: '14:00' };
  const booked = await call('POST', '/patient/clinics/samal/appointments', { token: timur, body: booking });
  assert.equal(booked.status, 200);
  sender.sent.length = 0;
  const equipment = await call('GET', doctorPath + '/equipment?branchId=1', { token: doc });
  assert.deepEqual(equipment.body.equipment.find((e: any) => e.id === 'us').serviceIds, report.serviceIds);
  const opts = { token: doc, body: report };
  const preview = await call('POST', doctorPath + '/preview', opts);
  assert.equal(preview.status, 200);
  assert.ok(preview.body.count > 0);
  assert.deepEqual(preview.body.visits, []);
  assert.equal(sender.sent.length, 0);
  const created = await call('POST', doctorPath, opts);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  assert.equal(created.body.affected, preview.body.count);
  assert.equal(sender.sent.filter((m) => m.phone === '77000000003').length, 1);
  assert.equal(audit.rows.find((r) => r.action === 'outage_announced')?.actor_role, 'doctor');
  const visits = await call('GET', '/patient/appointments', { token: timur });
  assert.equal(visits.body.find((v: any) => v.clinicId === 'samal' && v.id === booked.body.appointment.id).outage.equipment, report.equipment);
  const [row] = (await call('GET', managerPath, { token: owner })).body;
  assert.equal(row.author, 'Ахметова Динара Сериковна');
  assert.equal((await call('GET', doctorPath, { token: doc })).body[0].id, row.id);
  const slots = async (branch = 1, service = 201, date = '') =>
    (await call('GET', `/clinics/samal/branches/${branch}/slots?serviceId=${service}&doctorId=8${date && '&date=' + date}`, { token: timur })).body;
  const closed = await slots(1, 201, booking.date);
  assert.deepEqual(closed.times, []);
  assert.equal(closed.full, false, 'do not offer a waitlist while broken');
  assert.ok(closed.availableDates.every((d: string) => d > report.dateTo));
  const next = await slots();
  assert.ok(next.date > report.dateTo && next.times.length);
  assert.ok((await slots(2, 1201, booking.date)).times.length);
  const move = await call('PATCH', '/patient/clinics/samal/appointments/' + booked.body.appointment.id,
    { token: timur, body: { date: booking.date, time: '15:00' } });
  assert.equal(move.body.error.code, 'outage');
  assert.equal((await call('DELETE', managerPath + '/' + row.id, { token: doc })).status, 403);
  assert.equal((await call('DELETE', managerPath + '/' + row.id, { token: owner })).status, 200);
  assert.deepEqual((await call('GET', doctorPath, { token: doc })).body, []);
  assert.ok((await slots(1, 201, booking.date)).times.length);
});

test('doctor routes enforce clinic, branch and role on equipment, preview, creation and listing', async () => {
  const { call, login, gateway } = setup();
  const kim = await login('doctor', '77000000004');
  const owner = await login('manager', OWNER);
  const patient = await login('patient', ALIYA);
  const api = gateway.clinic('samal').api;
  const users = api.users.bind(api);
  api.users = async (q) => q.branch_id === 2 ? [] : users(q);
  const other = { ...report, branchId: 2, serviceIds: [1201] };
  assert.equal((await call('POST', managerPath, { token: owner, body: other })).status, 200);
  assert.deepEqual((await call('GET', doctorPath, { token: kim })).body, []);
  assert.equal((await call('GET', doctorPath + '/equipment?branchId=2', { token: kim })).status, 403);
  for (const suffix of ['', '/preview']) {
    const post = (path: string, token: string, body = report) => call('POST', path + suffix, { token, body });
    assert.equal((await post(doctorPath, kim, other)).status, 403);
    assert.equal((await post('/doctor/clinics/bereke/outages', kim)).status, 403);
    assert.equal((await post(managerPath, kim)).status, 403);
    assert.equal((await post(doctorPath, patient)).status, 403);
    assert.equal((await post(doctorPath, owner)).status, 403);
    assert.equal((await post(doctorPath, kim, { ...report, serviceIds: [201, 1201] })).status, 400);
  }
  assert.equal((await call('GET', managerPath, { token: owner })).body.length, 1);
});

test('doctor and manager reporting the same failure notify patients only once', async () => {
  const sender = new CaptureSender();
  const { call, login } = setup({}, undefined, { sender });
  const doctor = await login('doctor', '77000000004');
  const manager = await login('manager', OWNER);
  const responses = await Promise.all([
    call('POST', doctorPath, { token: doctor, body: report }),
    call('POST', managerPath, { token: manager, body: report }),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  assert.equal(responses.find((r) => r.status === 409)?.body.error.code, 'outage_exists');
  assert.ok(sender.sent.length > 0);
  assert.equal(sender.sent.length, responses.find((r) => r.status === 200)?.body.notified);
  assert.equal((await call('GET', managerPath, { token: manager })).body.length, 1);
});
