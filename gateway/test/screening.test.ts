/** «Обследование для семьи»: a diagnosis leads to tests for relatives, sent only where the patient chooses. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CaptureSender, setup, TODAY } from './helpers.ts';
import { icdCodes, MANUAL_MARK, rulesFor } from '../src/screening.ts';
import { findTemplate } from '../src/templates.ts';

const ALIYA = '77000000001';
const MOTHER = '77000000011'; // Серикова Гульнара, card 127 in Samal
const MOTHER_IIN = '580310400078';
const AKHMETOVA = '77000000002';

test('rules follow the ICD code in the conclusion, or the doctor\'s tick', () => {
  assert.deepEqual(icdCodes('Сахарный диабет 2 типа (E11.9), артериальная гипертензия I10'), ['E11.9', 'I10']);
  assert.deepEqual(rulesFor('Диагноз: Сахарный диабет 2 типа (E11.9)').map((r) => r.id), ['diabetes']);
  assert.deepEqual(rulesFor('Хронический гепатит C (B18.2)').map((r) => r.id), ['hep_c']);
  assert.deepEqual(rulesFor('Железодефицитная анемия лёгкой степени (D50.9)'), [], 'not every diagnosis concerns the family');
  assert.deepEqual(rulesFor(`Рекомендации: покой\n${MANUAL_MARK}`).map((r) => r.id), ['manual']);
  // The tick in the protocol prints exactly the phrase the rules look for.
  const field = findTemplate('consult_general')!.groups.flatMap((g) => g.fields).find((f) => f.id === 'family_screening');
  assert.equal(field?.label, MANUAL_MARK);
});

async function scene() {
  const sender = new CaptureSender();
  const { call, login } = setup({}, undefined, { sender });
  const doc = await login('doctor', AKHMETOVA);
  const aliya = await login('patient', ALIYA);
  const day = (await call('GET', `/doctor/clinics/samal/schedule?date=${TODAY}`, { token: doc })).body;
  const appt = day.appointments.find((a: any) => a.patient.id === 123);
  const values = {
    complaints: 'Жажда, сухость во рту', state: 'удовлетворительное', diagnosis: 'Сахарный диабет 2 типа (E11.9)', icd: 'E11.9',
    recommendations: 'Диета, контроль глюкозы', family_screening: true,
  };
  const saved = await call('POST', '/doctor/clinics/samal/protocols', { token: doc, body: { appointmentId: appt.id, templateId: 'consult_general', values } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  // Aliya's mother joins her family with a WhatsApp code: the consent the recommendation needs.
  const added = await call('POST', '/patient/family', { token: aliya, body: { iin: MOTHER_IIN, relation: 'parent' } });
  const code = sender.sent.find((m) => m.phone === MOTHER)!.text.match(/код (\d{6})/)![1];
  assert.equal((await call('POST', `/patient/family/${added.body.member.id}/confirm`, { token: aliya, body: { code } })).status, 200);
  return { call, login, sender, aliya, motherId: added.body.member.id as number };
}

test('the patient sees the recommendation, sends it to her mother, and the mother gets tests without the diagnosis', async () => {
  const { call, login, sender, aliya, motherId } = await scene();
  const list = (await call('GET', '/patient/screening', { token: aliya })).body;
  const rec = list.recommendations.find((r: any) => r.title === 'Сахарный диабет 2 типа');
  assert.ok(rec, JSON.stringify(list));
  assert.equal(rec.who, 'blood');
  assert.match(rec.diagnosis, /E11\.9/, 'the patient sees her own diagnosis');
  assert.deepEqual(list.relatives.map((r: any) => r.id), [motherId]);

  const before = sender.sent.length;
  const shared = await call('POST', '/patient/screening/share', { token: aliya, body: { key: rec.key, memberIds: [motherId], withReason: false } });
  assert.equal(shared.status, 200, JSON.stringify(shared.body));
  assert.equal(shared.body.results[0].status, 'sent');
  const msg = sender.sent.slice(before).find((m) => m.phone === MOTHER)!;
  assert.match(msg.text, /Глюкоза крови натощак/);
  assert.doesNotMatch(msg.text, /диабет|E11/i, 'no diagnosis without the patient\'s consent');

  // Sent once: a second tap does not message her again.
  const again = await call('POST', '/patient/screening/share', { token: aliya, body: { key: rec.key, memberIds: [motherId], withReason: false } });
  assert.equal(again.body.results[0].status, 'already');
  assert.equal((await call('GET', '/patient/screening', { token: aliya })).body.recommendations.find((r: any) => r.key === rec.key).sentTo.length, 1);

  // The mother signs in with her own phone and sees the invitation, then hides it.
  const sent = await call('POST', '/auth/code', { body: { login: MOTHER } });
  const mother = (await call('POST', '/auth/code/verify', { body: { login: MOTHER, code: sender.sent.at(-1)!.text.match(/(\d{6})/)![1] } })).body.token;
  assert.equal(sent.status, 200);
  const invites = (await call('GET', '/patient/screening/invites', { token: mother })).body;
  assert.equal(invites.length, 1);
  assert.equal(invites[0].reason, null);
  assert.deepEqual(invites[0].tests, ['Глюкоза крови натощак', 'Гликированный гемоглобин (HbA1c)']);
  assert.equal(invites[0].fromName, 'Серикова А. К.');
  assert.equal((await call('DELETE', `/patient/screening/invites/${invites[0].id}`, { token: mother })).status, 200);
  assert.deepEqual((await call('GET', '/patient/screening/invites', { token: mother })).body, []);
  void login;
});

test('with the patient\'s consent the relative also sees a short reason, still not the conclusion', async () => {
  const { call, sender, aliya, motherId } = await scene();
  const rec = (await call('GET', '/patient/screening', { token: aliya })).body.recommendations.find((r: any) => r.title === 'Сахарный диабет 2 типа');
  await call('POST', '/patient/screening/share', { token: aliya, body: { key: rec.key, memberIds: [motherId], withReason: true } });
  const msg = sender.sent.filter((m) => m.phone === MOTHER).at(-1)!;
  assert.match(msg.text, /Причина: в семье выявлен сахарный диабет/);
  assert.doesNotMatch(msg.text, /E11|жажда/i);
});

test('only consenting relatives, only by the patient herself', async () => {
  const { call, login, aliya } = await scene();
  const rec = (await call('GET', '/patient/screening', { token: aliya })).body.recommendations[0];
  assert.equal((await call('POST', '/patient/screening/share', { token: aliya, body: { key: rec.key, memberIds: [999], withReason: false } })).status, 404);
  assert.equal((await call('POST', '/patient/screening/share', { token: aliya, body: { key: 'samal:1:tb', memberIds: [1], withReason: false } })).status, 404);
  const timur = await login('patient', '77000000003');
  assert.equal((await call('POST', '/patient/screening/share', { token: timur, body: { key: rec.key, memberIds: [1], withReason: false } })).status, 404, 'not his recommendation');
  const doc = await login('doctor', AKHMETOVA);
  assert.equal((await call('GET', '/patient/screening', { token: doc })).status, 403);
  const guest = (await call('POST', '/auth/guest')).body.token;
  assert.deepEqual((await call('GET', '/patient/screening', { token: guest })).body, { recommendations: [], relatives: [] });
});

test('duplicate memberIds in screeningShare send only one WhatsApp message', async () => {
  const { call, sender, aliya, motherId } = await scene();
  const rec = (await call('GET', '/patient/screening', { token: aliya })).body.recommendations[0];
  const before = sender.sent.length;
  const shared = await call('POST', '/patient/screening/share', { token: aliya, body: { key: rec.key, memberIds: [motherId, motherId], withReason: false } });
  assert.equal(shared.status, 200);
  assert.equal(shared.body.results.length, 1);
  assert.equal(sender.sent.slice(before).filter((m) => m.phone === MOTHER).length, 1);
});
