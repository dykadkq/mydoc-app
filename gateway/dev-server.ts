/**
 * Local gateway for development: node --env-file-if-exists=.env dev-server.ts
 * Listens on 0.0.0.0 so a phone or emulator on the same Wi-Fi can reach it.
 */

import { createServer } from 'node:http';
import { createGateway } from './src/config.ts';
import { createHandler } from './src/app.ts';
import { createRehearsal } from './src/rehearsal.ts';
import { toRuDate } from './src/time.ts';

const rehearsal = process.argv.includes('--rehearsal') ? await createRehearsal() : null;
const { gateway, ready } = rehearsal ?? createGateway(process.env);
const handle = createHandler(gateway, ready);
const port = Number(process.env.PORT ?? 8787);

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  const request = new Request(`http://localhost:${port}${req.url}`, {
    method: req.method,
    headers,
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
  });
  const started = Date.now();
  const response = await handle(request);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
  console.log(`${req.method} ${req.url} → ${response.status} (${Date.now() - started} ms)`);
}).listen(port, '0.0.0.0', async () => {
  await ready();
  const meta = gateway.meta();
  console.log(`MyDoc gateway on http://localhost:${port}  demo=${meta.demo}  clinics=${meta.clinics.map((c) => `${c.id}:${c.mode}`).join(', ')}`);
  if (rehearsal) {
    console.log(`Алия уже записана в «Самал» на ${toRuDate(rehearsal.date)} в ${rehearsal.time}.`);
    console.log(`В «Береке» у Ахметовой выберите справку 075/у на то же время. Свободно в этот день — ${rehearsal.alternatives.map((s) => s.time).join(', ')}.`);
    console.log('Данные вымышленные. Перезапуск команды сбросит только локальную репетицию.');
  }
});
