import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, TODAY } from './helpers.ts';
import { Dictation, parseWhen, rulesDraft, schemaFor } from '../src/dictation.ts';
import { findTemplate } from '../src/templates.ts';

const CONSULT = findTemplate('consult_general')!;
const US = findTemplate('us_abdomen')!;
const CERT = findTemplate('cert_075')!;

const AKHMETOVA = '77000000002';
const KIM = '77000000004';

test('keyword parser spreads a consultation over its fields', () => {
  const d = rulesDraft(
    CONSULT,
    'Жалобы на кашель и насморк три дня, слабость. Температура 37,5. Давление 120 на 80, пульс 78. Состояние удовлетворительное, зев гиперемирован, в лёгких хрипов нет. Диагноз ОРВИ. Назначаю парацетамол 500 мг при температуре выше 38,5. Рекомендую обильное питьё, постельный режим. Повторный приём через неделю.',
    '2026-12-12',
  );
  assert.equal(d.engine, 'rules');
  assert.equal(d.values.complaints, 'Кашель и насморк три дня, слабость');
  assert.equal(d.values.anamnesis, 'Длительность: три дня');
  assert.equal(d.values.state, 'удовлетворительное');
  assert.equal(d.values.temp, '37,5');
  assert.equal(d.values.bp, '120/80');
  assert.equal(d.values.pulse, '78');
  assert.match(String(d.values.objective), /^Зев гиперемирован/);
  assert.equal(d.values.diagnosis, 'ОРВИ');
  assert.equal(d.values.icd, 'J06.9');
  assert.deepEqual(d.suggested, ['icd'], 'the code came from the diagnosis name, the doctor confirms it');
  assert.match(String(d.values.prescriptions), /^Парацетамол 500 мг/);
  assert.equal(d.values.recommendations, 'Обильное питьё. Постельный режим');
  assert.equal(d.values.next_visit, '2026-12-19');
});

test('keyword parser copes with dictation without punctuation and keeps words like «давления» in place', () => {
  const d = rulesDraft(
    CONSULT,
    'пациентка жалуется на головную боль в затылке появилась неделю назад после стресса давление 160 на 95 диагноз артериальная гипертензия назначаю лизиноприл 10 мг утром рекомендую дневник давления контроль через 2 недели',
    '2026-12-12',
  );
  assert.equal(d.values.anamnesis, 'Появилась неделю назад после стресса');
  assert.equal(d.values.bp, '160/95');
  assert.equal(d.values.icd, 'I10');
  assert.equal(d.values.recommendations, 'Дневник давления');
  assert.equal(d.values.next_visit, '2026-12-26');
});

test('keyword parser reads an ultrasound and a certificate', () => {
  const us = rulesDraft(
    US,
    'Печень не увеличена, контуры ровные, эхогенность обычная. Желчный пузырь обычной формы, конкрементов нет. Поджелудочная железа диффузные изменения. Селезёнка не увеличена. Заключение: диффузные изменения поджелудочной железы.',
    '2026-12-12',
  );
  assert.deepEqual(
    [us.values.liver_size, us.values.liver_contour, us.values.liver_echo, us.values.gb_shape, us.values.gb_stones, us.values.pancreas, us.values.spleen],
    ['не увеличена', 'ровные', 'обычная', 'обычная', 'нет', 'диффузные изменения', 'не увеличена'],
  );
  assert.equal(us.values.liver_note, undefined, 'nothing beyond the choices was said about the liver');
  assert.equal(us.values.conclusion, 'Диффузные изменения поджелудочной железы');

  const cert = rulesDraft(CERT, 'Справка для школы, годен, противопоказаний нет, действительна до 31 мая 2027 года.', '2026-12-12');
  assert.deepEqual(cert.values, { purpose: 'по месту учёбы', valid_until: '2027-05-31', fit: 'годен', no_contra: true });
});

test('dates said in words', () => {
  assert.equal(parseWhen('через неделю', '2026-12-12'), '2026-12-19');
  assert.equal(parseWhen('через 10 дней', '2026-12-12'), '2026-12-22');
  assert.equal(parseWhen('через две недели', '2026-12-12'), '2026-12-26');
  assert.equal(parseWhen('20 декабря', '2026-12-12'), '2026-12-20');
  assert.equal(parseWhen('10 января', '2026-12-12'), '2027-01-10', 'a passed month means next year');
  assert.equal(parseWhen('до 31 декабря 2027 года', '2026-12-12'), '2027-12-31');
  assert.equal(parseWhen('на год', '2026-12-12'), '2027-12-12');
  assert.equal(parseWhen('когда-нибудь', '2026-12-12'), null);
});

test('Claude path: schema limits selects to their options, the answer is cleaned and inferred fields are marked', async () => {
  let sent: any = null;
  const dictation = new Dictation(async (params) => {
    sent = params;
    return {
      stop_reason: 'end_turn',
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            complaints: 'Кашель три дня',
            state: 'хорошее', // not an option: dropped
            temp: '37.4',
            diagnosis: 'ОРВИ',
            icd: 'J06.9',
            next_visit: 'через неделю', // not a date: dropped
            inferred: ['icd'],
          }),
        },
      ],
    } as any;
  });
  const d = await dictation.draft(CONSULT, 'кашель три дня температура 37 и 4 диагноз орви', '2026-12-12');
  assert.equal(sent.model, 'claude-opus-5-5');
  assert.equal(sent.fallbacks, 'default');
  assert.deepEqual(sent.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(sent.output_config.format.type, 'json_schema');
  assert.deepEqual(sent.output_config.format.schema.properties.state.enum, ['удовлетворительное', 'средней тяжести', 'тяжёлое', '']);
  assert.match(sent.messages[0].content, /Сегодня 2026-12-12/);
  assert.equal(d.engine, 'claude');
  assert.deepEqual(d.values, { complaints: 'Кашель три дня', temp: '37,4', diagnosis: 'ОРВИ', icd: 'J06.9' });
  assert.deepEqual(d.suggested, ['icd']);
});

test('Claude unreachable or declining: the keyword parser answers and says why', async () => {
  const down = new Dictation(async () => {
    throw new Error('network down');
  });
  const d = await down.draft(CONSULT, 'Жалобы на кашель. Диагноз ОРВИ.', '2026-12-12');
  assert.equal(d.engine, 'rules');
  assert.match(String(d.note), /Claude не ответил/);
  assert.equal(d.values.diagnosis, 'ОРВИ');

  const refused = new Dictation(async () => ({ stop_reason: 'refusal', content: [] }) as any);
  assert.match(String((await refused.draft(CONSULT, 'Жалобы на кашель. Диагноз ОРВИ.', '2026-12-12')).note), /отказался/);
});

test('every template gets a strict schema', () => {
  for (const t of [CONSULT, US, CERT]) {
    const s = schemaFor(t) as any;
    assert.equal(s.additionalProperties, false);
    assert.deepEqual(s.required.sort(), Object.keys(s.properties).sort());
  }
});

test('draft endpoint: only the doctor of the visit, a real text, nothing saved', async () => {
  const { call, login } = setup();
  const doc = await login('doctor', AKHMETOVA);
  const appt = (await call('GET', `/doctor/clinics/samal/schedule?date=${TODAY}`, { token: doc })).body.appointments.find((a: any) => a.patient.id === 123);
  const body = { appointmentId: appt.id, templateId: 'consult_general', text: 'Жалобы на кашель три дня. Температура 37,2. Диагноз ОРВИ. Рекомендую обильное питьё.' };

  const ok = await call('POST', '/doctor/clinics/samal/protocols/draft', { token: doc, body });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.engine, 'rules', 'no ANTHROPIC_API_KEY in tests');
  assert.equal(ok.body.values.diagnosis, 'ОРВИ');
  assert.equal(ok.body.values.temp, '37,2');

  const patient = await login('patient', '77000000001');
  const visits = (await call('GET', '/patient/visits', { token: patient })).body;
  assert.equal(visits.some((v: any) => v.appointmentId === appt.id), false, 'a draft is not a protocol');

  const kim = await login('doctor', KIM);
  assert.equal((await call('POST', '/doctor/clinics/samal/protocols/draft', { token: kim, body })).status, 403);
  assert.equal((await call('POST', '/doctor/clinics/samal/protocols/draft', { token: doc, body: { ...body, text: 'кашель' } })).status, 422);
  assert.equal((await call('POST', '/doctor/clinics/samal/protocols/draft', { token: patient, body })).status, 403);
});
