// Public guest smoke check. Only catalogue endpoints, no patient lookup or bookings.
import assert from 'node:assert/strict';

const base = 'https://gxaucmtgdtmsrueyeqyx.supabase.co/functions/v1/api';
async function read(path, token) {
  const response = await fetch(base + path, {
    method: path === '/auth/guest' ? 'POST' : 'GET',
    headers: token ? { Authorization: 'Bearer ' + token } : {},
    signal: AbortSignal.timeout(60_000),
  });
  assert.ok(response.ok, path + ' HTTP ' + response.status);
  return response.json();
}

const meta = await read('/meta');
assert.equal(meta.demo, false, 'The shared gateway is in demo mode');
assert.equal(meta.demoAccounts.length, 0);
assert.ok(meta.clinics.every(c => c.mode === 'live'));
const { token, role } = await read('/auth/guest');
assert.equal(role, 'guest');
assert.ok(token);
const clinics = await read('/patient/clinics', token);
assert.ok(clinics.length && clinics.every(c => c.mode === 'live' && !c.hasCard));
const seen = new Set();
for (const clinic of clinics) {
  const path = '/clinics/' + encodeURIComponent(clinic.id) + '/branches';
  for (const branch of await read(path, token)) {
    assert.ok(!branch.demo && branch.name);
    const prefix = path + '/' + branch.id;
    const doctors = await read(prefix + '/doctors', token);
    const services = await read(prefix + '/services', token);
    const positions = new Set(doctors.map(d => d.position.trim()).filter(Boolean));
    assert.ok(doctors.length && positions.size && doctors.every(d => d.name.trim()), 'Missing staff at ' + branch.name);
    assert.ok(services.length && services.every(s => s.name.trim()), 'Missing services at ' + branch.name);
    console.log(branch.name, { doctors: doctors.length, positions: positions.size, services: services.length });
    seen.add(clinic.id + ':' + branch.id);
  }
}
assert.ok(seen.size >= 2, 'At least two connected branches are required');
console.log('OK · live catalogue · guest');
