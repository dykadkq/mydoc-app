/** «Пульс клиники»: the clinic owner's numbers. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, TODAY } from './helpers.ts';
import { dayPulse, plural } from '../src/pulse.ts';
import { localDayStartTs } from '../src/time.ts';
import type { RawJournal } from '../src/mydoc/api.ts';

const OWNER = '77000000009';

test('owner logs in with a password and sees only clinic numbers, not patient routes', async () => {
  const { call, login } = setup();
  const bad = await call('POST', '/auth/manager/login', { body: { phone: OWNER, password: 'doctor2026' } });
  assert.equal(bad.status, 401);
  const owner = await login('manager', OWNER);
  const me = (await call('GET', '/me', { token: owner })).body;
  assert.equal(me.role, 'manager');
  const clinics = (await call('GET', '/manager/clinics', { token: owner })).body;
  assert.deepEqual(clinics.map((c: any) => c.id), ['samal', 'bereke']);
  assert.deepEqual(clinics[0].branches.map((b: any) => b.id), [1, 2]);

  assert.equal((await call('GET', '/patient/appointments', { token: owner })).status, 403);
  assert.equal((await call('GET', '/doctor/clinics/samal/patients/123', { token: owner })).status, 403);
  assert.equal((await call('GET', '/manager/clinics/nope/pulse', { token: owner })).status, 403);
  const patient = await login('patient', '77000000001');
  assert.equal((await call('GET', '/manager/clinics/samal/pulse', { token: patient })).status, 403);
});

test('today: load, statuses, expected revenue and free time from now on', async () => {
  const { call, login } = setup();
  const owner = await login('manager', OWNER);
  const r = await call('GET', '/manager/clinics/samal/pulse', { token: owner });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = r.body;
  assert.equal(p.date, TODAY);
  assert.equal(p.isToday, true);
  assert.equal(p.counts.total, 4);
  assert.equal(p.counts.waiting + p.counts.confirmed + p.counts.prepaid + p.counts.arrived, 4);
  assert.ok(p.load > 0 && p.load < 1);
  assert.ok(p.revenueExpected >= 5000 + 5000 + 7000);
  assert.deepEqual(p.doctors.map((d: any) => d.id).sort(), [7, 8], 'the cardiologist does not work on Wednesdays');
  assert.ok(p.freeMin > 0 && p.extraVisits > 0);
  assert.ok(p.nextFree.time >= '10:00', 'free time counts from now (10:00), not from the morning');

  const branch2 = (await call('GET', '/manager/clinics/samal/pulse?branchId=2', { token: owner })).body;
  assert.equal(branch2.counts.total, 0);
  assert.equal((await call('GET', '/manager/clinics/samal/pulse?branchId=9', { token: owner })).status, 404);
});

test('week: seven days, attended revenue, top services and tips', async () => {
  const { call, login } = setup({ DEMO_TRAFFIC: '1' });
  const owner = await login('manager', OWNER);
  const w = (await call('GET', '/manager/clinics/samal/week', { token: owner })).body;
  assert.equal(w.days.length, 7);
  assert.equal(w.to, TODAY);
  assert.equal(w.from, '2026-12-03');
  assert.ok(w.totals.visits > 20, 'background patients make a lived-in week');
  assert.ok(w.totals.revenue > 0 && w.totals.avgCheck > 0);
  assert.ok(w.topServices.length > 0 && w.topDoctors.length > 0);
  assert.ok(w.tips.length > 0);
  const p = (await call('GET', '/manager/clinics/samal/pulse', { token: owner })).body;
  assert.ok(p.load > 0.3, `a working clinic is busy: ${p.load}`);
});

test('free time is what is left between visits after now, in whole visits', () => {
  const day = localDayStartTs(TODAY);
  const at = (hhmm: string) => day + Number(hhmm.slice(0, 2)) * 3600 + Number(hhmm.slice(3)) * 60;
  const visit = (from: string, to: string, status = 4, rec_status = 1): RawJournal => ({
    id: 1, patient_id: 1, day, timefrom: at(from), timeto: at(to), master_id: 7, status, rec_status, branch_id: 1,
    details: [{ service_id: 101, cost: 7000, detail_status: 1 } as RawJournal['details'][number]],
  });
  const people = { names: new Map([[7, 'Ахметова Динара Сериковна']]), positions: new Map(), photos: new Map() };
  const work = [{ id: 1, branch_id: 1, day, doc_id: 7, user_id: 7, time_from: at('09:00'), time_to: at('13:00') }];
  const p = dayPulse([visit('09:00', '10:00'), visit('12:00', '12:30'), visit('12:30', '13:00', 3), visit('11:00', '11:30', 4, 0)], work, people, at('10:40'));
  assert.equal(p.workMin, 240);
  assert.equal(p.bookedMin, 90, 'a no-show and a cancelled visit do not take time');
  assert.equal(p.freeMin, 80 + 30, '10:40–12:00 and 12:30–13:00');
  assert.equal(p.extraVisits, 2 + 1);
  assert.deepEqual(p.nextFree, { doctorId: 7, doctorName: 'Ахметова Динара Сериковна', time: '10:40' });
  assert.equal(p.revenueExpected, 14000);
  assert.equal(p.counts.noShow, 1);
  assert.equal(p.counts.cancelled, 1);
  assert.equal(p.counts.upcoming, 1, 'only the 12:00 visit is still ahead at 10:40');
});

test('tips speak proper Russian plurals', () => {
  const f = (n: number) => `${n} ${plural(n, 'отмена', 'отмены', 'отмен')}`;
  assert.deepEqual([1, 3, 5, 11, 12, 21, 24, 111].map(f), ['1 отмена', '3 отмены', '5 отмен', '11 отмен', '12 отмен', '21 отмена', '24 отмены', '111 отмен']);
});
