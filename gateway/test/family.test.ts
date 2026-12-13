/** Family mode: relatives added by IIN open only with their consent or the clinic's confirmation. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CaptureSender, NOW, setup } from './helpers.ts';

const ALIYA = '77000000001';
const TIMUR = '77000000003';
const OWNER = '77000000009';
const MOTHER_IIN = '580310400078'; // Серикова Гульнара, her own phone +7 700 000 00 11
const AISULU_IIN = '200514600013'; // a child whose card carries Aliya's phone

test('an adult relative: IIN, initials to check, a WhatsApp code to her phone, then her records and booking', async () => {
  const sender = new CaptureSender();
  const { call, login } = setup({}, undefined, { sender });
  const aliya = await login('patient', ALIYA);

  const found = await call('POST', '/patient/family/lookup', { token: aliya, body: { iin: MOTHER_IIN } });
  assert.equal(found.status, 200, JSON.stringify(found.body));
  assert.equal(found.body.name, 'Серикова Г. А.', 'initials only');
  assert.equal(found.body.consent, 'code');
  assert.equal((await call('POST', '/patient/family/lookup', { token: aliya, body: { iin: '900515400017' } })).status, 409, 'her own IIN');
  assert.equal((await call('POST', '/patient/family/lookup', { token: aliya, body: { iin: '111111111111' } })).status, 404);

  const added = await call('POST', '/patient/family', { token: aliya, body: { iin: MOTHER_IIN, relation: 'parent' } });
  assert.equal(added.status, 200, JSON.stringify(added.body));
  assert.equal(added.body.member.status, 'code');
  const msg = sender.sent.find((m) => m.phone === '77000000011');
  assert.ok(msg, 'the code went to the mother, not to Aliya');
  assert.match(msg.text, /хочет добавить вас в семейный доступ/);
  const id = added.body.member.id;

  // Before the consent nothing opens and nothing can be booked for her.
  const kids = (await call('GET', '/patient/children', { token: aliya })).body;
  const mum = kids.find((k: any) => k.memberId === id);
  assert.equal(mum.access, 'code');
  assert.equal((await call('GET', `/patient/children/samal/${mum.id}/visits`, { token: aliya })).status, 404);
  const early = await call('POST', '/patient/clinics/samal/appointments', { token: aliya, body: { branchId: 1, serviceId: 301, doctorId: 9, date: '2026-12-10', time: '12:00', patientId: mum.id } });
  assert.notEqual(early.status, 200, 'no booking without consent');

  assert.equal((await call('POST', `/patient/family/${id}/confirm`, { token: aliya, body: { code: '000000' } })).status, 401);
  const code = msg.text.match(/код (\d{6})/)![1];
  const ok = await call('POST', `/patient/family/${id}/confirm`, { token: aliya, body: { code } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.status, 'confirmed');

  const visits = await call('GET', `/patient/children/samal/${mum.id}/visits`, { token: aliya });
  assert.equal(visits.status, 200, JSON.stringify(visits.body));
  assert.ok(visits.body.some((v: any) => v.sections.some((s: any) => /сердечная недостаточность/.test(s.text))));

  const booked = await call('POST', '/patient/clinics/samal/appointments', { token: aliya, body: { branchId: 1, serviceId: 301, doctorId: 9, date: '2026-12-10', time: '12:00', patientId: mum.id } });
  assert.equal(booked.status, 200, JSON.stringify(booked.body));
  const upcoming = (await call('GET', '/patient/appointments?scope=upcoming', { token: aliya })).body;
  assert.ok(upcoming.some((a: any) => a.id === booked.body.appointment.id && a.patient?.fio === 'Серикова Гульнара Ахметовна'), 'her visit is in the family list');

  assert.equal((await call('POST', '/patient/family', { token: aliya, body: { iin: MOTHER_IIN, relation: 'parent' } })).status, 409, 'added twice');
  assert.equal((await call('DELETE', `/patient/family/${id}`, { token: aliya })).status, 200);
  assert.equal((await call('GET', `/patient/children/samal/${mum.id}/visits`, { token: aliya })).status, 404, 'removed: closed again');
});

test("a child added by IIN opens only after the clinic confirms; a stranger's consent code is not enough to guess", async () => {
  const { call, login } = setup();
  const timur = await login('patient', TIMUR);
  const added = await call('POST', '/patient/family', { token: timur, body: { iin: AISULU_IIN, relation: 'child' } });
  assert.equal(added.status, 200, JSON.stringify(added.body));
  assert.equal(added.body.member.status, 'clinic');
  const child = (await call('GET', '/patient/children', { token: timur })).body.find((k: any) => k.memberId === added.body.member.id);
  assert.equal(child.access, 'pending');
  assert.equal((await call('GET', `/patient/children/bereke/${child.id}/visits`, { token: timur })).status, 404);

  const owner = await login('manager', OWNER);
  const req = (await call('GET', '/manager/clinics/bereke/guardians', { token: owner })).body.find((g: any) => g.status === 'pending' && /Оспанов/.test(g.parentName));
  assert.ok(req, 'the clinic sees the request');
  assert.equal((await call('POST', `/manager/clinics/bereke/guardians/${req.id}`, { token: owner, body: { decision: 'confirm' } })).status, 200);
  assert.equal((await call('GET', `/patient/children/bereke/${child.id}/visits`, { token: timur })).status, 200);
});

test('IIN lookups are limited and need a patient', async () => {
  const { call, login } = setup();
  const aliya = await login('patient', ALIYA);
  for (let i = 0; i < 10; i++) await call('POST', '/patient/family/lookup', { token: aliya, body: { iin: '111111111111' } });
  assert.equal((await call('POST', '/patient/family/lookup', { token: aliya, body: { iin: MOTHER_IIN } })).status, 429);
  const doctor = await login('doctor', '77000000004');
  assert.equal((await call('POST', '/patient/family/lookup', { token: doctor, body: { iin: MOTHER_IIN } })).status, 403);
});

test('adding and removing a relative in a loop still counts against the hourly IIN limit', async () => {
  const { call, login } = setup();
  const aliya = await login('patient', ALIYA);
  let limited = 0;
  for (let i = 0; i < 12; i++) {
    const added = await call('POST', '/patient/family', { token: aliya, body: { iin: AISULU_IIN, relation: 'child' } });
    if (added.status === 429) {
      limited = i;
      break;
    }
    assert.equal(added.status, 200, JSON.stringify(added.body));
    assert.equal((await call('DELETE', `/patient/family/${added.body.member.id}`, { token: aliya })).status, 200);
  }
  assert.equal(limited, 10, 'the 11th add in an hour is refused');
});

test('consent codes to one relative\'s phone are rate-limited, whoever asks', async () => {
  const sender = new CaptureSender();
  let t = NOW;
  const clock = { advance: (ms: number) => (t += ms) };
  // Sessions are signed against the same clock, so they stay valid while it moves a few minutes.
  const { call, login } = setup({}, () => t, { sender });
  const aliya = await login('patient', ALIYA);
  const added = await call('POST', '/patient/family', { token: aliya, body: { iin: MOTHER_IIN, relation: 'parent' } });
  assert.equal(added.status, 200, JSON.stringify(added.body));
  const id = added.body.member.id;
  // A resend right away is refused: one code a minute to that number.
  assert.equal((await call('POST', `/patient/family/${id}/resend`, { token: aliya })).status, 429);
  let refused = false;
  for (let i = 0; i < 4; i++) {
    clock.advance(61_000);
    const r = await call('POST', `/patient/family/${id}/resend`, { token: aliya });
    if (r.status === 429) refused = true;
  }
  assert.ok(refused, 'the hourly cap on codes to her phone kicks in');
  assert.ok(sender.sent.filter((m) => m.phone === '77000000011').length <= 3);
});
