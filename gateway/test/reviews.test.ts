/** Reviews: a patient rates a visit that took place, the clinic owner sees stars per doctor, never the author. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, NOW } from './helpers.ts';
import { MemoryReviews, demoReviewRows, summarize } from '../src/reviews.ts';

const ALIYA = '77000000001';
const TIMUR = '77000000003';
const OWNER = '77000000009';

test('a patient rates an attended visit once; rating it again replaces the review', async () => {
  const reviews = new MemoryReviews();
  const { call, login } = setup({}, () => NOW, { reviews });
  const aliya = await login('patient', ALIYA);
  const past = (await call('GET', '/patient/appointments?scope=past', { token: aliya })).body;
  const attended = past.filter((a: any) => a.status === 'arrived');
  assert.ok(attended.length > 0, 'the demo has attended visits');
  for (const a of attended) {
    assert.equal(a.review, null);
    assert.equal(a.canReview, true);
  }
  const v = attended[0];
  const path = `/patient/clinics/${v.clinicId}/appointments/${v.id}/review`;
  const ok = await call('POST', path, { token: aliya, body: { rating: 5, tags: ['attentive', 'explained'], comment: '  Спасибо, всё понятно!  ' } });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, { rating: 5, tags: ['attentive', 'explained'], comment: 'Спасибо, всё понятно!' });

  const again = await call('POST', path, { token: aliya, body: { rating: 4, tags: ['long_wait'], comment: '' } });
  assert.equal(again.status, 200);
  assert.equal(reviews.rows.length, 1, 'one review per visit');
  assert.equal(reviews.rows[0].rating, 4);
  assert.match(reviews.rows[0].author_hash, /^[0-9a-f]{64}$/, 'the author is a hash, not a phone');
  assert.ok(!JSON.stringify(reviews.rows).includes(ALIYA));

  const after = (await call('GET', '/patient/appointments?scope=past', { token: aliya })).body;
  assert.deepEqual(after.find((a: any) => a.id === v.id && a.clinicId === v.clinicId).review, { rating: 4, tags: ['long_wait'], comment: '' });
});

test('only real, own, attended visits; stars, tags and comment are checked', async () => {
  const { call, login } = setup();
  const aliya = await login('patient', ALIYA);
  const past = (await call('GET', '/patient/appointments?scope=past', { token: aliya })).body;
  const v = past.find((a: any) => a.status === 'arrived');
  const path = `/patient/clinics/${v.clinicId}/appointments/${v.id}/review`;
  const bad = async (body: unknown) => (await call('POST', path, { token: aliya, body })).status;
  assert.equal(await bad({ rating: 0 }), 400);
  assert.equal(await bad({ rating: 6 }), 400);
  assert.equal(await bad({ rating: 4.5 }), 400);
  assert.equal(await bad({ rating: 5, tags: ['bribe'] }), 400);
  assert.equal(await bad({ rating: 5, comment: 'а'.repeat(501) }), 400);

  const upcoming = (await call('GET', '/patient/appointments', { token: aliya })).body[0];
  assert.equal((await call('POST', `/patient/clinics/${upcoming.clinicId}/appointments/${upcoming.id}/review`, { token: aliya, body: { rating: 5 } })).status, 409);

  const timur = await login('patient', TIMUR);
  assert.equal((await call('POST', path, { token: timur, body: { rating: 1 } })).status, 404, "someone else's visit");
  const owner = await login('manager', OWNER);
  assert.equal((await call('POST', path, { token: owner, body: { rating: 1 } })).status, 403);
});

test('the owner sees the average, stars and doctors, but no authors; demo clinics come with fictional reviews', async () => {
  const reviews = new MemoryReviews();
  const { call, login } = setup({}, () => NOW, { reviews });
  const owner = await login('manager', OWNER);
  const before = (await call('GET', '/manager/clinics/samal/reviews', { token: owner })).body;
  assert.ok(before.count > 5, 'fictional reviews fill the demo clinic');
  assert.equal(before.stars.reduce((a: number, b: number) => a + b, 0), before.count);
  assert.ok(before.average >= 1 && before.average <= 5);
  assert.ok(before.doctors.every((d: any) => d.name && d.count > 0));

  const aliya = await login('patient', ALIYA);
  const v = (await call('GET', '/patient/appointments?scope=past', { token: aliya })).body.find((a: any) => a.status === 'arrived' && a.clinicId === 'samal');
  await call('POST', `/patient/clinics/samal/appointments/${v.id}/review`, { token: aliya, body: { rating: 1, tags: ['rude'], comment: 'Нагрубили в регистратуре' } });
  const after = (await call('GET', '/manager/clinics/samal/reviews', { token: owner })).body;
  assert.equal(after.count, before.count + 1);
  assert.equal(after.stars[0], before.stars[0] + 1);
  assert.equal(after.latest[0].comment, 'Нагрубили в регистратуре');
  assert.equal(after.latest[0].doctorName, v.doctorName);
  const text = JSON.stringify(after);
  assert.ok(!text.includes('author') && !text.includes(ALIYA) && !text.includes('Алия'), 'no authors for the owner');

  assert.equal((await call('GET', '/manager/clinics/samal/reviews?days=0', { token: owner })).status, 400);
  assert.equal((await call('GET', '/manager/clinics/samal/reviews', { token: aliya })).status, 403);
});

test('summary math and the fictional reviews are stable', () => {
  const rows = demoReviewRows('samal', [[7, 'Ахметова Динара Сериковна'], [8, 'Ким Сергей Викторович']], NOW, 30);
  assert.deepEqual(rows, demoReviewRows('samal', [[7, 'Ахметова Динара Сериковна'], [8, 'Ким Сергей Викторович']], NOW, 30));
  assert.ok(rows.every((r) => Date.parse(r.created_at) <= NOW && Date.parse(r.created_at) > NOW - 30 * 86400_000));
  const week = demoReviewRows('samal', [[7, 'Ахметова Динара Сериковна']], NOW, 7);
  assert.ok(week.every((r) => Date.parse(r.created_at) > NOW - 7 * 86400_000));

  const s = summarize(
    [
      { clinic_id: 'x', appointment_id: 1, doctor_id: 1, doctor_name: 'А', rating: 5, tags: ['on_time'], comment: '', author_hash: 'h', created_at: '2026-12-01T10:00:00Z' },
      { clinic_id: 'x', appointment_id: 2, doctor_id: 1, doctor_name: 'А', rating: 4, tags: ['on_time', 'clean'], comment: 'ok', author_hash: 'h', created_at: '2026-12-02T10:00:00Z' },
      { clinic_id: 'x', appointment_id: 3, doctor_id: 2, doctor_name: 'Б', rating: 2, tags: [], comment: '', author_hash: 'h', created_at: '2026-12-03T10:00:00Z' },
    ],
    30,
  );
  assert.equal(s.average, 3.7);
  assert.deepEqual(s.stars, [0, 1, 0, 1, 1]);
  assert.deepEqual(s.tags, [{ tag: 'on_time', count: 2 }, { tag: 'clean', count: 1 }]);
  assert.deepEqual(s.doctors.map((d) => [d.name, d.average, d.count]), [['А', 4.5, 2], ['Б', 2, 1]]);
  assert.deepEqual(s.latest.map((l) => l.comment), ['ok']);
  assert.equal(summarize([], 30).average, null);
});
