import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CaptureSender, setup } from './helpers.ts';
import { mergeSchedules, visitKey } from '../../mobile/src/lib/schedule.ts';
import { createRehearsal } from '../src/rehearsal.ts';

test('команда репетиции находит конфликт и свободную замену для каждого дня недели', async () => {
  for (let i = 0; i < 7; i++) {
    const now = Date.parse('2026-12-12T08:00:00Z') + i * 86400000;
    const { gateway, date, time, alternatives } = await createRehearsal(() => now);
    assert.ok(gateway.deps.clinics.every((c) => c.api.mode === 'demo'));
    const patient = await gateway.authenticate((await gateway.patientLogin('77000000001', 'demo2026')).token);
    const booking = { branchId: 1, serviceId: 701, doctorId: 23, date, time };
    await assert.rejects(gateway.book(patient, 'bereke', booking, null), { code: 'booking_overlap' });
    assert.equal(alternatives[0].date, date);
    await gateway.book(patient, 'bereke', { ...booking, ...alternatives[0] }, null);
    if (!i) assert.deepEqual([date, time, ...alternatives.map((s) => s.time)], ['2026-12-14', '11:00', '12:55', '13:40']);
  }
});

test('Две клиники → предупреждение → свободный приём → заключение → Пульс', async () => {
  // Fixed Saturday in Almaty. No external MIS, real notifications or shared database.
  const { call } = setup({ DEMO_TRAFFIC: '1' }, () => Date.parse('2026-12-12T08:00:00Z'), { sender: new CaptureSender() });
  const login = async (login: string, password: string) => {
    const r = await call('POST', '/auth/login', { body: { login, password } });
    assert.equal(r.status, 200);
    return r.body.token;
  };
  const patient = await login('77000000001', 'demo2026');
  const doctor = await login('77000000002', 'doctor2026');
  const owner = await login('77000000009', 'admin2026');
  const get = async (path: string, token: string) => {
    const r = await call('GET', path, { token });
    assert.equal(r.status, 200, path);
    return r.body;
  };
  const date = '2026-12-14';
  const pulse = (id: string) => get(`/manager/clinics/${id}/pulse?date=${date}`, owner);
  const before = await pulse('bereke');
  const samal = await pulse('samal');
  const clinics = await get('/doctor/clinics', doctor);
  assert.deepEqual(clinics.map((c: any) => c.id), ['samal', 'bereke']);
  const schedule = async () => mergeSchedules(await Promise.all(clinics.map((c: any) =>
    get(`/doctor/clinics/${c.id}/schedule?date=${date}`, doctor))));
  const original = await schedule();
  const clashes = original.appointments.filter((a) => a.timeFrom === '10:40' && original.conflicts.has(visitKey(a)));
  assert.deepEqual(clashes.map((a) => a.clinicId).sort(), ['bereke', 'samal']);
  assert.ok(original.appointments.some((a) => a.clinicId === 'samal' && a.timeFrom === '11:00' && a.patient?.id === 123));
  const path = '/patient/clinics/bereke/appointments';
  const body = { branchId: 1, doctorId: 23, serviceId: 701, date, time: '11:00' };
  const slots = await get(`/clinics/bereke/branches/1/slots?doctorId=23&serviceId=701&date=${date}`, patient);
  assert.ok(slots.times.includes(body.time), 'clinic B alone thinks the doctor is free');
  for (const endpoint of [path + '/check', path]) {
    const r = await call('POST', endpoint, { token: patient, body });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'booking_overlap');
    assert.deepEqual(r.body.error.details, {
      reason: 'patient', clinicName: 'Демо-клиника «Самал»', from: '11:00', to: '11:20',
      alternatives: [{ date, time: '12:55' }, { date, time: '13:40' }],
    });
  }
  const other = await call('POST', path + '/check', { token: patient, body: { ...body, time: '12:00' } });
  assert.equal(other.body.error.details.reason, 'doctor');
  assert.deepEqual(Object.keys(other.body.error.details).sort(), ['alternatives', 'reason']);
  const chosen = { ...body, time: '13:40' };
  assert.equal((await call('POST', path + '/check', { token: patient, body: chosen })).status, 200);
  assert.equal((await pulse('bereke')).counts.total, before.counts.total, 'previews and refusals never write');
  const r = await call('POST', path, { token: patient, body: chosen });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.appointment.id;
  const day = await schedule();
  assert.equal(day.count, original.count + 1);
  const visit = day.appointments.find((a) => a.clinicId === 'bereke' && a.id === id)!;
  assert.equal(visit.patient?.id, 555);
  assert.equal(visit.timeFrom, '13:40');
  assert.ok(!day.conflicts.has(visitKey(visit)));
  assert.deepEqual(day.appointments.map((a) => a.timeFrom), day.appointments.map((a) => a.timeFrom).sort());
  const card = await get(`/doctor/clinics/bereke/patients/${visit.patient!.id}`, doctor);
  assert.ok(card.appointments.some((a: any) => a.id === id));
  const template = (await get('/doctor/templates', doctor)).find((t: any) => t.id === 'cert_075');
  const saved = await call('POST', '/doctor/clinics/bereke/protocols', {
    token: doctor, body: { appointmentId: id, templateId: template.id, values: { purpose: 'по месту учёбы', fit: 'годен' } },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.savedTo, 'demo');
  const record = (await get('/patient/visits', patient)).find((v: any) =>
    v.clinicId === 'bereke' && v.appointmentId === id && v.id === saved.body.id);
  assert.ok(record?.sections.some((s: any) => s.text.includes('по месту учёбы')));
  const after = await pulse('bereke');
  assert.equal(after.counts.total - before.counts.total, 1);
  assert.equal(after.bookedMin - before.bookedMin, 20);
  assert.equal(after.revenueExpected - before.revenueExpected, 5000);
  assert.deepEqual(await pulse('samal'), samal);
});
