import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';

test('«Войти» without an account: a guest browses the catalogue and sees nothing personal', async () => {
  const { call } = setup();
  const g = await call('POST', '/auth/guest');
  assert.equal(g.status, 200);
  assert.equal(g.body.role, 'guest');
  assert.deepEqual(g.body.clinics, []);
  const token = g.body.token as string;

  const me = (await call('GET', '/me', { token })).body;
  assert.equal(me.role, 'guest');
  assert.equal(me.phone, '');
  assert.deepEqual(me.clinics, []);

  // The catalogue is open: clinics, branches, services, doctors, free time.
  const clinics = (await call('GET', '/patient/clinics', { token })).body;
  assert.ok(clinics.length >= 2);
  assert.ok(clinics.every((c: any) => c.hasCard === false));
  const branches = await call('GET', '/clinics/samal/branches', { token });
  assert.equal(branches.status, 200);
  const branchId = branches.body[0].id;
  const services = await call('GET', `/clinics/samal/branches/${branchId}/services`, { token });
  assert.equal(services.status, 200);
  assert.ok(services.body.length > 0);
  const doctors = await call('GET', `/clinics/samal/branches/${branchId}/doctors?serviceId=${services.body[0].id}`, { token });
  assert.equal(doctors.status, 200);

  // Personal lists come back empty: never someone else's records.
  for (const path of ['/patient/appointments?scope=upcoming', '/patient/appointments?scope=past', '/patient/visits', '/patient/followups', '/patient/waitlist', '/patient/children', '/patient/news', '/chats']) {
    const r = await call('GET', path, { token });
    assert.equal(r.status, 200, path);
    assert.deepEqual(r.body, [], path);
  }

  // Everything that writes or opens a chat asks to sign in.
  const asks = async (method: string, path: string, body?: unknown) => {
    const r = await call(method, path, { token, body });
    assert.equal(r.status, 403, `${method} ${path}`);
    assert.equal(r.body.error.code, 'login_required', `${method} ${path}`);
  };
  await asks('POST', '/patient/clinics/samal/appointments', { branchId, serviceId: services.body[0].id, doctorId: 7, date: '2026-12-12', time: '10:00' });
  await asks('DELETE', '/patient/clinics/samal/appointments/1');
  await asks('POST', '/patient/waitlist', { clinicId: 'samal', branchId, doctorId: 7, serviceId: services.body[0].id, date: '2026-12-12' });
  await asks('GET', '/chats/thread?clinicId=samal');
  await asks('GET', '/chats/c.samal.123/messages');
  await asks('POST', '/chats/c.samal.123/messages', { text: 'Здравствуйте' });

  // The doctor's and the owner's parts stay closed.
  assert.equal((await call('GET', '/doctor/clinics', { token })).status, 403);
  assert.equal((await call('GET', '/manager/clinics', { token })).status, 403);
});
