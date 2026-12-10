/** Repeat visits in one tap and the waiting list ("окно освободилось"). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CaptureSender, setup, TODAY } from './helpers.ts';
import { nextVisitDate } from '../src/service.ts';
import type { RawSeeing } from '../src/mydoc/api.ts';

const ALIYA = '77000000001'; // cards in both clinics
const TIMUR = '77000000003'; // samal only
const DINARA = '77000000002'; // doctor in both clinics, patient in "bereke"
const PETROVA = 22; // bereke, her next working day is booked out when the demo has background patients
const NEXT_DAY = '2026-12-10'; // Petrova's next working day after Wednesday 2026-12-09

const seeing = (data: string): RawSeeing => ({
  id: 1,
  patient_id: 1,
  user_id: 1,
  create_date: 0,
  status: 1,
  branch_id: 1,
  details: [{ detail_id: 1, group_num: 1, group_name: 'Назначения и рекомендации', data }],
});

test('the repeat-visit date is read from what the template (or a doctor by hand) writes', () => {
  assert.equal(nextVisitDate(seeing('Контроль ОАК\nПовторный приём: 16.12.2026')), '2026-12-16');
  assert.equal(nextVisitDate(seeing('<p>Повторная явка — 5.1.2027</p>')), '2027-01-05');
  assert.equal(nextVisitDate(seeing('Повторный осмотр: 31.02.2027')), null, 'impossible dates are ignored');
  assert.equal(nextVisitDate(seeing('Повторно сдать анализы')), null);
});

test('a recommended repeat visit comes with free times and disappears once booked', async () => {
  const { call, login } = setup();
  const aliya = await login('patient', ALIYA);
  const list = (await call('GET', '/patient/followups', { token: aliya })).body;
  assert.equal(list.length, 1, JSON.stringify(list));
  const f = list[0];
  assert.equal(f.clinicId, 'samal');
  assert.equal(f.doctorId, 8);
  assert.equal(f.serviceId, 201, 'no "Повторный …" service for this doctor: the first visit is repeated');
  assert.equal(f.doctorPhoto, 'demo://doctors/kim.jpg');
  assert.ok(f.recommendedDate > TODAY);
  assert.equal(f.slotDate, f.recommendedDate);
  assert.ok(f.times.length > 0);

  const booked = await call('POST', `/patient/clinics/${f.clinicId}/appointments`, {
    token: aliya,
    body: { branchId: f.branchId, serviceId: f.serviceId, doctorId: f.doctorId, date: f.slotDate, time: f.times[0] },
  });
  assert.equal(booked.status, 200, JSON.stringify(booked.body));
  assert.deepEqual((await call('GET', '/patient/followups', { token: aliya })).body, []);
});

test('a doctor sets the repeat visit in the protocol: the patient gets a WhatsApp note and a one-tap card', async () => {
  const sender = new CaptureSender();
  const { call, login } = setup({}, undefined, { sender });
  const doc = await login('doctor', DINARA);
  const day = (await call('GET', `/doctor/clinics/samal/schedule?date=${TODAY}`, { token: doc })).body;
  const appt = day.appointments.find((a: any) => a.patient.id === 124);
  const values = { complaints: 'Давление до 150/90', state: 'удовлетворительное', diagnosis: 'Гипертоническая болезнь', icd: 'I10', recommendations: 'Дневник давления', next_visit: '2026-12-21' };
  const saved = await call('POST', '/doctor/clinics/samal/protocols', { token: doc, body: { appointmentId: appt.id, templateId: 'consult_general', values } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.followUpDate, '2026-12-21');
  assert.equal(saved.body.followUpNotice, true);
  const note = sender.sent.find((m) => m.phone === TIMUR);
  assert.ok(note, 'the patient is told in WhatsApp');
  assert.match(note.text, /21 декабря/);
  assert.match(note.text, /Ахметова Д\. С\./);

  const timur = await login('patient', TIMUR);
  const [f] = (await call('GET', '/patient/followups', { token: timur })).body;
  assert.equal(f.doctorId, 7);
  assert.equal(f.serviceId, 102, 'the "Повторный приём" service is preferred');
  assert.equal(f.recommendedDate, '2026-12-21');
  assert.ok(f.times.length > 0);
});

test('waiting list: a cancellation offers the freed time, the first to book gets it', async () => {
  const sender = new CaptureSender();
  const { call, login } = setup({ DEMO_TRAFFIC: '1' }, undefined, { sender });
  const aliya = await login('patient', ALIYA);
  const slots = (await call('GET', `/clinics/bereke/branches/1/slots?serviceId=601&doctorId=${PETROVA}&date=${NEXT_DAY}`, { token: aliya })).body;
  assert.deepEqual(slots.times, [], 'the day is booked out');
  assert.equal(slots.full, true, 'the doctor works that day: the waiting list makes sense');
  const sunday = (await call('GET', `/clinics/bereke/branches/1/slots?serviceId=601&doctorId=${PETROVA}&date=2026-12-13`, { token: aliya })).body;
  assert.equal(sunday.full, false, 'a day off is not "full"');

  const joined = await call('POST', '/patient/waitlist', {
    token: aliya,
    body: { clinicId: 'bereke', branchId: 1, doctorId: PETROVA, serviceId: 601, date: NEXT_DAY },
  });
  assert.equal(joined.status, 200, JSON.stringify(joined.body));
  assert.equal(joined.body.status, 'waiting');
  assert.equal(joined.body.doctorName, 'Петрова Ольга Николаевна');
  const again = await call('POST', '/patient/waitlist', {
    token: aliya,
    body: { clinicId: 'bereke', branchId: 1, doctorId: PETROVA, serviceId: 601, date: NEXT_DAY },
  });
  assert.equal(again.body.id, joined.body.id, 'joining twice keeps one request');

  // Dinara (a doctor who is also a patient) cancels her visit to Petrova that evening.
  const dinara = (await call('POST', '/auth/switch-to-patient', { token: await login('doctor', DINARA) })).body.token;
  const mine = (await call('GET', '/patient/appointments', { token: dinara })).body;
  const hers = mine.find((a: any) => a.doctorId === PETROVA && a.date === NEXT_DAY);
  assert.ok(hers, JSON.stringify(mine));
  const cancelled = await call('DELETE', `/patient/clinics/bereke/appointments/${hers.id}`, { token: dinara });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
  assert.equal(cancelled.body.waitlistNotified, 1);
  const note = sender.sent.find((m) => m.phone === ALIYA);
  assert.ok(note);
  assert.match(note.text, /освободилось время у врача Петрова О\. Н\. на 10 декабря/);

  const offered = (await call('GET', '/patient/waitlist', { token: aliya })).body;
  assert.equal(offered[0].status, 'offered');
  assert.ok(offered[0].times.includes(hers.timeFrom), JSON.stringify(offered[0].times));

  const booked = await call('POST', '/patient/clinics/bereke/appointments', {
    token: aliya,
    body: { branchId: 1, serviceId: 601, doctorId: PETROVA, date: NEXT_DAY, time: hers.timeFrom },
  });
  assert.equal(booked.status, 200, JSON.stringify(booked.body));
  assert.deepEqual((await call('GET', '/patient/waitlist', { token: aliya })).body, [], 'the request is fulfilled');
});

test('waiting list rules: own requests only, a sane date, a real service', async () => {
  const { call, login } = setup();
  const aliya = await login('patient', ALIYA);
  const timur = await login('patient', TIMUR);
  const body = { clinicId: 'samal', branchId: 1, doctorId: 7, serviceId: 101, date: '2026-12-11' };
  assert.equal((await call('POST', '/patient/waitlist', { token: aliya, body: { ...body, date: '2026-12-01' } })).status, 400);
  assert.equal((await call('POST', '/patient/waitlist', { token: aliya, body: { ...body, serviceId: 201 } })).status, 409);
  const e = (await call('POST', '/patient/waitlist', { token: aliya, body })).body;
  assert.equal((await call('DELETE', `/patient/waitlist/${e.id}`, { token: timur })).status, 404, 'another patient cannot remove it');
  assert.equal((await call('DELETE', '/patient/waitlist/not-a-uuid', { token: aliya })).status, 404);
  assert.equal((await call('DELETE', `/patient/waitlist/${e.id}`, { token: aliya })).status, 200);
  assert.deepEqual((await call('GET', '/patient/waitlist', { token: aliya })).body, []);
  const doc = await login('doctor', DINARA);
  assert.equal((await call('GET', '/patient/waitlist', { token: doc })).status, 403);
});
