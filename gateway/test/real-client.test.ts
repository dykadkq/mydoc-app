import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RealMyDoc } from '../src/mydoc/real.ts';
import { MyDocError } from '../src/mydoc/api.ts';
import { startTimes, cleanText, pickSource, protocolHeading } from '../src/service.ts';
import { phpUnserialize } from '../src/mydoc/php.ts';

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

test('booking validation can bypass the journal cache without adding a parameter to MyDoc', async () => {
  let rows: { id: number }[] = [];
  const { api, calls } = fake(() => ok(rows));
  const filter = { master_id: 7, day: '2026-12-14' };
  assert.deepEqual(await api.journal(filter), []);
  rows = [{ id: 12 }];
  assert.deepEqual(await api.journal(filter), []);
  assert.equal((await api.journal(filter, true))[0].id, 12);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, calls[1].url);
});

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

test('the same read asked twice at once costs one request', async () => {
  const { api, calls } = fake(() => ok([{ id: 3, fullname: 'Врач' }]));
  const [a, b, other] = await Promise.all([api.users({ branch_id: 1 }), api.users({ branch_id: 1 }), api.users({ branch_id: 2 })]);
  assert.equal(calls.length, 2, 'one request per distinct URL');
  assert.deepEqual(a, b);
  assert.equal(other.length, 1);
});

test('a read that started before a booking neither hides it nor stays in the cache', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const booked = { id: 9, patient_id: 1, day: 1796929200, timefrom: 36000, timeto: 37800, master_id: 2, status: 1, rec_status: 1, branch_id: 1, details: [] };
  let rows: unknown[] = [];
  let reads = 0;
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    if ((init.method ?? 'GET') !== 'GET') return new Response(JSON.stringify({ IsSuccess: true, Data: { id: 9, patient_id: 1 } }));
    reads++;
    const snapshot = rows; // what MyDoc held when this read reached it
    if (reads === 1) await gate;
    return new Response(JSON.stringify({ IsSuccess: true, Data: snapshot }));
  }) as unknown as typeof fetch;
  const api = new RealMyDoc({ token: 't', fetchImpl, sleep: async () => {} });

  const slow = api.journal({ patient_id: 1 });
  await new Promise((r) => setTimeout(r, 0));
  await api.createAppointment({ branch_id: 1, master_id: 2, service_ids: '3', day: '2026-12-12', time_from: '10:00', country_id: 1, source: 54, cl_id: 1 });
  rows = [booked];
  const after = api.journal({ patient_id: 1 });
  release();
  assert.deepEqual(await slow, [], 'the old read still answers its own caller');
  assert.equal((await after).length, 1, 'a caller after the booking does not join the old read');
  assert.equal((await api.journal({ patient_id: 1 })).length, 1, 'the old answer was not cached');
  assert.equal(reads, 2);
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
  assert.equal(cleanText('<p>Печень&nbsp;не увеличена</p><br>Контуры ровные'), 'Печень не увеличена\nКонтуры ровные');
  assert.equal(cleanText('{"Диагноз":"ОРВИ"}'), 'Диагноз: ОРВИ');
  // Source line breaks inside HTML are spaces: a table row stays on one line, paragraphs get no blank lines between.
  assert.equal(
    cleanText('<ul>\r\n<li>Ветряная оспа</li>\r\n</ul>\r\n<table>\r\n<tr>\r\n<td>КТР</td>\r\n<td>&nbsp;56,0 мм</td>\r\n</tr>\r\n</table>\r\n<p>Жалобы на боль,<br />\r\nтошноту</p>\r\n<p>&nbsp;</p>'),
    '• Ветряная оспа\nКТР 56,0 мм\nЖалобы на боль,\nтошноту',
  );
  assert.equal(cleanText('Плановый осмотр.\n\nПовторный приём: 16.12.2026'), 'Плановый осмотр.\n\nПовторный приём: 16.12.2026', 'plain text keeps its lines');
});

/** PHP serialize(), the format the live /patientseeing keeps protocol groups in. Lengths are UTF-8 bytes. */
const php = (v: unknown): string => {
  if (v === null) return 'N;';
  if (typeof v === 'number') return `i:${v};`;
  if (typeof v === 'string') return `s:${Buffer.byteLength(v)}:"${v}";`;
  if (Array.isArray(v)) return `a:${v.length}:{${v.map((x, i) => `i:${i};${php(x)}`).join('')}}`;
  throw new Error('unsupported');
};
/** A protocol field as MyDoc's constructor saves it: [label, kind, template, id, flags, value]. */
const field = (label: string, kind: string, template: string, value: string) => [label, kind, template, '1778669235', '1,1,1', value];

test('PHP-serialized values are read by bytes, so Cyrillic lengths work', () => {
  assert.deepEqual(phpUnserialize('a:3:{i:0;s:10:"Форма";i:1;i:-4;i:2;a:1:{s:1:"k";N;}}'), ['Форма', -4, { k: null }]);
  assert.throws(() => phpUnserialize('a:1:{i:0;s:3:"Форма";}'), 'a length in characters is not PHP');
  assert.throws(() => phpUnserialize('a:1:{i:0;s:2:"ok";}tail'));
});

test('protocol fields saved by MyDoc become readable lines', () => {
  const data = php([
    field('Расположена', 'select2', 'в типичном месте. |в нетипичном месте.', 'в типичном месте.'),
    field('Толщина паренхимы', 'numbers', 'мм', '14'),
    field('Размеры', 'calc', '17', '34:15:45:120.0 см3'),
    field('Первый день последних месячных', 'calc', '13', '11.06.2026:ПДР- 18.03.2027г.'),
    field('Диагноз', 'mkb', '0', 'Z75.2 - Другой период ожидания|1|Z75.2 - Другой период ожидания'),
    field('&nbsp;', 'textarea', '<p>шаблон</p>', '<p>Беременность 26&nbsp;недель.</p> <p>Без особенностей.</p>'),
    field('Жалобы', 'textarea', '<p>шаблон</p>', '<p>нет</p>'),
    field('Локализация хориона', 'input', '0', ''),
    field('Желточный мешок д. =', 'numbers', 'мм', '4'),
  ]);
  assert.equal(
    cleanText(data),
    [
      'Расположена: в типичном месте.',
      'Толщина паренхимы: 14 мм',
      'Размеры: 34 × 15 × 45, объём 120.0 см3',
      'Первый день последних месячных: 11.06.2026, ПДР- 18.03.2027г.',
      'Диагноз: Z75.2 - Другой период ожидания',
      'Беременность 26 недель.\nБез особенностей.',
      'Жалобы: нет',
      'Желточный мешок д. = 4 мм',
    ].join('\n'),
  );
  assert.equal(cleanText(php([])), '', 'a heading group has no fields');
  assert.equal(cleanText('a:1:{i:0;s:3:"Форма";}'), 'a:1:{i:0;s:3:"Форма";}', 'broken data is shown as it is');
});

test('a protocol without a booking is named by its heading group', () => {
  const g = (group_num: number, group_name: string, data: string) => ({ detail_id: group_num, group_num, group_name, data });
  assert.equal(protocolHeading([g(2, 'Правая почка', php([field('Форма', 'select2', '', 'правильная.')])), g(1, 'Ультразвуковое исследование почек', php([]))]), 'Ультразвуковое исследование почек');
  assert.equal(protocolHeading([g(1, 'Прием врача акушера гинеколога', php([field('Жалобы', 'textarea', '', 'нет')]))]), 'Прием врача акушера гинеколога');
  assert.equal(protocolHeading([g(1, 'Жалобы', php([field('&nbsp;', 'textarea', '', 'нет')]))]), '', 'an ordinary section is not a title');
});

test('visit records are read from /patientseeing, status 1 only', async () => {
  const { api, calls } = fake(() => ok([{ id: 1, patient_id: 7, status: 1, details: [] }, { id: 2, patient_id: 7, status: 0, details: [] }]));
  const rows = await api.patientSeeing({ patient_id: 7 });
  const url = new URL(calls[0].url);
  assert.equal(url.pathname, '/api/patientseeing');
  assert.equal(url.searchParams.get('status'), '1');
  assert.deepEqual(rows.map((r) => r.id), [1]);
});

test('a path MyDoc does not have is an error, not an empty list', async () => {
  const { api } = fake(() => ({ body: { IsSuccess: false, Error: 'Ресурс [/api/patient-seeing] не найден.', Data: null } }));
  await assert.rejects(api.journal({ patient_id: 1 }), (e: unknown) => e instanceof MyDocError && e.status === 502 && /неверному адресу/.test(e.message));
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

test('protocols: only records with status = 1 reach the app', async () => {
  const row = (id: number, status: number) => ({ id, patient_id: 7, user_id: 3, create_date: 1, status, branch_id: 2, details: [] });
  const { api } = fake(() => ok([row(1, 1), row(2, 0), row(3, 2), row(4, 1)]));
  const rows = await api.patientSeeing({ patient_id: 7 });
  assert.deepEqual(rows.map((r) => r.id), [1, 4]);
});

test('booking source: app or online first, then «Интернет», then the first one', () => {
  const testClinic = [
    { id: 53, name: 'Instagramm' },
    { id: 54, name: 'Интернет' },
    { id: 55, name: '2gis' },
    { id: 56, name: 'Пешеход' },
    { id: 57, name: 'Повторные' },
  ];
  assert.equal(pickSource(testClinic), 54);
  assert.equal(pickSource([...testClinic, { id: 60, name: 'Мобильное приложение' }]), 60);
  assert.equal(pickSource([{ id: 9, name: 'Пешеход' }]), 9);
  assert.equal(pickSource([]), undefined);
});

test('an expired answer comes back at once and a fresh read starts behind it', async () => {
  let name = 'Старое имя';
  const { api, calls, tick } = fake(() => ok([{ id: 3, fullname: name }]));
  assert.equal((await api.users({ branch_id: 1 }))[0].fullname, 'Старое имя');
  name = 'Новое имя';
  tick(1801 * 1000); // past the 30-minute TTL of /users
  assert.equal((await api.users({ branch_id: 1 }))[0].fullname, 'Старое имя', 'no wait for MyDoc');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.length, 2, 'the refresh went out in the background');
  assert.equal((await api.users({ branch_id: 1 }))[0].fullname, 'Новое имя');
});

test('free slots and patient lookups by phone always wait for MyDoc', async () => {
  const { api, calls, tick } = fake(() => ok([]));
  await api.availability({ branch_id: 1, service_ids: '2', staff_id: 3 });
  await api.patients({ phone: '77000000001' });
  tick(3600 * 1000);
  await api.availability({ branch_id: 1, service_ids: '2', staff_id: 3 });
  await api.patients({ phone: '77000000001' });
  assert.equal(calls.length, 4);
});

test('after a booking the old journal is not shown, even though it is within its stale window', async () => {
  let rows: unknown[] = [];
  const { api, calls, tick } = fake((c) => (c.method === 'POST' ? ok({ id: 5, patient_id: 1 }) : ok(rows)));
  assert.deepEqual(await api.journal({ patient_id: 1 }), []);
  tick(60 * 1000);
  await api.createAppointment({ branch_id: 1, master_id: 2, service_ids: '3', day: '2026-12-10', time_from: '10:00', country_id: 1, source: 21, cl_id: 1 });
  rows = [{ id: 5, patient_id: 1, day: 0, timefrom: 0, timeto: 0, master_id: 2, status: 1, rec_status: 1, branch_id: 1, details: [] }];
  assert.equal((await api.journal({ patient_id: 1 })).length, 1);
  assert.equal(calls.filter((c) => c.url.includes('/journal')).length, 2);
});

test('a second worker reads the answer of the first from the shared store, sealed', async () => {
  const { MemoryMyDocCache } = await import('../src/mydoc/sharedcache.ts');
  const shared = new MemoryMyDocCache();
  let reads = 0;
  const fetchImpl = (async () => {
    reads++;
    return new Response(JSON.stringify({ IsSuccess: true, Data: [{ id: 3, fullname: 'Аладинский Вячеслав' }] }));
  }) as unknown as typeof fetch;
  const one = new RealMyDoc({ token: 't', fetchImpl, sleep: async () => {}, shared });
  const two = new RealMyDoc({ token: 't', fetchImpl, sleep: async () => {}, shared });
  await one.users({ branch_id: 2 });
  assert.equal((await two.users({ branch_id: 2 }))[0].fullname, 'Аладинский Вячеслав');
  assert.equal(reads, 1, 'the second worker did not ask MyDoc');
  const stored = [...shared.rows.values()].map((r) => r.value).join();
  assert.ok(!stored.includes('Аладинский') && !stored.includes('fullname'), 'nothing readable in the store');
});

test('a booking in one worker clears the shared journal, so another worker reads MyDoc again', async () => {
  const { MemoryMyDocCache } = await import('../src/mydoc/sharedcache.ts');
  const shared = new MemoryMyDocCache();
  let rows: unknown[] = [];
  let reads = 0;
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    if ((init.method ?? 'GET') !== 'GET') return new Response(JSON.stringify({ IsSuccess: true, Data: { id: 9, patient_id: 1 } }));
    reads++;
    return new Response(JSON.stringify({ IsSuccess: true, Data: rows }));
  }) as unknown as typeof fetch;
  const one = new RealMyDoc({ token: 't', fetchImpl, sleep: async () => {}, shared });
  const two = new RealMyDoc({ token: 't', fetchImpl, sleep: async () => {}, shared });
  assert.deepEqual(await one.journal({ patient_id: 1 }), []);
  await one.createAppointment({ branch_id: 1, master_id: 2, service_ids: '3', day: '2026-12-12', time_from: '10:00', country_id: 1, source: 54, cl_id: 1 });
  rows = [{ id: 9, patient_id: 1, day: 0, timefrom: 0, timeto: 0, master_id: 2, status: 1, rec_status: 1, branch_id: 1, details: [] }];
  assert.equal((await two.journal({ patient_id: 1 })).length, 1);
  assert.equal(reads, 2);
});

test('free slots are never shared between workers', async () => {
  const { MemoryMyDocCache } = await import('../src/mydoc/sharedcache.ts');
  const shared = new MemoryMyDocCache();
  const { api } = fake(() => ok([]));
  const withStore = new RealMyDoc({ token: 't', fetchImpl: (async () => new Response(JSON.stringify({ IsSuccess: true, Data: [] }))) as unknown as typeof fetch, sleep: async () => {}, shared });
  await withStore.availability({ branch_id: 1, service_ids: '2', staff_id: 3 });
  await withStore.patients({ phone: '77000000001' });
  assert.equal(shared.rows.size, 0);
  void api;
});

test('a card read by its number is shared, a lookup by phone is not', async () => {
  const { MemoryMyDocCache } = await import('../src/mydoc/sharedcache.ts');
  const shared = new MemoryMyDocCache();
  const fetchImpl = (async () => new Response(JSON.stringify({ IsSuccess: true, Data: [{ id: 5, fio: 'Пациент' }] }))) as unknown as typeof fetch;
  const api = new RealMyDoc({ token: 't', fetchImpl, sleep: async () => {}, shared });
  await api.patients({ id: 5 });
  await api.patients({ phone: '77000000001' });
  assert.deepEqual([...shared.rows.values()].map((r) => r.path), ['/patients']);
});
