import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, NOW } from './helpers.ts';
import { exposure, outageImpact, visitValue } from '../src/outage-impact.ts';

const path = '/patient/clinics/samal/appointments';
const manager = '/manager/clinics/samal/outages';
const report = { branchId: 1, equipment: 'Аппарат УЗИ', serviceIds: [201], dateFrom: '2026-12-09', dateTo: '2026-12-11' };

async function incident() {
  let now = NOW;
  const { login, call, gateway } = setup({}, () => now);
  const patient = await login('patient', '77000000003');
  const owner = await login('manager', '77000000009');
  const doctor = await login('doctor', '77000000002');
  const booked = await call('POST', path, { token: patient, body: { branchId: 1, doctorId: 8, serviceId: 201, date: '2026-12-10', time: '14:00' } });
  const id = booked.body.appointment.id;
  const broken = await call('POST', '/doctor/clinics/samal/outages', { token: doctor, body: report });
  assert.equal(broken.status, 200);
  const offers = async (token = patient) => call('GET', path + '/' + id + '/alternatives', { token });
  const transfer = async (offer: string, token = patient) => call('POST', path + '/' + id + '/transfer', { token, body: { offer } });
  const stats = async () => (await call('GET', manager, { token: owner })).body.find((o: any) => o.id === broken.body.id);
  const api = gateway.clinic('samal').api;
  return { id, patient, owner, doctor, call, login, api, offers, transfer, stats, advance: () => { now += 650000; } };
}

test('same procedure at a different branch, original after repair, and credit at the actual lower price', async () => {
  const { id, patient, doctor, call, api, offers, transfer, stats } = await incident();
  const before = await stats();
  assert.equal(before.impact.atRisk, before.affected * 9000);
  assert.equal(before.impact.moved, 0);
  assert.equal((await call('GET', '/doctor/clinics/samal/outages', { token: doctor })).body[0].impact, undefined);
  const list = await offers();
  assert.equal(list.status, 200, JSON.stringify(list.body));
  const next = list.body.find((x: any) => x.branchId === 2);
  assert.ok(list.body.some((x: any) => x.doctorId !== 8 && x.branchId === 2), 'offer another qualified doctor');
  assert.ok(next.distanceKm > 0 && next.price === 8500 && next.date <= report.dateTo);
  assert.ok(list.body.some((x: any) => x.branchId === 1 && x.date > report.dateTo));
  const responses = await Promise.all([transfer(next.offer), transfer(next.offer)]);
  assert.equal(responses.filter((x) => x.status === 200).length, 1, JSON.stringify(responses));
  const newId = responses.find((x) => x.status === 200)!.body.id;
  assert.equal((await api.journal({ id }))[0].rec_status, 0);
  const moved = (await api.journal({ id: newId }))[0];
  assert.equal(moved.patient_id, 124);
  assert.equal(moved.branch_id, 2);
  assert.equal(moved.details[0].service_id, 1201);
  assert.equal((await stats()).impact.saved, 8500);
  assert.equal((await stats()).impact.moved, 1);
  assert.equal((await call('DELETE', path + '/' + newId, { token: patient })).status, 200);
  assert.equal((await stats()).impact.saved, 0);
  assert.equal((await stats()).impact.moved, 0);
});

test('own clinic move keeps the visit ID and is credited only once, including after repair', async () => {
  const { id, patient, owner, call, offers, transfer, stats } = await incident();
  const own = (await offers()).body.find((x: any) => x.branchId === 1);
  assert.equal((await transfer(own.offer)).body.id, id);
  assert.equal((await transfer(own.offer)).status, 409);
  assert.equal((await stats()).impact.saved, 9000);
  await call('DELETE', manager + '/' + (await stats()).id, { token: owner });
  assert.equal((await call('PATCH', path + '/' + id, { token: patient, body: { date: '2026-12-14', time: '15:00' } })).status, 200);
  assert.equal((await stats()).impact.moved, 1);
  assert.equal((await stats()).impact.saved, 9000);
});

test('only the owner can use an unexpired offer for the same incident', async () => {
  const { offers, login, transfer, advance, doctor, stats } = await incident();
  const stranger = await login('patient', '77000000001');
  assert.equal((await offers(stranger)).status, 404);
  assert.equal((await offers(doctor)).status, 403);
  const choice = (await offers()).body[0];
  assert.equal((await transfer(choice.offer, stranger)).status, 404);
  assert.equal((await transfer('x' + choice.offer)).status, 409);
  advance();
  assert.equal((await transfer(choice.offer)).status, 409);
  assert.equal((await stats()).impact.saved, 0);
});

test('a second breakdown invalidates the target and leaves the original in place', async () => {
  const { owner, call, offers, transfer, api, id } = await incident();
  const next = (await offers()).body.find((x: any) => x.branchId === 2);
  assert.equal((await call('POST', manager, { token: owner, body: { ...report, branchId: 2, serviceIds: [1201] } })).status, 200);
  assert.equal((await transfer(next.offer)).status, 409);
  assert.equal((await api.journal({ id }))[0].rec_status, 1);
  assert.ok((await offers()).body.every((x: any) => x.date > report.dateTo));
});

test('failed cancellation reverses only the replacement, without reporting a saved visit', async () => {
  const { api, id, offers, transfer, stats } = await incident();
  const next = (await offers()).body.find((x: any) => x.branchId === 2);
  const cancel = api.cancelAppointment.bind(api);
  api.cancelAppointment = async (key, q) => {
    if (key === id) throw new Error('original could not be cancelled');
    return cancel(key, q);
  };
  assert.equal((await transfer(next.offer)).body.error.code, 'transfer_reverted');
  assert.equal((await api.journal({ id }))[0].rec_status, 1);
  assert.equal((await api.journal({ patient_id: 124, branch_id: 2, rec_status: 1 })).length, 0);
  assert.equal((await stats()).impact.saved, 0);
});

test('unknown prices are counted explicitly and older announcements have no invented history', async () => {
  const { api, id } = await incident();
  const [j] = await api.journal({ id });
  j.details[0].cost = NaN;
  assert.deepEqual(exposure([visitValue(j), 0, 2500]), { atRisk: 2500, unpriced: 1 });
  assert.equal(outageImpact(1, []), null);
});

test('a slot taken after the preview is rejected and never affects the original', async () => {
  const { api, id, offers, transfer, stats } = await incident();
  const next = (await offers()).body.find((x: any) => x.branchId === 2);
  await api.createAppointment({ branch_id: 2, country_id: 1, cl_id: 123, service_ids: '1201',
    day: next.date, master_id: next.doctorId, time_from: next.time });
  assert.equal((await transfer(next.offer)).body.error.code, 'slot_changed');
  assert.equal((await api.journal({ id }))[0].rec_status, 1);
  assert.equal((await stats()).impact.saved, 0);
});

test('an ambiguous service match or a prepaid visit cannot be moved across branches', async () => {
  const { api, id, offers } = await incident();
  const services = api.services.bind(api);
  api.services = async (q) => {
    const list = await services(q);
    if (q.branch_id === 2) list.push({ ...list.find((s) => s.id === 1201)!, id: 9201 });
    return list;
  };
  assert.ok((await offers()).body.every((x: any) => x.branchId === 1));
  api.services = services;
  const journal = api.journal.bind(api);
  api.journal = async (q, fresh) => (await journal(q, fresh)).map((j) => j.id === id ? { ...j, status: 5 } : j);
  assert.ok((await offers()).body.every((x: any) => x.branchId === 1));
});

test('a lost cancellation reply must not cancel the confirmed replacement', async () => {
  const { api, id, transfer, offers, stats } = await incident();
  const next = (await offers()).body.find((x: any) => x.branchId === 2 && x.doctorId === 10);
  const cancel = api.cancelAppointment.bind(api);
  api.cancelAppointment = async (key, q) => {
    const result = await cancel(key, q);
    if (key === id) throw new Error('reply lost');
    return result;
  };
  const r = await transfer(next.offer);
  assert.equal(r.status, 200);
  assert.equal((await api.journal({ id: r.body.id }))[0].rec_status, 1);
  assert.equal((await stats()).impact.saved, 8500);
});

test('manual moves after a breakdown are credited and old offers expire when a manager reopens', async () => {
  const { id, offers, transfer, owner, patient, stats, call } = await incident();
  const offer = (await offers()).body[0].offer;
  const r = await call('PATCH', path + '/' + id, { token: patient, body: { date: '2026-12-14', time: '14:00' } });
  assert.equal(r.status, 200);
  assert.equal((await stats()).impact.saved, 9000);
  await call('DELETE', manager + '/' + (await stats()).id, { token: owner });
  assert.equal((await transfer(offer)).status, 409);
  assert.equal((await stats()).impact.moved, 1);
});
