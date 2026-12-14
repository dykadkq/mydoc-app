/**
 * Supabase Edge Function entry point (Deno). Deployed as the function `api` with verify_jwt = false:
 * the gateway checks its own session tokens. Public URL: https://<project-ref>.supabase.co/functions/v1/api
 */

import { createGateway } from './src/config.ts';
import { createHandler } from './src/app.ts';
import { json } from './src/http.ts';

type DenoLike = {
  env: { toObject(): Record<string, string> };
  serve(handler: (req: Request) => Response | Promise<Response>): unknown;
};
const deno = (globalThis as unknown as { Deno: DenoLike }).Deno;

let handler: (req: Request) => Promise<Response>;
try {
  // The shared app must never fall back to the local rehearsal, even with a stale DEMO_MODE secret.
  // Warm-up after sign-in keeps reading MyDoc after the answer is sent; EdgeRuntime keeps the worker alive for it.
  const runtime = (globalThis as unknown as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
  const background = (job: Promise<unknown>) => (runtime ? runtime.waitUntil(job) : void job);
  const { gateway, ready } = createGateway(deno.env.toObject(), { liveOnly: true, background });
  handler = createHandler(gateway, ready);
} catch (e) {
  // A broken configuration (for example malformed CLINICS) answers with a clear error instead of crashing every request.
  console.error('Gateway configuration error', e);
  const message = e instanceof Error ? e.message : String(e);
  handler = async () => json({ error: { code: 'misconfigured', message: `Шлюз не настроен: ${message}` } }, 500);
}

deno.serve((req) => handler(req));
