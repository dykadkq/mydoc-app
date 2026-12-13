import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';

const AKHMETOVA = '77000000002'; // doctor in both clinics, patient in "bereke"
const OWNER = '77000000009'; // owner of both demo clinics, no patient card
const ALIA = '77000000001'; // patient only

const code = async (call: any, login: string, as: string) => {
  const sent = await call('POST', '/auth/code', { body: { login, as } });
  return { sent, verify: () => call('POST', '/auth/code/verify', { body: { login, code: sent.body.demoCode, as } }) };
};

test('«Я врач» signs in a doctor by phone and code, a patient number is told so before any code', async () => {
  const { call } = setup();
  const doc = await code(call, AKHMETOVA, 'doctor');
  assert.equal(doc.sent.status, 200);
  assert.equal((await doc.verify()).body.role, 'doctor');
  const patient = await call('POST', '/auth/code', { body: { login: ALIA, as: 'doctor' } });
  assert.equal(patient.status, 404);
  assert.equal(patient.body.demoCode, undefined);
});

test('«Вход в кабинет» with a doctor\'s number opens the patient side, with the way back', async () => {
  const { call } = setup();
  const r = await (await code(call, AKHMETOVA, 'patient')).verify();
  assert.equal(r.body.role, 'patient');
  const me = (await call('GET', '/me', { token: r.body.token })).body;
  assert.equal(me.canSwitchToStaff, 'doctor');
  const back = await call('POST', '/auth/switch-to-staff', { token: r.body.token });
  assert.equal(back.status, 200);
  assert.equal(back.body.role, 'doctor');
});

test('an owner without a card becomes a patient through the registration form and can go back', async () => {
  const { call, login } = setup();
  const owner = await login('manager', OWNER);
  assert.equal((await call('GET', '/me', { token: owner })).body.canSwitchToPatient, true);
  const sw = await call('POST', '/auth/switch-to-patient', { token: owner });
  assert.equal(sw.status, 200);
  assert.equal(sw.body.register, true);
  const reg = await call('POST', '/auth/register', {
    body: { ticket: sw.body.ticket, fio: 'Жунусова Айгерим Маратовна', birthDate: '1985-04-02', sex: 'female', iin: '', consent: true },
  });
  assert.equal(reg.status, 200, JSON.stringify(reg.body));
  assert.equal(reg.body.role, 'patient');
  assert.equal((await call('GET', '/me', { token: reg.body.token })).body.canSwitchToStaff, 'manager');
  const back = await call('POST', '/auth/switch-to-staff', { token: reg.body.token });
  assert.equal(back.body.role, 'manager');
  // Next time the switch finds the profile and needs no form.
  const again = await call('POST', '/auth/switch-to-patient', { token: back.body.token });
  assert.equal(again.body.role, 'patient');
});

test('a plain patient cannot switch to a staff role', async () => {
  const { call, login } = setup();
  const alia = await login('patient', ALIA);
  assert.equal((await call('GET', '/me', { token: alia })).body.canSwitchToStaff, null);
  assert.equal((await call('POST', '/auth/switch-to-staff', { token: alia })).status, 403);
});

test('a patient password on a staff phone opens only the patient side, with no way back to staff', async () => {
  const { call } = setup();
  // Akhmetova is a doctor and, with the same phone, a patient of "bereke": she gets a separate patient password.
  const issued = await call('POST', '/auth/patient/password', { body: { phone: AKHMETOVA } });
  assert.equal(issued.status, 200, JSON.stringify(issued.body));
  assert.ok(issued.body.demoPassword, 'demo mode shows the new password');
  for (const as of [undefined, 'patient']) {
    const r = await call('POST', '/auth/login', { body: { login: AKHMETOVA, password: issued.body.demoPassword, ...(as ? { as } : {}) } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.role, 'patient');
    assert.equal((await call('GET', '/me', { token: r.body.token })).body.canSwitchToStaff, null);
    assert.equal((await call('POST', '/auth/switch-to-staff', { token: r.body.token })).status, 403);
  }
});
