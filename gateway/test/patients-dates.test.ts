import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHandler } from '../src/app.ts';
import { createGateway } from '../src/config.ts';
import { localDayStartTs } from '../src/time.ts';

function setup() {
  const d1 = '2026-05-20';
  const d2 = '2026-12-10';
  const d3 = '2026-12-14';
  const journal = [
    // Doctor 10: patient 101 has 2 active visits (d1, d3)
    { id: 1, patient_id: 101, master_id: 10, branch_id: 1, day: localDayStartTs(d1), timefrom: localDayStartTs(d1) + 32400, timeto: localDayStartTs(d1) + 34200, status: 2, rec_status: 1, details: [{ detail_id: 1, service_id: 50, cost: 8000, duration: 1800, detail_status: 1 }] },
    { id: 2, patient_id: 101, master_id: 10, branch_id: 1, day: localDayStartTs(d3), timefrom: localDayStartTs(d3) + 36000, timeto: localDayStartTs(d3) + 37800, status: 1, rec_status: 1, details: [{ detail_id: 2, service_id: 50, cost: 8000, duration: 1800, detail_status: 1 }] },
    // Doctor 10: patient 102 has only 1 cancelled visit (d3, later time)
    { id: 3, patient_id: 102, master_id: 10, branch_id: 1, day: localDayStartTs(d3), timefrom: localDayStartTs(d3) + 43200, timeto: localDayStartTs(d3) + 45000, status: 1, rec_status: 0, details: [{ detail_id: 3, service_id: 50, cost: 8000, duration: 1800, detail_status: 1 }] },
    // Doctor 10: patient 103 has 1 active visit (d2)
    { id: 4, patient_id: 103, master_id: 10, branch_id: 1, day: localDayStartTs(d2), timefrom: localDayStartTs(d2) + 32400, timeto: localDayStartTs(d2) + 34200, status: 1, rec_status: 1, details: [{ detail_id: 4, service_id: 51, cost: 12000, duration: 1800, detail_status: 1 }] },
    // Doctor 20: stranger patient 201 (must never appear in doctor 10's list)
    { id: 5, patient_id: 201, master_id: 20, branch_id: 2, day: localDayStartTs(d3), timefrom: localDayStartTs(d3) + 32400, timeto: localDayStartTs(d3) + 34200, status: 1, rec_status: 1, details: [{ detail_id: 5, service_id: 51, cost: 12000, duration: 1800, detail_status: 1 }] },
  ];
  const patients = [
    { id: 101, branch_id: 1, fio: 'Иванова Анна', dob: '1990-01-01', sex: 0, phone: '77001112233', iin: '900101400123' },
    { id: 102, branch_id: 1, fio: 'Петров Борис', dob: '1985-05-05', sex: 1, phone: '77004445566', iin: '850505300456' },
    { id: 103, branch_id: 1, fio: 'Сидорова Вера', dob: '1995-03-03', sex: 0, phone: '77007778899', iin: '950303400789' },
    { id: 201, branch_id: 2, fio: 'Чужой Пациент', dob: '1980-01-01', sex: 1, phone: '77009990011', iin: '800101300999' },
  ];
  const env = {
    CLINICS: JSON.stringify([{ id: 'c1', name: 'Clinic', token: 't' }]),
    ACCOUNTS: JSON.stringify([
      { role: 'doctor', phone: '77000000010', password: 'password10', name: 'Доктор 10', links: { c1: 10 } },
      { role: 'manager', phone: '77000000099', password: 'password99', name: 'Директор', links: { c1: 99 } },
    ]),
    SESSION_SECRET: 'only-for-the-local-unit-tests',
  };
  const { gateway, ready } = createGateway(env, {
    liveOnly: true,
    fetchImpl: async (url) => {
      const u = new URL(String(url));
      const p = u.pathname.replace(/^\/api/, '');
      if (p === '/branches') return Response.json({ IsSuccess: true, Data: [{ id: 1, name: 'Филиал 1' }, { id: 2, name: 'Филиал 2' }] });
      if (p === '/users') {
        const id = Number(u.searchParams.get('id'));
        const bid = Number(u.searchParams.get('branche_id'));
        const list = [
          { id: 10, fullname: 'Доктор 10', branches: [1] },
          { id: 20, fullname: 'Доктор 20', branches: [2] },
          { id: 99, fullname: 'Директор', branches: [1, 2] },
        ];
        return Response.json({
          IsSuccess: true,
          Data: list.filter((x) => (!id || x.id === id) && (!bid || x.branches.includes(bid))).map(({ id, fullname }) => ({ id, fullname })),
        });
      }
      if (p === '/services') return Response.json({ IsSuccess: true, Data: [{ id: 50, branch_id: 1, cat_id: 1, name: 'УЗИ', cost: 8000, duration: 1800 }, { id: 51, branch_id: 1, cat_id: 1, name: 'Приём', cost: 12000, duration: 1800 }] });
      if (p === '/bookingstaff') {
        const bid = Number(u.searchParams.get('branch_id'));
        return Response.json({ IsSuccess: true, Data: bid === 1 ? [{ id: 10, fullname: 'Доктор 10', position: 'Терапевт' }] : [{ id: 20, fullname: 'Доктор 20', position: 'Хирург' }] });
      }
      if (p === '/journal') {
        const mid = Number(u.searchParams.get('master_id'));
        const bid = Number(u.searchParams.get('branch_id'));
        const out = journal.filter((j) => (!mid || j.master_id === mid) && (!bid || j.branch_id === bid));
        return Response.json({ IsSuccess: true, Data: out });
      }
      if (p === '/patients') {
        const id = Number(u.searchParams.get('id'));
        return Response.json({ IsSuccess: true, Data: patients.filter((x) => x.id === id) });
      }
      return Response.json({ IsSuccess: true, Data: [] });
    },
  });
  return { gateway, ready, handle: createHandler(gateway, ready) };
}

test('doctorPatients returns only the doctor own patients, active first, masked, paginated', async () => {
  const { gateway, ready, handle } = setup();
  await ready();
  const doc = await gateway.doctorLogin('77000000010', 'password10');
  const mgr = await gateway.login('77000000099', 'password99', 'manager');

  const r1 = await handle(new Request('http://x/doctor/clinics/c1/patients?limit=2&offset=0', { headers: { Authorization: `Bearer ${doc.token}` } }));
  assert.equal(r1.status, 200);
  const body1 = (await r1.json()) as { patients: { id: number; visitCount: number; cancelledCount: number; lastDate: string; phone: string; iin: string; lastServices: string[] }[]; total: number; truncated: boolean; dates: { date: string; count: number }[] };
  assert.equal(body1.total, 3);
  assert.equal(body1.truncated, true);
  assert.deepEqual(body1.patients.map((p) => p.id), [101, 103]);
  assert.equal(body1.patients[0].visitCount, 2);
  assert.equal(body1.patients[0].lastDate, '2026-12-14');
  assert.deepEqual(body1.patients[0].lastServices, ['УЗИ']);
  assert.match(body1.patients[0].iin, /^••••0123$/);
  assert.ok(!body1.patients[0].phone.includes('1112233'));
  assert.deepEqual(body1.dates, [
    { date: '2026-05-20', count: 1 },
    { date: '2026-12-10', count: 1 },
    { date: '2026-12-14', count: 1 },
  ]);

  const r2 = await handle(new Request('http://x/doctor/clinics/c1/patients?limit=2&offset=2', { headers: { Authorization: `Bearer ${doc.token}` } }));
  const body2 = (await r2.json()) as { patients: { id: number; visitCount: number; cancelledCount: number }[]; truncated: boolean };
  assert.equal(body2.truncated, false);
  assert.deepEqual(body2.patients.map((p) => [p.id, p.visitCount, p.cancelledCount]), [[102, 0, 1]]);

  // Cannot reach unassigned branch or use manager token on doctor patients list
  const badBranch = await handle(new Request('http://x/doctor/clinics/c1/patients?branchId=2', { headers: { Authorization: `Bearer ${doc.token}` } }));
  assert.equal(badBranch.status, 403);
  const badRole = await handle(new Request('http://x/doctor/clinics/c1/patients', { headers: { Authorization: `Bearer ${mgr.token}` } }));
  assert.equal(badRole.status, 403);
  const badOffset = await handle(new Request('http://x/doctor/clinics/c1/patients?offset=-1', { headers: { Authorization: `Bearer ${doc.token}` } }));
  assert.equal(badOffset.status, 400);
});

test('doctorDates and managerDates return sorted active visit dates scoped by role and branch', async () => {
  const { gateway, ready, handle } = setup();
  await ready();
  const doc = await gateway.doctorLogin('77000000010', 'password10');
  const mgr = await gateway.login('77000000099', 'password99', 'manager');

  const dd = await handle(new Request('http://x/doctor/clinics/c1/dates', { headers: { Authorization: `Bearer ${doc.token}` } }));
  assert.equal(dd.status, 200);
  assert.deepEqual(await dd.json(), {
    dates: [
      { date: '2026-05-20', count: 1 },
      { date: '2026-12-10', count: 1 },
      { date: '2026-12-14', count: 1 },
    ],
  });

  const md = await handle(new Request('http://x/manager/clinics/c1/dates', { headers: { Authorization: `Bearer ${mgr.token}` } }));
  assert.equal(md.status, 200);
  assert.deepEqual(await md.json(), {
    dates: [
      { date: '2026-05-20', count: 1 },
      { date: '2026-12-10', count: 1 },
      { date: '2026-12-14', count: 2 },
    ],
  });

  const mdB2 = await handle(new Request('http://x/manager/clinics/c1/dates?branchId=2', { headers: { Authorization: `Bearer ${mgr.token}` } }));
  assert.deepEqual(await mdB2.json(), { dates: [{ date: '2026-12-14', count: 1 }] });

  const denied = await handle(new Request('http://x/manager/clinics/c1/dates', { headers: { Authorization: `Bearer ${doc.token}` } }));
  assert.equal(denied.status, 403);
});
