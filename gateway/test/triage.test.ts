import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';
import { triage } from '../src/triage.ts';

test('symptoms point to a doctor, with the words that led there', () => {
  const t = triage('Третий день температура и кашель, слабость');
  assert.equal(t.urgent, null);
  assert.equal(t.matches[0].specialty, 'Терапевт');
  assert.ok(t.matches[0].because.length >= 2);
  assert.equal(triage('Скачет давление, одышка и отёки ног').matches[0].specialty, 'Кардиолог');
  assert.equal(triage('у ребёнка сыпь').matches.some((m) => m.specialty === 'Педиатр'), true);
  assert.equal(triage('что-то непонятное').matches[0].specialty, 'Терапевт', 'unknown → the general practitioner');
});

test('dangerous symptoms send to the ambulance first', () => {
  const t = triage('Сильная боль в груди и не могу дышать');
  assert.match(String(t.urgent), /103/);
  assert.deepEqual(t.matches, []);
});

test('triage endpoint works without a session', async () => {
  const { call } = setup();
  const r = await call('POST', '/triage', { body: { text: 'болит живот и тошнота' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.matches[0].search, 'УЗИ');
});
