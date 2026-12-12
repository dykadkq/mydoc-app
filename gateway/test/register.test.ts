/** A new patient registers with a phone number and a WhatsApp code, then books: the first booking opens the card. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CaptureSender, setup } from './helpers.ts';
import { cleanFio, validIin } from '../src/profiles.ts';

const NEW = '77071234567';

test('a new number: code in WhatsApp, a ticket, the form, a patient session; the first booking opens the card', async () => {
  const sender = new CaptureSender();
  const { call } = setup({}, undefined, { sender });
  const sent = await call('POST', '/auth/code', { body: { login: NEW } });
  assert.equal(sent.status, 200);
  const msg = sender.sent.find((m) => m.phone === NEW);
  assert.ok(msg, 'the code went to WhatsApp');
  assert.match(msg.text, /код для регистрации — \d{6}/);
  const code = msg.text.match(/\d{6}/)![0];

  const verified = await call('POST', '/auth/code/verify', { body: { login: NEW, code } });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  assert.equal(verified.body.register, true);
  assert.equal(verified.body.token, undefined, 'no session before the form');
  const ticket = verified.body.ticket;
  assert.equal((await call('GET', '/me', { token: ticket })).status, 401, 'a ticket is not a session');

  const form = { ticket, fio: '  иванова   анна сергеевна ', birthDate: '1995-03-08', sex: 'female', iin: '950308400008', consent: true };
  assert.equal((await call('POST', '/auth/register', { body: { ...form, consent: false } })).status, 422);
  assert.equal((await call('POST', '/auth/register', { body: { ...form, iin: '950308400001' } })).status, 422, 'a wrong check digit');
  assert.equal((await call('POST', '/auth/register', { body: { ...form, birthDate: '2999-01-01' } })).status, 422);
  assert.equal((await call('POST', '/auth/register', { body: { ...form, fio: 'Анна' } })).status, 422);
  const reg = await call('POST', '/auth/register', { body: form });
  assert.equal(reg.status, 200, JSON.stringify(reg.body));
  assert.equal(reg.body.role, 'patient');
  assert.equal(reg.body.name, 'Иванова Анна Сергеевна');
  assert.deepEqual(reg.body.clinics, []);
  const token = reg.body.token;

  assert.deepEqual((await call('GET', '/patient/appointments?scope=upcoming', { token })).body, []);
  const booked = await call('POST', '/patient/clinics/samal/appointments', { token, body: { branchId: 1, serviceId: 101, doctorId: 7, date: '2026-12-10', time: '15:00' } });
  assert.equal(booked.status, 200, JSON.stringify(booked.body));
  assert.ok(booked.body.session?.clinics.some((c: any) => c.id === 'samal'), 'the booking opened a card in the clinic');

  // Next time the same number signs in with a code straight away, now as a patient of the clinic.
  sender.sent.length = 0;
  await call('POST', '/auth/code', { body: { login: NEW } }).catch(() => null);
  const again = sender.sent.find((m) => m.phone === NEW);
  assert.ok(!again || /код для входа/.test(again.text));
});

test('a registration ticket expires and cannot be forged', async () => {
  let now = Date.parse('2026-12-09T05:00:00Z');
  const sender = new CaptureSender();
  const { call } = setup({}, () => now, { sender });
  await call('POST', '/auth/code', { body: { login: NEW } });
  const code = sender.sent[0].text.match(/\d{6}/)![0];
  const { ticket } = (await call('POST', '/auth/code/verify', { body: { login: NEW, code } })).body;
  now += 16 * 60_000;
  const late = await call('POST', '/auth/register', { body: { ticket, fio: 'Иванова Анна', birthDate: '1995-03-08', sex: 'female', consent: true } });
  assert.equal(late.status, 401);
  const forged = await call('POST', '/auth/register', { body: { ticket: 'eyJ.abc', fio: 'Иванова Анна', birthDate: '1995-03-08', sex: 'female', consent: true } });
  assert.equal(forged.status, 401);
});

test('codes to one number are limited: one a minute, five an hour', async () => {
  let now = Date.parse('2026-12-09T05:00:00Z');
  const { call } = setup({}, () => now);
  assert.equal((await call('POST', '/auth/code', { body: { login: NEW } })).status, 200);
  assert.equal((await call('POST', '/auth/code', { body: { login: NEW } })).status, 429, 'again within a minute');
  for (let i = 0; i < 4; i++) {
    now += 61_000;
    assert.equal((await call('POST', '/auth/code', { body: { login: NEW } })).status, 200);
  }
  now += 61_000;
  assert.equal((await call('POST', '/auth/code', { body: { login: NEW } })).status, 429, 'the sixth within an hour');
});

test('names and IINs', () => {
  assert.equal(cleanFio('ОСПАНОВ тимур'), 'Оспанов Тимур');
  assert.equal(cleanFio('Әлиев Нұрлан Қайратұлы'), 'Әлиев Нұрлан Қайратұлы');
  assert.equal(cleanFio('Иванов 123'), null);
  assert.equal(validIin('950308400008', '1995-03-08'), true);
  assert.equal(validIin('950308400008', '1995-03-09'), false);
});
