import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tidy, tidyText } from '../src/mydoc/tidy.ts';

test('typos in the live clinic names are fixed, people and free text are not', () => {
  assert.equal(tidyText('Узи почее'), 'УЗИ почек');
  assert.equal(tidyText('Оснновная'), 'Основная');
  assert.equal(tidyText('Онлайн кон-ция акушера гинеколога'), 'Онлайн-консультация акушера-гинеколога');
  assert.equal(tidyText('Узиева Алия'), 'Узиева Алия');
  const answer = tidy({ data: [{ name: 'Узи почее', comment: 'Узи почее', details: [{ serv_name: 'Оснновная' }] }] });
  assert.deepEqual(answer, { data: [{ name: 'УЗИ почек', comment: 'Узи почее', details: [{ serv_name: 'Основная' }] }] });
});
