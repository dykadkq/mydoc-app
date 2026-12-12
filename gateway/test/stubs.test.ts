/** Stubs for methods MyDoc lacks: marked, stable for one card, closed to guests and other roles. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';
import { labsFor } from '../src/stubs.ts';

test('lab results and documents answer from stubs, marked as such', async () => {
  const { call, login } = setup();
  const aliya = await login('patient', '77000000001');
  const labs = await call('GET', '/patient/labs', { token: aliya });
  assert.equal(labs.status, 200);
  assert.ok(labs.body.length >= 3);
  assert.ok(labs.body.every((o: any) => o.stub === true && o.items.length && o.date <= '2026-12-09'));
  const again = await call('GET', '/patient/labs', { token: aliya });
  assert.deepEqual(again.body, labs.body, 'the same card gets the same results');
  const docs = await call('GET', '/patient/documents', { token: aliya });
  assert.ok(docs.body.some((d: any) => d.kind === 'contract') && docs.body.every((d: any) => d.stub === true));

  const doctor = await login('doctor', '77000000004');
  assert.equal((await call('GET', '/patient/labs', { token: doctor })).status, 403);
  const guest = (await call('POST', '/auth/guest')).body.token;
  assert.deepEqual((await call('GET', '/patient/labs', { token: guest })).body, []);
});

test('flags follow the reference range', () => {
  for (let id = 1; id < 40; id++) {
    for (const o of labsFor('samal', 'Самал', id, '2026-12-12')) {
      for (const it of o.items) {
        const [lo, hi] = it.ref.split('–').map((x) => Number(x.replace(',', '.')));
        const v = Number(it.value.replace(',', '.'));
        assert.equal(it.flag, v < lo ? 'low' : v > hi ? 'high' : null, `${it.name} ${it.value} ${it.ref}`);
      }
    }
  }
});
