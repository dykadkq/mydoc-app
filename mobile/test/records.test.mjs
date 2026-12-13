import test from 'node:test';
import assert from 'node:assert/strict';
import { historyEvents, prescriptionText, sexLabel } from '../src/lib/records.ts';
import { TEMPLATES, buildDetails } from '../../gateway/src/templates.ts';

test('patient sex supports gateway and legacy codes without guessing unknown values', () => {
  for (const v of ['m', '1', 1]) assert.equal(sexLabel(v), 'мужской');
  for (const v of ['f', '0', 0]) assert.equal(sexLabel(v), 'женский');
  for (const v of [null, undefined, '', 'unknown']) assert.equal(sexLabel(v), '');
});

function visitFromTemplate(id, values) {
  const { details } = buildDetails(TEMPLATES.find((tpl) => tpl.id === id), values);
  return { sections: details.map(({ group_name, data }) => ({ title: group_name, text: data })) };
}

test('prescriptions retain the original consultation text and ultrasound instructions only', () => {
  const consult = visitFromTemplate('consult_general', {
    diagnosis: 'Пример', prescriptions: 'Первая строка\nВторая строка', recommendations: 'Контроль',
  });
  assert.equal(prescriptionText(consult), 'Назначения: Первая строка\nВторая строка\nРекомендации: Контроль');
  const us = visitFromTemplate('us_abdomen', { conclusion: 'Описание', us_recommendations: 'Контроль\nПовторный визит' });
  assert.equal(prescriptionText(us), 'Контроль\nПовторный визит');
  assert.equal(prescriptionText({ sections: [{ title: 'Диагноз', text: 'Рекомендации: не выводить' }] }), '');
  assert.equal(prescriptionText({ sections: [{ title: 'Тағайындаулар', text: 'Бақылау' }] }), 'Бақылау');
});

test('history matches explicit visit links within a clinic, preserves standalone records and sorts by date and time', () => {
  const appt = (id, timeFrom, clinicId = 'a') => ({ id, timeFrom, clinicId, date: '2026-12-09', isPast: true });
  const card = {
    appointments: [appt(1, '12:00'), appt(1, '09:00', 'b'), appt(2, '16:00'),
      { ...appt(3, '14:00'), isPast: false }, { ...appt(4, '10:00'), isPast: false, status: 'cancelled' }],
    visits: [{ clinicId: 'a', id: 7, appointmentId: 1, date: '2026-12-09' },
      { clinicId: 'a', id: 8, appointmentId: null, date: '2026-12-02' }],
    labs: [{ id: 'cbc', date: '2026-12-07' }],
  };
  const { upcoming, history } = historyEvents(card);
  assert.deepEqual(upcoming.map((a) => a.id), [3]);
  assert.deepEqual(history.map((e) => e.key), ['appointment:a:2', 'visit:a:7', 'appointment:a:4', 'appointment:b:1', 'lab:cbc', 'visit:a:8']);
  assert.equal(history[1].time, '12:00');
  assert.deepEqual(historyEvents({ appointments: [], visits: [] }), { upcoming: [], history: [] });
});
