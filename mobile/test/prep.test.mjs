import assert from 'node:assert/strict';
import test from 'node:test';

import { kkMore } from '../src/i18n/kk-more.ts';
import { visitPrep } from '../src/lib/prep.ts';

const text = (services, child) => visitPrep(services, child).map((row) => row.text).join(' ');

test('document reminder works without a recognised service and changes for a child', () => {
  assert.match(text([]), /удостоверение/);
  assert.match(text(['Консультация терапевта']), /лекарств/);
  assert.match(text(['Консультация терапевта'], true), /документ ребёнка/);
  assert.doesNotMatch(text(['Консультация терапевта'], false), /ребёнка/);
  assert.match(text(['Консультация педиатра']), /прививочный паспорт/);
});

test('preparation is specific to the test and asks for instructions instead of prescribing fasting', () => {
  for (const name of ['УЗИ органов брюшной полости', 'УЗИ печени', 'ОАК', 'Общий анализ крови']) {
    const prep = text([name]);
    assert.match(prep, /Уточните.*нужно ли.*натощак/);
    assert.doesNotMatch(prep, /не ешьте|часов|литр/);
  }
  assert.match(text(['УЗИ почек']), /мочевой пузырь/);
  assert.doesNotMatch(text(['УЗИ щитовидной железы', 'Консультация по поводу почек']), /натощак|мочевой пузырь/);
  assert.doesNotMatch(text(['Скрининг зрения']), /обменную карту/);
  assert.doesNotMatch(text(['Медицинская справка']), /075/);
});

test('combined services deduplicate reminders and all displayed rows have Kazakh translations', () => {
  const services = [
    'ЭКГ с расшифровкой', 'Консультация кардиолога', 'Медицинская справка 075/у',
    'УЗИ органов малого таза', 'УЗИ ОБП', 'ОАК', 'ХГЧ', 'ОАМ', 'Мазок', 'Скрининг беременности',
    'Консультация педиатра',
  ];
  const items = visitPrep(services);
  assert.equal(items.filter((x) => x.text.includes('ЭКГ')).length, 1);
  assert.equal(items.filter((x) => x.text.includes('сдать') || x.text.includes('сдавать кровь')).length, 1);
  assert.equal(items.filter((x) => x.text.includes('075/у')).length, 1);
  for (const name of [...services, 'Справка', 'Приём терапевта', 'УЗИ щитовидной железы']) {
    for (const row of visitPrep([name])) assert.ok(kkMore[row.text], row.text);
  }
});
