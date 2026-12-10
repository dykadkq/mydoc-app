import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RealMyDoc } from '../src/mydoc/real.ts';
import { MyDocError } from '../src/mydoc/api.ts';
import { startTimes, cleanText } from '../src/service.ts';

type Call = { url: string; method: string; headers: Record<string, string>; body?: string };

function fake(responder: (c: Call) => { status?: number; body: unknown } | Error) {
  const calls: Call[] = [];
  let clock = 1_000_000;
  const sleeps: number[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const c: Call = { url, method: init.method ?? 'GET', headers: init.headers as Record<string, string>, body: init.body as string | undefined };
    calls.push(c);
    const r = responder(c);
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as unknown as typeof fetch;
  const api = new RealMyDoc({
    token: 'secret-token',
    fetchImpl,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
  });
  return { api, calls, sleeps, tick: (ms: number) => (clock += ms) };
}

const ok = (Data: unknown, Pagination: unknown = null) => ({ body: { IsSuccess: true, Error: null, Data, Pagination } });

test('sends the raw token (no Bearer) to the documented base URL', async () => {
  const { api, calls } = fake(() => ok([{ id: 1, name: 'Филиал' }]));
  await api.branches();
  assert.equal(calls[0].headers.Authorization, 'secret-token');
  assert.ok(calls[0].url.startsWith('https://api.my-doc.kz/api/branches?'));
});

test('keeps at least 2 seconds between requests', async () => {
  const { api, sleeps } = fake(() => ok([]));
  await api.users({ branch_id: 1 });
  await api.users({ branch_id: 2 });
  await api.users({ branch_id: 3 });
  assert.deepEqual(sleeps, [2100, 2100]);
});

test('caches reference data and invalidates bookings after a write', async () => {
  const { api, calls } = fake((c) => (c.method === 'POST' ? ok({ id: 5, patient_id: 1 }) : ok([])));
  await api.branches();
  await api.branches();
  assert.equal(calls.length, 1, 'second call served from cache');
  await api.journal({ patient_id: 1 });
  await api.createAppointment({ branch_id: 1, master_id: 2, service_ids: '3', day: '2026-12-10', time_from: '10:00', country_id: 1, source: 21, cl_id: 1 });
  await api.journal({ patient_id: 1 });
  assert.equal(calls.filter((c) => c.url.includes('/journal')).length, 2, 'journal re-read after booking');
  await api.branches();
  assert.equal(calls.filter((c) => c.url.includes('/branches')).length, 1, 'branches still cached');
});

test('follows cursor pagination', async () => {
  const { api } = fake((c) =>
    c.url.includes('cursor=abc')
      ? ok([{ id: 2 }], { HasMore: false, NextCursor: null })
      : ok([{ id: 1 }], { HasMore: true, NextCursor: 'abc' }),
  );
  const list = await api.patients({ phone: '77000000001' });
  assert.deepEqual(list.map((p) => p.id), [1, 2]);
});

test('404 on a list means nothing found', async () => {
  const { api } = fake(() => ({ status: 404, body: { IsSuccess: false, Error: 'Данные по фильтру [1] не найдены или у вас нет прав на их просмотр.', Data: null } }));
  assert.deepEqual(await api.patients({ id: 1 }), []);
});

test('business errors become MyDocError with the API message; writes are not retried', async () => {
  const { api, calls } = fake(() => ({ body: { IsSuccess: false, Error: 'Выбранное время уже занято. Выберите другое.', Data: null } }));
  await assert.rejects(
    api.createAppointment({ branch_id: 1, master_id: 2, service_ids: '3', day: '2026-12-10', time_from: '10:00', country_id: 1, source: 21, cl_id: 1 }),
    (e: unknown) => e instanceof MyDocError && e.status === 409 && /занято/.test(e.message),
  );
  const net = fake(() => new Error('socket hang up'));
  await assert.rejects(net.api.cancelAppointment(1, {}), (e: unknown) => e instanceof MyDocError && e.status === 503);
  assert.equal(net.calls.length, 1, 'a write is sent once');
  assert.equal(calls.length, 1);
});

test('GET is retried once on a 5xx', async () => {
  let n = 0;
  const { api, calls } = fake(() => (n++ === 0 ? { status: 500, body: { IsSuccess: false, Error: 'db' } } : ok([{ id: 1, name: 'x' }])));
  assert.equal((await api.branches()).length, 1);
  assert.equal(calls.length, 2);
});

test('a bad token is reported as a gateway configuration problem', async () => {
  const { api } = fake(() => ({ status: 401, body: { IsSuccess: false, Error: 'Отсутствует обязательный заголовок Authorization' } }));
  await assert.rejects(api.branches(), (e: unknown) => e instanceof MyDocError && e.status === 502);
});

test('protocol saving is honestly unsupported on the live API', async () => {
  const { api } = fake(() => ok(null));
  await assert.rejects(api.saveProtocol({ branch_id: 1, patient_id: 1, user_id: 1, journal_id: 1, journal_token: null, template_id: 'x', details: [] }), (e: unknown) => e instanceof MyDocError && e.status === 501);
});

test('start times fit inside windows on a 15-minute grid', () => {
  const slots = [
    { from: 8 * 3600 + 30 * 60, to: 11 * 3600, from_time: '08:30', to_time: '11:00' },
    { from: 13 * 3600 + 55 * 60, to: 14 * 3600 + 30 * 60, from_time: '13:55', to_time: '14:30' },
  ];
  const t = startTimes(slots, 1200, 10 * 3600);
  assert.deepEqual(t, ['10:00', '10:15', '10:30', '13:55', '14:10']);
});

test('protocol text is cleaned from HTML and JSON', () => {
  assert.equal(cleanText('<p>Печень&nbsp;не увеличена</p><br>Контуры ровные'), 'Печень не увеличена\n\nКонтуры ровные');
  assert.equal(cleanText('{"Диагноз":"ОРВИ"}'), 'Диагноз: ОРВИ');
});

test('staff of a branch are asked with branche_id, the name the live API expects', async () => {
  const { api, calls } = fake(() => ok([{ id: 436, fullname: 'Врач', username: 'doc' }]));
  await api.users({ branch_id: 2 });
  const url = new URL(calls[0].url);
  assert.equal(url.searchParams.get('branche_id'), '2');
  assert.equal(url.searchParams.has('branch_id'), false);
});

test('visit times sent as seconds from the start of the day become timestamps', async () => {
  const day = 1796842800; // 2026-12-10 00:00 in Almaty
  const { api } = fake(() => ok([{ id: 1, patient_id: 2, day, timefrom: 32400, timeto: 34200, master_id: 3, status: 1, rec_status: 1, branch_id: 2, details: [] }]));
  const [j] = await api.journal({ patient_id: 2 });
  assert.equal(j.timefrom, day + 32400);
  assert.equal(j.timeto, day + 34200);
  const { api: abs } = fake(() => ok([{ id: 1, patient_id: 2, day, timefrom: day + 600, timeto: day + 1200, master_id: 3, status: 1, rec_status: 1, branch_id: 2, details: [] }]));
  assert.equal((await abs.journal({ patient_id: 2 }))[0].timefrom, day + 600, 'absolute times stay as they are');
});
