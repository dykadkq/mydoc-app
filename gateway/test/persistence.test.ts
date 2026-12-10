import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockMyDoc } from '../src/mydoc/mock.ts';
import type { DemoSnapshot } from '../src/mydoc/mock.ts';
import { MemoryDemoStateStore, PersistentDemoMyDoc } from '../src/mydoc/persistent.ts';
import { MyDocError } from '../src/mydoc/api.ts';
import type { CreateAppointmentBody } from '../src/mydoc/api.ts';
import { DEMO_CLINICS } from '../src/mydoc/fixtures.ts';
import { MemoryStore } from '../src/store.ts';
import { localDayStartTs } from '../src/time.ts';
import { NOW, TODAY, setup } from './helpers.ts';

const SAMAL = DEMO_CLINICS.find((c) => c.id === 'samal')!.seed;
const booking = (time: string): CreateAppointmentBody => ({
  branch_id: 1,
  master_id: 7,
  service_ids: '101',
  day: '2026-12-10',
  time_from: time,
  country_id: 1,
  source: 21,
  cl_id: 123,
});

test('a snapshot restores the demo clinic exactly, and ids keep growing', async () => {
  const a = new MockMyDoc(SAMAL, () => NOW);
  const created = await a.createAppointment(booking('12:00'));
  const b = new MockMyDoc(SAMAL, () => NOW, a.snapshot());
  const [j] = await b.journal({ id: created.id });
  assert.equal(j.token, `demo-${created.id}`, 'deterministic token');
  await assert.rejects(b.createAppointment(booking('12:00')), /занято/);
  const next = await b.createAppointment(booking('13:00'));
  assert.ok(next.id > created.id);
  assert.equal(b.seedDate, TODAY);
});

test('two isolates sharing the database see each other’s bookings and cancellations', async () => {
  const store = new MemoryDemoStateStore();
  let t = NOW;
  const isoA = new PersistentDemoMyDoc('samal', SAMAL, store, () => t);
  const isoB = new PersistentDemoMyDoc('samal', SAMAL, store, () => t);
  const before = await isoB.journal({ patient_id: 123 });
  const created = await isoA.createAppointment(booking('12:00'));
  t += 2500; // B's short cache expires
  const after = await isoB.journal({ patient_id: 123 });
  assert.equal(after.length, before.length + 1);
  await isoB.cancelAppointment(created.id, { comment: 'тест' });
  t += 2500;
  const [cancelled] = await isoA.journal({ id: created.id });
  assert.equal(cancelled.rec_status, 0);
});

test('a write that loses the race is retried on fresh state and applied once', async () => {
  class RacyStore extends MemoryDemoStateStore {
    races = 1;
    override async save(id: string, s: DemoSnapshot, expected: number | null): Promise<boolean> {
      if (expected !== null && this.races > 0) {
        this.races--;
        const other = (await this.load(id))!; // another isolate saves first
        await super.save(id, other.snapshot, other.version);
        return false;
      }
      return super.save(id, s, expected);
    }
  }
  const store = new RacyStore();
  const iso = new PersistentDemoMyDoc('samal', SAMAL, store, () => NOW);
  const created = await iso.createAppointment(booking('12:00'));
  const stored = (await store.load('samal'))!;
  const slot = localDayStartTs('2026-12-10') + 12 * 3600;
  const copies = stored.snapshot.journal.filter((j) => j.master_id === 7 && j.timefrom === slot && j.rec_status === 1);
  assert.equal(copies.length, 1, 'the slot is booked exactly once');
  assert.equal(copies[0].id, created.id);
  assert.equal(stored.version, 3, 'seed → other isolate → our retry');
});

test('when every save conflicts the write gives up with a clear 503', async () => {
  class JammedStore extends MemoryDemoStateStore {
    override async save(id: string, s: DemoSnapshot, expected: number | null): Promise<boolean> {
      return expected === null ? super.save(id, s, expected) : false;
    }
  }
  const iso = new PersistentDemoMyDoc('samal', SAMAL, new JammedStore(), () => NOW);
  await assert.rejects(iso.createAppointment(booking('12:00')), (e: unknown) => e instanceof MyDocError && e.status === 503);
});

test('yesterday’s demo state is replaced by a fresh seed for today', async () => {
  const store = new MemoryDemoStateStore();
  let t = NOW;
  const iso = new PersistentDemoMyDoc('samal', SAMAL, store, () => t);
  const created = await iso.createAppointment(booking('12:00'));
  const v = (await store.load('samal'))!.version;
  t += 24 * 3600 * 1000;
  const nextDay = new PersistentDemoMyDoc('samal', SAMAL, store, () => t);
  const journal = await nextDay.journal({ patient_id: 123 });
  assert.ok(!journal.some((j) => j.id === created.id), 'yesterday’s booking is gone');
  const stored = (await store.load('samal'))!;
  assert.equal(stored.snapshot.seedDate, '2026-12-10');
  assert.equal(stored.version, v + 1);
});

test('end to end: two gateway instances with one database behave as one service', async () => {
  const shared = { store: new MemoryStore(), demoStore: new MemoryDemoStateStore() };
  const env = { SESSION_SECRET: 'shared-test-secret-0123456789' };
  let t = NOW;
  const a = setup(env, () => t, shared);
  const b = setup(env, () => t, shared);

  const patient = await a.login('patient', '77000000001');
  const booked = await a.call('POST', '/patient/clinics/samal/appointments', {
    token: patient,
    body: { branchId: 1, serviceId: 101, doctorId: 7, date: '2026-12-10', time: '12:00' },
  });
  assert.equal(booked.status, 200, JSON.stringify(booked.body));
  t += 2500;
  const seenByB = await b.call('GET', '/patient/appointments?scope=upcoming', { token: patient });
  assert.ok(seenByB.body.some((x: any) => x.id === booked.body.appointment.id), 'instance B sees the booking made through A');

  const doctor = await b.login('doctor', '77000000002');
  const saved = await b.call('POST', '/doctor/clinics/samal/protocols', {
    token: doctor,
    body: {
      appointmentId: booked.body.appointment.id,
      templateId: 'consult_general',
      values: { complaints: 'Кашель', state: 'удовлетворительное', diagnosis: 'ОРВИ', recommendations: 'Питьё' },
    },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  t += 2500;
  const visits = await a.call('GET', '/patient/visits', { token: patient });
  assert.ok(visits.body.some((v: any) => v.appointmentId === booked.body.appointment.id), 'protocol written via B is visible via A');
});
