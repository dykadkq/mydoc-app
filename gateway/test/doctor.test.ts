import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, TODAY } from './helpers.ts';
import { MyDocError } from '../src/mydoc/api.ts';

const AKHMETOVA = '77000000002'; // doctor in both clinics, patient in "bereke"
const KIM = '77000000004'; // doctor in "samal" only

test('doctor sees only clinics and branches with access', async () => {
  const { call, login } = setup();
  const kim = await login('doctor', KIM);
  const clinics = (await call('GET', '/doctor/clinics', { token: kim })).body;
  assert.deepEqual(clinics.map((c: any) => c.id), ['samal']);
  assert.equal((await call('GET', `/doctor/clinics/bereke/schedule?date=${TODAY}`, { token: kim })).status, 403);
});

test('schedule for a day lists own appointments with patients', async () => {
  const { call, login } = setup();
  const token = await login('doctor', AKHMETOVA);
  const r = await call('GET', `/doctor/clinics/samal/schedule?date=${TODAY}`, { token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.workHours, [{ from: '09:00', to: '17:00' }]);
  assert.deepEqual(r.body.appointments.map((a: any) => a.timeFrom), ['09:30', '11:00', '15:30']);
  assert.equal(r.body.appointments[1].patient.fio, 'Серикова Алия Каиратовна');
  assert.equal(r.body.appointments[1].patient.age, 36);
});

test('patient card opens only for own patients', async () => {
  const { call, login } = setup();
  const kim = await login('doctor', KIM);
  assert.equal((await call('GET', '/doctor/clinics/samal/patients/124', { token: kim })).status, 403, 'Timur never saw Kim');
  const card = await call('GET', '/doctor/clinics/samal/patients/123', { token: kim });
  assert.equal(card.status, 200);
  assert.equal(card.body.patient.iin, '900515400017');
  assert.ok(card.body.appointments.length >= 3, 'full history in this clinic');
  assert.equal(card.body.visits.length, 2);
});

test('protocol: validation, save, and it shows up for the patient', async () => {
  const { call, login } = setup();
  const doc = await login('doctor', AKHMETOVA);
  const templates = (await call('GET', '/doctor/templates', { token: doc })).body;
  assert.deepEqual(templates.map((t: any) => t.id), ['consult_general', 'us_abdomen', 'cert_075']);
  const day = (await call('GET', `/doctor/clinics/samal/schedule?date=${TODAY}`, { token: doc })).body;
  const appt = day.appointments.find((a: any) => a.patient.id === 123);

  const bad = await call('POST', '/doctor/clinics/samal/protocols', { token: doc, body: { appointmentId: appt.id, templateId: 'consult_general', values: { complaints: 'Кашель' } } });
  assert.equal(bad.status, 422);
  assert.match(bad.body.error.message, /Диагноз/);

  const values = { complaints: 'Кашель 3 дня', state: 'удовлетворительное', temp: '37,4', diagnosis: 'ОРВИ', icd: 'J06.9', recommendations: 'Обильное питьё, контроль через 5 дней' };
  const ok = await call('POST', '/doctor/clinics/samal/protocols', { token: doc, body: { appointmentId: appt.id, templateId: 'consult_general', values } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.savedTo, 'demo');

  const patient = await login('patient', '77000000001');
  const visits = (await call('GET', '/patient/visits', { token: patient })).body;
  const v = visits.find((x: any) => x.appointmentId === appt.id);
  assert.ok(v, 'the new protocol is in the patient history');
  assert.deepEqual(v.sections.find((s: any) => s.title === 'Объективный статус').text, 'Общее состояние: удовлетворительное\nТемпература: 37.4 °C');
});

test('a clinic whose MyDoc cannot store protocols keeps them in the app, for the patient and the doctor', async () => {
  const { gateway, call, login } = setup();
  // The demo clinic answers like the live MyDoc API: POST /patientseeing gives 501 Not Implemented there.
  const api = (gateway as any).deps.clinics.find((c: any) => c.id === 'samal').api;
  api.saveProtocol = async () => {
    throw new MyDocError('В MyDoc API нет метода сохранения протоколов.', 501);
  };
  const doc = await login('doctor', AKHMETOVA);
  const appt = (await call('GET', `/doctor/clinics/samal/schedule?date=${TODAY}`, { token: doc })).body.appointments.find((a: any) => a.patient.id === 123);
  const values = { complaints: 'Кашель 3 дня', state: 'удовлетворительное', temp: '37,4', diagnosis: 'ОРВИ', icd: 'J06.9', recommendations: 'Обильное питьё' };
  const saved = await call('POST', '/doctor/clinics/samal/protocols', { token: doc, body: { appointmentId: appt.id, templateId: 'consult_general', values } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.savedTo, 'app');

  const patient = await login('patient', '77000000001');
  const v = (await call('GET', '/patient/visits', { token: patient })).body.find((x: any) => x.appointmentId === appt.id);
  assert.ok(v, 'the patient sees the kept protocol, tied to the visit');
  assert.equal(v.inApp, true);
  assert.match(v.sections.map((s: any) => s.text).join('\n'), /ОРВИ/);

  const card = (await call('GET', '/doctor/clinics/samal/patients/123', { token: doc })).body;
  assert.ok(card.visits.some((x: any) => x.appointmentId === appt.id && x.inApp), 'so does the doctor, in the patient card');

  // Another patient of the clinic sees nothing of it.
  const timur = await login('patient', '87000000003');
  assert.equal((await call('GET', '/patient/visits', { token: timur })).body.some((x: any) => x.inApp), false);
});

test('a doctor cannot write a protocol for another doctor’s visit', async () => {
  const { call, login } = setup();
  const kim = await login('doctor', KIM);
  const doc = await login('doctor', AKHMETOVA);
  const appt = (await call('GET', `/doctor/clinics/samal/schedule?date=${TODAY}`, { token: doc })).body.appointments[0];
  const r = await call('POST', '/doctor/clinics/samal/protocols', { token: kim, body: { appointmentId: appt.id, templateId: 'consult_general', values: {} } });
  assert.equal(r.status, 403);
});

test('one-time code: wrong code counts, right code logs in, code works once', async () => {
  const { call } = setup();
  const sent = await call('POST', '/auth/doctor/code', { body: { phone: KIM } });
  assert.match(sent.body.demoCode, /^\d{6}$/);
  const wrong = sent.body.demoCode === '000000' ? '111111' : '000000';
  assert.equal((await call('POST', '/auth/doctor/code/verify', { body: { phone: KIM, code: wrong } })).status, 401);
  const ok = await call('POST', '/auth/doctor/code/verify', { body: { phone: KIM, code: sent.body.demoCode } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.role, 'doctor');
  assert.equal((await call('POST', '/auth/doctor/code/verify', { body: { phone: KIM, code: sent.body.demoCode } })).status, 401);
});

test('doctor who is also a patient switches roles; a patient cannot become a doctor', async () => {
  const { call, login } = setup();
  const doc = await login('doctor', AKHMETOVA);
  const me = (await call('GET', '/me', { token: doc })).body;
  assert.equal(me.canSwitchToPatient, true);
  const sw = await call('POST', '/auth/switch-to-patient', { token: doc });
  assert.equal(sw.status, 200);
  assert.equal(sw.body.role, 'patient');
  assert.deepEqual(sw.body.clinics.map((c: any) => c.id), ['bereke']);
  assert.equal((await call('POST', '/auth/switch-to-patient', { token: sw.body.token })).status, 403);
  assert.equal((await call('GET', '/doctor/clinics', { token: sw.body.token })).status, 403);
});

test('doctor search: by IIN, phone or name, only among their own patients', async () => {
  const { call, login } = setup();
  const doc = await login('doctor', AKHMETOVA);
  const byName = await call('GET', `/doctor/clinics/samal/patients/search?q=${encodeURIComponent('серикова')}`, { token: doc });
  assert.equal(byName.status, 200, JSON.stringify(byName.body));
  assert.ok(byName.body.some((p: any) => p.fio === 'Серикова Алия Каиратовна'));
  assert.ok(!byName.body.some((p: any) => p.fio === 'Серикова Гульнара Ахметовна'), 'her mother was never booked to this doctor');
  const byIin = (await call('GET', '/doctor/clinics/samal/patients/search?q=900515400017', { token: doc })).body;
  assert.equal(byIin.length, 1);
  assert.equal(byIin[0].iin, '••••0017');
  const byPhone = (await call('GET', `/doctor/clinics/samal/patients/search?q=${encodeURIComponent('+7 700 000 00 01')}`, { token: doc })).body;
  assert.ok(byPhone.some((p: any) => p.id === 123));
  assert.equal((await call('GET', '/doctor/clinics/samal/patients/search?q=ab', { token: doc })).status, 422);
  const patient = await login('patient', '77000000001');
  assert.equal((await call('GET', '/doctor/clinics/samal/patients/search?q=900515400017', { token: patient })).status, 403);
});

test('doctor receives the same demo lab orders as the patient, limited to the opened clinic card', async () => {
  const { call, login } = setup();
  const doctor = await login('doctor', KIM);
  const patient = await login('patient', '77000000001');
  const orders = (await call('GET', '/patient/labs', { token: patient })).body;
  const path = '/doctor/clinics/samal/patients/123';
  const card = (await call('GET', path, { token: doctor })).body;
  assert.equal(card.patient.sex, 'f');
  assert.equal(card.labs.length, 3);
  assert.deepEqual(card.labs, orders.filter((o: any) => o.clinicId === 'samal'));
  assert.ok(card.labs.every((o: any) => o.stub === true));
  assert.equal((await call('GET', path, { token: patient })).status, 403);
  assert.equal((await call('GET', '/doctor/clinics/bereke/patients/555', { token: doctor })).status, 403);
  const other = await call('GET', '/doctor/clinics/samal/patients/124', { token: doctor });
  assert.equal(other.status, 403);
  assert.equal(other.body.labs, undefined);
});

test('live clinic cards never mix synthetic lab measurements into real histories', async () => {
  const { call, login, gateway } = setup();
  const doctor = await login('doctor', KIM);
  const patient = await login('patient', '77000000001');
  const api = (gateway as any).deps.clinics.find((c: any) => c.id === 'samal').api;
  // Use the in-memory clinic and exercise the live policy without a network call.
  api.mode = 'live';
  const card = await call('GET', '/doctor/clinics/samal/patients/123', { token: doctor });
  assert.equal(card.status, 200);
  assert.deepEqual(card.body.labs, []);
  const orders = (await call('GET', '/patient/labs', { token: patient })).body;
  assert.ok(orders.length > 0);
  assert.ok(orders.every((o: any) => o.clinicId === 'bereke'));
});
