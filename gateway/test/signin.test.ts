/** One sign-in for every role: phone or e-mail plus password, or a WhatsApp code. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';

const signIn = async (call: ReturnType<typeof setup>['call'], login: string, password: string) =>
  call('POST', '/auth/login', { body: { login, password } });

test('the password decides who signs in: patient, doctor or clinic owner', async () => {
  const { call } = setup();
  const patient = await signIn(call, '+7 700 000 00 01', 'demo2026');
  assert.equal(patient.status, 200, JSON.stringify(patient.body));
  assert.equal(patient.body.role, 'patient');
  assert.deepEqual(patient.body.clinics.map((c: any) => c.id).sort(), ['bereke', 'samal']);

  const doctor = await signIn(call, '8 700 000 00 02', 'doctor2026');
  assert.equal(doctor.body.role, 'doctor');
  assert.equal(doctor.body.name, 'Ахметова Динара Сериковна');

  const owner = await signIn(call, '77000000009', 'admin2026');
  assert.equal(owner.body.role, 'manager');
});

test('doctors and owners can use e-mail instead of the phone', async () => {
  const { call } = setup();
  const kim = await signIn(call, ' KIM@mydoc.demo ', 'doctor2026');
  assert.equal(kim.status, 200, JSON.stringify(kim.body));
  assert.equal(kim.body.role, 'doctor');
  assert.equal(kim.body.name, 'Ким Сергей Викторович');
  assert.equal((await signIn(call, 'admin@mydoc.demo', 'admin2026')).body.role, 'manager');

  const meta = (await call('GET', '/meta')).body;
  assert.equal(meta.demoAccounts.find((a: any) => a.phone === '77000000004').email, 'kim@mydoc.demo');
  assert.equal(meta.demoAccounts.find((a: any) => a.phone === '77000000001').email, null, 'patients sign in by phone');
});

test('wrong passwords, unknown logins and typos get clear answers; five failures lock the login', async () => {
  const { call } = setup();
  assert.equal((await signIn(call, 'nobody@mydoc.demo', 'x')).status, 401);
  assert.equal((await signIn(call, '77009999999', 'x')).status, 401);
  assert.equal((await signIn(call, 'kim@', 'x')).status, 400);
  assert.equal((await signIn(call, '12345', 'x')).status, 400);
  for (let i = 0; i < 5; i++) assert.equal((await signIn(call, 'kim@mydoc.demo', 'nope')).status, 401);
  assert.equal((await signIn(call, 'kim@mydoc.demo', 'doctor2026')).status, 429);
});

test('a WhatsApp code signs in any role, by phone or by e-mail', async () => {
  const { call } = setup();
  const sent = await call('POST', '/auth/code', { body: { login: '77000000003' } });
  assert.equal(sent.status, 200);
  assert.match(sent.body.demoCode, /^\d{6}$/);
  const bad = await call('POST', '/auth/code/verify', { body: { login: '77000000003', code: '000000' } });
  assert.equal(bad.status, 401);
  const timur = await call('POST', '/auth/code/verify', { body: { login: '77000000003', code: sent.body.demoCode } });
  assert.equal(timur.status, 200, JSON.stringify(timur.body));
  assert.equal(timur.body.role, 'patient', 'patients without a password get in with the code');

  const kimCode = await call('POST', '/auth/code', { body: { login: 'kim@mydoc.demo' } });
  const kim = await call('POST', '/auth/code/verify', { body: { login: 'kim@mydoc.demo', code: kimCode.body.demoCode } });
  assert.equal(kim.body.role, 'doctor');
  assert.equal((await call('POST', '/auth/code/verify', { body: { login: 'kim@mydoc.demo', code: kimCode.body.demoCode } })).status, 401, 'a code works once');

  // A number nobody knows gets a code too: that is how a new patient registers (see register.test.ts).
  const unknown = await call('POST', '/auth/code', { body: { login: '77009999998' } });
  assert.equal(unknown.status, 200);
  assert.match(unknown.body.demoCode, /^\d{6}$/);
  const nobody = await call('POST', '/auth/code', { body: { login: 'nobody@mydoc.demo' } });
  assert.equal(nobody.status, 200);
  assert.equal(nobody.body.demoCode, undefined, 'an unknown e-mail gets the same answer and no code');
});

test('ACCOUNTS adds logins for live clinics, lists test ones, keeps clinic access up to date', async () => {
  const accounts = [
    { phone: '+7 700 000 00 06', role: 'doctor', password: 'doctor2026', name: 'Ким Сергей Викторович', links: { samal: 8 }, email: 'Kim2@mydoc.demo', demo: true, label: 'тестовая клиника' },
    { phone: '77000000009', role: 'manager', password: 'admin2026', name: 'Руководитель демо-клиник', links: { samal: 1 } },
  ];
  const { call } = setup({ ACCOUNTS: JSON.stringify(accounts) });
  const doctor = await signIn(call, 'kim2@mydoc.demo', 'doctor2026');
  assert.equal(doctor.status, 200, JSON.stringify(doctor.body));
  assert.equal(doctor.body.role, 'doctor');
  const meta = (await call('GET', '/meta')).body;
  assert.ok(meta.demoAccounts.some((a: any) => a.phone === '77000000006' && a.label === 'тестовая клиника'));
  assert.ok(!meta.demoAccounts.some((a: any) => a.role === 'manager' && a.label === 'Руководитель демо-клиник'), 'only "demo" entries are listed');
  const owner = await signIn(call, '77000000009', 'admin2026');
  assert.deepEqual(owner.body.clinics.map((c: any) => c.id), ['samal'], 'clinic access follows ACCOUNTS');
  assert.throws(() => setup({ ACCOUNTS: '[{"phone":"1","role":"doctor","password":"secret1"}]' }), /phone/);
});
