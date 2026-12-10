/** Clinic news: the owner posts, the clinic's patients read; fictional posts fill the demo clinics. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';
import { MemoryNews } from '../src/news.ts';

const ALIYA = '77000000001';
const OWNER = '77000000009';

test('patients read the news of their clinics; the owner posts and deletes', async () => {
  const news = new MemoryNews();
  const { call, login } = setup({}, undefined, { news });
  const aliya = await login('patient', ALIYA);
  const owner = await login('manager', OWNER);

  const before = (await call('GET', '/patient/news', { token: aliya })).body;
  assert.ok(before.length >= 3, 'demo clinics come with fictional news');
  assert.ok(before.every((n: any) => n.demo === true && n.title && n.clinicName));
  const dates = before.map((n: any) => n.date);
  assert.deepEqual(dates, [...dates].sort().reverse(), 'newest first');

  const posted = await call('POST', '/manager/clinics/samal/news', { token: owner, body: { title: '  Новый УЗИ-аппарат  ', body: 'Экспертного класса, с 15 декабря.' } });
  assert.equal(posted.status, 200);
  assert.equal(posted.body.title, 'Новый УЗИ-аппарат');
  assert.equal(news.rows[0].author_name.length > 0, true);

  const after = (await call('GET', '/patient/news', { token: aliya })).body;
  assert.equal(after[0].id, posted.body.id, 'the new post is on top');
  assert.equal(after[0].demo, false);

  assert.equal((await call('DELETE', `/manager/clinics/samal/news/${posted.body.id}`, { token: owner })).status, 200);
  assert.equal((await call('GET', '/patient/news', { token: aliya })).body[0].id === posted.body.id, false);
  assert.equal((await call('DELETE', `/manager/clinics/samal/news/${before[0].id}`, { token: owner })).status, 404, 'fictional posts stay');
});

test('only the owner posts, and the text is checked', async () => {
  const { call, login } = setup();
  const aliya = await login('patient', ALIYA);
  const owner = await login('manager', OWNER);
  assert.equal((await call('POST', '/manager/clinics/samal/news', { token: aliya, body: { title: 'Спам' } })).status, 403);
  assert.equal((await call('POST', '/manager/clinics/samal/news', { token: owner, body: { title: 'Ок' } })).status, 400, 'too short');
  assert.equal((await call('POST', '/manager/clinics/samal/news', { token: owner, body: { title: 'Заголовок', body: 'а'.repeat(1001) } })).status, 400);
  assert.equal((await call('POST', '/manager/clinics/nope/news', { token: owner, body: { title: 'Заголовок' } })).status, 403);
  assert.equal((await call('GET', '/manager/clinics/samal/news', { token: owner })).status, 200);
});
