import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, NOW, TODAY } from './helpers.ts';
import { branchCode, checkQueueDate, matchesCode } from '../src/queue.ts';

async function demo() {
  let now = NOW;
  const { login, call } = setup({}, () => now);
  const doctor = await login('doctor', '77000000002');
  const patient = await login('patient', '77000000001');
  const path = '/doctor/clinics/samal/queue/1/' + TODAY;
  const schedule = await call('GET', '/doctor/clinics/samal/schedule?date=' + TODAY, { token: doctor });
  const [first, mine] = schedule.body.appointments;
  const url = '/patient/clinics/samal/queue/' + mine.id;
  const act = (body: unknown) => call('POST', path, { token: doctor, body });
  const status = () => call('GET', url, { token: patient });
  const arrive = (code: unknown) => call('POST', url, { token: patient, body: { code } });
  return { login, call, doctor, patient, path, url, first, mine, act, status, arrive, advance: (ms: number) => { now += ms; } };
}

test('delay, arrival and completion update the right queue, without changing the booking', async () => {
  const { call, path, doctor, patient, first, mine, act, status, arrive } = await demo();
  assert.equal((await act({ action: 'settings', delay: 20, room: '204' })).status, 200);
  const before = (await status()).body;
  assert.equal(before.ahead, 1);
  assert.equal(before.room, '204');
  assert.equal(before.expected, '11:20');
  assert.equal(before.minutes, 80);
  assert.deepEqual(Object.keys(before).sort(), ['ahead','delay','expected','minutes','nextDay','preview','room','state','totalBefore']);
  const { code } = (await act({ action: 'qr' })).body;
  assert.match(code, /^\d{8}$/);
  assert.equal((await arrive(code)).body.state, 'here');
  assert.equal((await arrive(code)).body.state, 'here');
  assert.equal((await call('GET', path, { token: doctor })).body.visits.find((v: any) => v.id === mine.id).state, 'here');
  assert.equal((await act({ action: 'finish', appointmentId: first.id })).status, 200);
  assert.equal((await status()).body.ahead, 0);
  assert.equal((await act({ action: 'finish', appointmentId: mine.id })).status, 200);
  assert.equal((await arrive(code)).status, 409);
  assert.equal((await status()).body.state, 'done');
  const appts = await call('GET', '/patient/appointments?scope=upcoming', { token: patient });
  assert.equal(appts.body.find((a: any) => a.clinicId === 'samal' && a.id === mine.id).timeFrom, '11:00');
});

test('queue is limited to the patient, the attending doctor and their branch', async () => {
  const { login, call, doctor, patient, path, url, mine, act } = await demo();
  const kim = await login('doctor', '77000000004');
  const timur = await login('patient', '77000000003');
  assert.equal((await call('GET', url)).status, 401);
  assert.equal((await call('GET', url, { token: timur })).status, 404);
  assert.equal((await call('GET', url, { token: doctor })).status, 403);
  assert.equal((await call('POST', path, { token: patient, body: { action: 'qr' } })).status, 403);
  assert.equal((await call('POST', path, { token: kim, body: { action: 'finish', appointmentId: mine.id } })).status, 404);
  assert.equal((await call('GET', path.replace('/1/', '/987/'), { token: doctor })).status, 403);
  assert.equal((await act({ action: 'settings', room: '204', delay: -30 })).status, 422);
  assert.equal((await act({ action: 'settings', room: 'a'.repeat(13), delay: 20 })).status, 422);
});

test('arrival codes expire and repeated wrong codes are throttled', async () => {
  const { act, arrive, advance } = await demo();
  const { code } = (await act({ action: 'qr' })).body;
  advance(121000);
  assert.equal((await arrive(code)).status, 422);
  for (let i = 0; i < 4; i++) assert.equal((await arrive('wrong')).status, 422);
  assert.equal((await arrive((await act({ action: 'qr' })).body.code)).status, 429);
  advance(301000);
  assert.equal((await arrive((await act({ action: 'qr' })).body.code)).status, 200);
});

test('only demo allows preview, and a code is scoped to one clinic, date and branch', async () => {
  const k = { clinic: 'samal', doctor: 7, branch: 1, date: TODAY };
  assert.throws(() => checkQueueDate('2026-12-10', NOW, false));
  assert.equal(checkQueueDate('2026-12-10', NOW, true), true);
  assert.throws(() => checkQueueDate('2026-12-17', NOW, true));
  const { code } = await branchCode(k, NOW, 'sample');
  for (const change of [{ branch: 2 }, { clinic: 'bereke' }, { date: '2026-12-10' }]) {
    assert.equal(await matchesCode({ ...k, ...change }, code, NOW, 'sample'), false);
  }
});

test('a delay keeps the appointment visible until the revised end and clearing it restores the list', async () => {
  const { call, patient, mine, act, advance } = await demo();
  const upcoming = async () => (await call('GET', '/patient/appointments?scope=upcoming', { token: patient }))
    .body.find((a: any) => a.clinicId === 'samal' && a.id === mine.id);
  const [hh, mm] = mine.timeTo.split(':').map(Number);
  advance(((hh - 10) * 60 + mm + 1) * 60000);
  assert.equal(await upcoming(), undefined);
  assert.equal((await act({ action: 'settings', delay: 20, room: '' })).status, 200);
  assert.equal((await upcoming()).delayMinutes, 20);
  await act({ action: 'settings', delay: 0, room: '' });
  assert.equal(await upcoming(), undefined);
});

test('«Пригласить в кабинет» and «Не подошёл» live in the queue only, and change what others see', async () => {
  const { call, path, doctor, first, mine, act, status, arrive } = await demo();
  await act({ action: 'settings', delay: 0, room: '204' });
  // The doctor invites the patient: her card says so, with the room.
  assert.equal((await act({ action: 'call', appointmentId: mine.id })).status, 200);
  const called = (await status()).body;
  assert.equal(called.state, 'called');
  assert.equal(called.room, '204');
  // Scanning after the invitation does not undo it.
  const { code } = (await act({ action: 'qr' })).body;
  assert.equal((await arrive(code)).body.state, 'called');
  // The one before her did not come: no longer counted ahead of her.
  assert.equal((await act({ action: 'skip', appointmentId: first.id })).status, 200);
  assert.equal((await status()).body.ahead, 0);
  const line = (await call('GET', path, { token: doctor })).body.visits;
  assert.equal(line.find((v: any) => v.id === first.id).state, 'skipped');
  // The visit in MyDoc is untouched: still an ordinary booking in the doctor's schedule.
  const day = (await call('GET', '/doctor/clinics/samal/schedule?date=' + TODAY, { token: doctor })).body;
  assert.equal(day.appointments.find((x: any) => x.id === first.id).status, first.status);
  assert.equal((await act({ action: 'finish', appointmentId: mine.id })).status, 200);
  assert.equal((await act({ action: 'call', appointmentId: mine.id })).status, 409, 'a finished visit is not invited again');
  assert.equal((await act({ action: 'nonsense', appointmentId: mine.id })).status, 422);
});

test('a patient marked as not come can still check in with the branch code', async () => {
  const { mine, act, status, arrive } = await demo();
  assert.equal((await act({ action: 'skip', appointmentId: mine.id })).status, 200);
  assert.equal((await status()).body.state, 'skipped');
  const { code } = (await act({ action: 'qr' })).body;
  assert.equal((await arrive(code)).body.state, 'here');
});
