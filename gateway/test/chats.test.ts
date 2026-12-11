/** Chats: who may write to whom, what each side sees, and that strangers get nothing. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';
import { MemoryChats, parseThreadId, threadIdOf } from '../src/chats.ts';

const ALIYA = '77000000001'; // samal card 123 (visits with doctors 7, 8, 9), bereke card 555 (doctors 22, 23)
const TIMUR = '77000000003'; // samal card 124, visits only with doctor 7
const KIM = '77000000004'; // doctor 8 in samal
const OWNER = '77000000009';

test('thread ids round-trip and reject junk', () => {
  const k = { kind: 'doctor' as const, clinicId: 'mydoc-test', patientId: 42, doctorId: 7 };
  assert.deepEqual(parseThreadId(threadIdOf(k)), k);
  assert.deepEqual(parseThreadId('c.samal.123'), { kind: 'concierge', clinicId: 'samal', patientId: 123, doctorId: null });
  assert.equal(parseThreadId('d.samal.123'), null);
  assert.equal(parseThreadId('x.samal.1.2'), null);
  assert.equal(parseThreadId('c.sa.mal.1'), null);
});

test('a patient sees the concierge of each clinic and the doctors they have visits with', async () => {
  const { call, login } = setup({}, undefined, { chats: new MemoryChats() });
  const aliya = await login('patient', ALIYA);
  const list = (await call('GET', '/chats', { token: aliya })).body;
  const ids = list.map((t: any) => t.id).sort();
  assert.deepEqual(ids, ['c.bereke.555', 'c.samal.123', 'd.bereke.555.22', 'd.bereke.555.23', 'd.samal.123.7', 'd.samal.123.8', 'd.samal.123.9'].sort());
  const kim = list.find((t: any) => t.id === 'd.samal.123.8');
  assert.equal(kim.title, 'Ким Сергей Викторович');
  assert.match(kim.subtitle, /УЗИ/);
  assert.equal(kim.photo, 'demo://doctors/kim.jpg');
  assert.equal(kim.last, null);
  assert.equal(list.find((t: any) => t.id === 'c.samal.123').title, 'Консьерж клиники');
});

test('patient and doctor write to each other; each side marks its own messages', async () => {
  const { call, login } = setup({}, undefined, { chats: new MemoryChats() });
  const aliya = await login('patient', ALIYA);
  const kim = await login('doctor', KIM);

  const th = (await call('GET', '/chats/thread?clinicId=samal&doctorId=8', { token: aliya })).body;
  assert.equal(th.id, 'd.samal.123.8');
  const sent = await call('POST', `/chats/${th.id}/messages`, { token: aliya, body: { text: '  Здравствуйте! Можно ли пить воду перед УЗИ?  ' } });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.text, 'Здравствуйте! Можно ли пить воду перед УЗИ?');
  assert.equal(sent.body.mine, true);
  assert.equal(sent.body.authorName, 'Алия');

  const kimList = (await call('GET', '/chats', { token: kim })).body;
  assert.equal(kimList.length, 1);
  assert.equal(kimList[0].title, 'Серикова Алия Каиратовна');
  assert.equal(kimList[0].last.mine, false);

  const reply = await call('POST', `/chats/${th.id}/messages`, { token: kim, body: { text: 'Можно, но не позже чем за час.' } });
  assert.equal(reply.body.authorName, 'Ким С. В.');

  const all = (await call('GET', `/chats/${th.id}/messages`, { token: aliya })).body;
  assert.deepEqual(all.map((m: any) => [m.author, m.mine]), [['patient', true], ['doctor', false]]);
  const newer = (await call('GET', `/chats/${th.id}/messages?after=${all[0].id}`, { token: aliya })).body;
  assert.equal(newer.length, 1);
  assert.equal(newer[0].text, 'Можно, но не позже чем за час.');
});

test('strangers get nothing: other patients, doctors without a visit, the owner in a doctor chat', async () => {
  const { call, login } = setup({}, undefined, { chats: new MemoryChats() });
  const aliya = await login('patient', ALIYA);
  const timur = await login('patient', TIMUR);
  const kim = await login('doctor', KIM);
  const owner = await login('manager', OWNER);
  await call('POST', '/chats/d.samal.123.8/messages', { token: aliya, body: { text: 'Личный вопрос' } });

  assert.equal((await call('GET', '/chats/d.samal.123.8/messages', { token: timur })).status, 403, 'another patient');
  assert.equal((await call('GET', '/chats/thread?clinicId=samal&doctorId=8', { token: timur })).status, 403, 'no visit with this doctor');
  assert.equal((await call('GET', '/chats/thread?clinicId=samal&patientId=124', { token: kim })).status, 403, 'not his patient');
  assert.equal((await call('GET', '/chats/d.samal.123.8/messages', { token: owner })).status, 403, 'owner never reads doctor chats');
  assert.equal((await call('POST', '/chats/d.samal.123.7/messages', { token: kim, body: { text: 'чужой чат' } })).status, 403, 'another doctor\'s thread');
  assert.equal((await call('GET', '/chats/nonsense/messages', { token: aliya })).status, 404);
  assert.equal((await call('GET', '/chats')).status, 401);
});

test('the owner answers as the concierge and sees a first name and card number only', async () => {
  const { call, login } = setup({}, undefined, { chats: new MemoryChats() });
  const aliya = await login('patient', ALIYA);
  const owner = await login('manager', OWNER);
  await call('POST', '/chats/c.samal.123/messages', { token: aliya, body: { text: 'Какие документы взять на первый приём?' } });

  const list = (await call('GET', '/chats', { token: owner })).body;
  assert.equal(list.length, 1);
  assert.equal(list[0].title, 'Алия · №123');
  assert.equal(JSON.stringify(list).includes('Серикова'), false, 'no surname for the owner');

  await call('POST', `/chats/${list[0].id}/messages`, { token: owner, body: { text: 'Удостоверение личности, этого достаточно.' } });
  const seen = (await call('GET', '/chats/c.samal.123/messages', { token: aliya })).body;
  assert.equal(seen[1].authorName, 'Консьерж клиники');
});

test('a new booking opens the chat with that doctor at once, even right after the list was read', async () => {
  const { call, login } = setup({}, undefined, { chats: new MemoryChats() });
  const timur = await login('patient', TIMUR);
  const before = (await call('GET', '/chats', { token: timur })).body.map((t: any) => t.id);
  assert.ok(!before.includes('d.samal.124.8'));
  assert.equal((await call('GET', '/chats/thread?clinicId=samal&doctorId=8', { token: timur })).status, 403);

  const booked = await call('POST', '/patient/clinics/samal/appointments', { token: timur, body: { branchId: 1, serviceId: 201, doctorId: 8, date: '2026-12-10', time: '14:00' } });
  assert.equal(booked.status, 200, JSON.stringify(booked.body));
  assert.equal((await call('GET', '/chats/thread?clinicId=samal&doctorId=8', { token: timur })).status, 200);
  const after = (await call('GET', '/chats', { token: timur })).body.map((t: any) => t.id);
  assert.ok(after.includes('d.samal.124.8'), 'the doctor is in the list without waiting for the cache');
});

test('messages are checked: empty, too long, too many in a row', async () => {
  const { call, login } = setup({}, undefined, { chats: new MemoryChats() });
  const aliya = await login('patient', ALIYA);
  assert.equal((await call('POST', '/chats/c.samal.123/messages', { token: aliya, body: { text: '   ' } })).status, 400);
  assert.equal((await call('POST', '/chats/c.samal.123/messages', { token: aliya, body: { text: 'я'.repeat(2001) } })).status, 400);
  for (let i = 0; i < 20; i++) assert.equal((await call('POST', '/chats/c.samal.123/messages', { token: aliya, body: { text: `№${i}` } })).status, 200);
  assert.equal((await call('POST', '/chats/c.samal.123/messages', { token: aliya, body: { text: 'ещё' } })).status, 429);
});
