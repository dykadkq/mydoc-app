import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGateway } from '../src/config.ts';
import { MemoryStore } from '../src/store.ts';

const env = {
  CLINICS: JSON.stringify([{ id: 'samal', name: 'Local', demo: true }, { id: 'connected', name: 'MyDoc', token: 'unit-test' }]),
  ACCOUNTS: JSON.stringify([
    { role: 'doctor', phone: '77000000071', password: 'password71', name: 'Public', links: { connected: 1 }, demo: true },
    { role: 'doctor', phone: '77000000072', password: 'password72', name: 'Private', links: { connected: 2 } },
  ]),
  SESSION_SECRET: 'only-for-the-local-unit-tests',
  DEMO_MODE: '1',
};

test('shared gateway requires a MyDoc connection, even if DEMO_MODE was left enabled', async () => {
  assert.throws(() => createGateway({}, { liveOnly: true }), /live MyDoc/);
  const { gateway } = createGateway(env, { liveOnly: true });
  assert.deepEqual(gateway.meta().clinics, [{ id: 'connected', name: 'MyDoc', mode: 'live' }]);
  assert.equal(gateway.meta().demo, false);
  assert.deepEqual(gateway.meta().demoAccounts, []);
  await assert.rejects(gateway.branches('samal'), { status: 404 });
});

test('switching a populated deployment rejects old sessions and previously published logins', async () => {
  const store = new MemoryStore();
  const old = createGateway(env, { store });
  await old.ready();
  const previous = await old.gateway.doctorLogin('77000000071', 'password71');
  const { gateway, ready } = createGateway(env, { liveOnly: true, store });
  await ready();
  await assert.rejects(gateway.authenticate(previous.token), { status: 401 });
  await assert.rejects(gateway.doctorLogin('77000000071', 'password71'), { status: 401 });
  await assert.rejects(gateway.login('77000000071', 'password71', 'doctor'), { status: 401 });
  await assert.rejects(gateway.login('77000000001', 'demo2026', 'patient'), { status: 401 });
  const staff = await gateway.doctorLogin('77000000072', 'password72');
  assert.equal((await gateway.authenticate(staff.token)).links.connected, 2);
});

test('only MyDoc branches, staff and positions reach the guest catalogue', async () => {
  const { gateway } = createGateway(env, {
    liveOnly: true,
    fetchImpl: async (url) => {
      const u = new URL(String(url));
      const branch = Number(u.searchParams.get('branch_id'));
      const data = u.pathname.endsWith('/branches') ? [{ id: 7, name: 'A' }, { id: 11, name: 'B' }]
        : [{ id: 41, fullname: 'Staff', position: 'Position ' + branch }];
      return Response.json({ IsSuccess: true, Data: data });
    },
  });
  const s = await gateway.authenticate((await gateway.guestSession()).token);
  assert.deepEqual((await gateway.patientClinics(s)).map((c) => c.id), ['connected']);
  assert.deepEqual((await gateway.branches('connected')).map((b) => b.name), ['A', 'B']);
  assert.equal((await gateway.doctors('connected', 11))[0].position, 'Position 11');
});

test('an ambiguous adult match never selects the first record and live cards have no made-up papers', async () => {
  const phone = '77000000073';
  const { gateway } = createGateway(env, {
    liveOnly: true,
    fetchImpl: async () => Response.json({ IsSuccess: true, Data: [8, 12].map((id) => ({ id, phone, dob: '1990-01-01' })) }),
  });
  const s = { v: 1 as const, phone, name: 'Test', role: 'patient' as const, exp: 0, links: { connected: 8 } };
  assert.deepEqual(await gateway.patientDocuments(s), []);
  assert.deepEqual(await gateway.patientLabs(s), []);
  await assert.rejects(gateway.switchToPatient({ ...s, role: 'doctor' }), { code: 'ambiguous_card' });
});

test('ordinary password login checks both role and clinic identity before issuing a session', async () => {
  const { hashPassword } = await import('../src/crypto.ts');
  const patient = '77000000075', doctor = '77000000076';
  const MYDOC_LOGINS = JSON.stringify([
    { phone: patient, role: 'patient', clinicId: 'connected', id: 75, passwordHash: await hashPassword('patient-unit-test') },
    { phone: doctor, role: 'doctor', clinicId: 'connected', id: 76, passwordHash: await hashPassword('doctor-unit-test') },
  ]);
  let calls = 0;
  const { gateway, ready } = createGateway({ ...env, MYDOC_LOGINS }, {
    liveOnly: true,
    fetchImpl: async (url, init) => {
      calls++;
      assert.equal(init?.method, 'GET');
      const u = new URL(String(url));
      const isPatient = u.pathname.endsWith('/patients');
      assert.equal(u.searchParams.get('id'), isPatient ? '75' : '76');
      const data = isPatient ? [{ id: 75, phone: patient, fio: 'Patient' }] : [{ id: 76, username: doctor, fullname: 'Doctor' }];
      return Response.json({ IsSuccess: true, Data: data });
    },
  });
  await ready();
  assert.deepEqual(gateway.meta().demoAccounts, []);
  await assert.rejects(gateway.login(patient, 'patient-unit-test', 'doctor'), { status: 401 });
  await assert.rejects(gateway.login(doctor, 'doctor-unit-test', 'patient'), { status: 401 });
  await assert.rejects(gateway.login(patient, 'wrong', 'patient'), { status: 401 });
  assert.equal(calls, 0);
  const p = await gateway.authenticate((await gateway.login('+7 (700) 000-00-75', 'patient-unit-test', 'patient')).token);
  const d = await gateway.authenticate((await gateway.login(doctor, 'doctor-unit-test', 'doctor')).token);
  assert.deepEqual([p.role, p.name, p.links, p.kids], ['patient', 'Patient', { connected: 75 }, {}]);
  assert.deepEqual([d.role, d.name, d.links], ['doctor', 'Doctor', { connected: 76 }]);
  assert.equal(calls, 2);
});

test('a phone or username reassigned in MyDoc does not grant access through current or legacy endpoints', async () => {
  const { hashPassword } = await import('../src/crypto.ts');
  const passwordHash = await hashPassword('unit-test-only');
  const phone = '77000000077';
  const MYDOC_LOGINS = JSON.stringify(['doctor','patient'].map(role => ({ phone, role, clinicId: 'connected', id: 77, passwordHash })));
  const { gateway, ready } = createGateway({ ...env, MYDOC_LOGINS }, {
    liveOnly: true,
    fetchImpl: async () => Response.json({ IsSuccess: true, Data: [
      { id: 77, phone: '77000000078', username: '77000000078' }, { id: 78, phone, username: phone },
    ] }),
  });
  await ready();
  const denied = { code: 'binding_mismatch' };
  await assert.rejects(gateway.login(phone, 'unit-test-only', 'patient'), denied);
  await assert.rejects(gateway.login(phone, 'unit-test-only', 'doctor'), denied);
  await assert.rejects(gateway.patientLogin(phone, 'unit-test-only'), denied);
  await assert.rejects(gateway.doctorLogin(phone, 'unit-test-only'), denied);
});

test('a manager login is bound to a real MyDoc staff record and takes its name from MyDoc', async () => {
  const { hashPassword } = await import('../src/crypto.ts');
  const phone = '77000000079';
  const MYDOC_LOGINS = JSON.stringify([{ phone, role: 'manager', clinicId: 'connected', id: 79, passwordHash: await hashPassword('manager-unit-test') }]);
  let owner = phone;
  const { gateway, ready } = createGateway({ ...env, MYDOC_LOGINS }, {
    liveOnly: true,
    fetchImpl: async (url) => {
      assert.equal(new URL(String(url)).searchParams.get('id'), '79');
      return Response.json({ IsSuccess: true, Data: [{ id: 79, username: owner, fullname: 'Администратор' }] });
    },
  });
  await ready();
  await assert.rejects(gateway.login(phone, 'manager-unit-test', 'doctor'), { status: 401 });
  for (const s of [await gateway.login(phone, 'manager-unit-test', 'manager'), await gateway.managerLogin(phone, 'manager-unit-test')]) {
    const m = await gateway.authenticate(s.token);
    assert.deepEqual([m.role, m.name, m.links], ['manager', 'Администратор', { connected: 79 }]);
  }
  owner = '77000000080';
  await assert.rejects(gateway.login(phone, 'manager-unit-test', 'manager'), { code: 'binding_mismatch' });
  await assert.rejects(gateway.managerLogin(phone, 'manager-unit-test'), { code: 'binding_mismatch' });
});
