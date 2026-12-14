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
