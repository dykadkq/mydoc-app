/** Branch contacts: MyDoc keeps none, so they come from the demo fixtures or from the CLINICS settings. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';

test('demo branches come with an address, hours, a phone and a map point', async () => {
  const { call, login } = setup();
  const t = await login('patient', '77000000001');
  const branches = (await call('GET', '/clinics/samal/branches', { token: t })).body;
  assert.equal(branches.length, 2);
  for (const b of branches) {
    assert.match(b.address, /^Алматы, /);
    assert.ok(b.hours && b.phone);
    assert.ok(Math.abs(b.lat - 43.25) < 0.1 && Math.abs(b.lon - 76.93) < 0.1, 'a point in Almaty');
  }
});

test('contacts from CLINICS are checked: no address, no contact; a broken point is dropped', async () => {
  const clinics = [
    {
      id: 'samal',
      name: 'Клиника',
      demo: true,
      branches: [
        { id: 1, address: '  Астана, пр. Мангилик Ел, 1 ', phone: '+77170000000', lat: 51.09, lon: 71.42 },
        { id: 2, address: 'Астана, ул. Сыганак, 2', lat: 951, lon: 71.4 },
        { id: 3, phone: '+77170000001' },
      ],
    },
  ];
  const { call, login } = setup({ CLINICS: JSON.stringify(clinics), DEMO_MODE: '1' });
  const t = await login('patient', '77000000001');
  const [b1, b2] = (await call('GET', '/clinics/samal/branches', { token: t })).body;
  assert.deepEqual(
    { address: b1.address, phone: b1.phone, lat: b1.lat, lon: b1.lon, hours: b1.hours },
    { address: 'Астана, пр. Мангилик Ел, 1', phone: '+77170000000', lat: 51.09, lon: 71.42, hours: null },
  );
  assert.equal(b2.address, 'Астана, ул. Сыганак, 2');
  assert.equal(b2.lat, null, 'latitude 951 is not a place');
  assert.equal(b2.lon, null);
});
