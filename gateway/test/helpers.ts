import { createGateway } from '../src/config.ts';
import { createHandler } from '../src/app.ts';
import { MemoryStore } from '../src/store.ts';
import type { AccountStore } from '../src/store.ts';
import type { DemoStateStore } from '../src/mydoc/persistent.ts';
import type { MessageSender } from '../src/sender.ts';
import type { LimitStore } from '../src/limits.ts';
import type { AuditLog } from '../src/audit.ts';
import type { ReviewStore } from '../src/reviews.ts';
import type { NewsStore } from '../src/news.ts';
import type { GuardianStore } from '../src/guardians.ts';
import type { ChatStore } from '../src/chats.ts';

/** Keeps every WhatsApp message instead of sending it. */
export class CaptureSender implements MessageSender {
  readonly channel = 'whatsapp' as const;
  sent: { phone: string; text: string }[] = [];
  async send(phone: string, text: string) {
    this.sent.push({ phone, text });
    return true;
  }
}

/** Wednesday 2026-12-09, 10:00 in Almaty (UTC+5). */
export const NOW = Date.parse('2026-12-09T05:00:00Z');
export const TODAY = '2026-12-09';

export type Res = { status: number; body: any };

/**
 * One gateway instance. Pass the same `shared` stores to two setups to imitate two Edge Function
 * isolates: separate memory, common database.
 */
export function setup(env: Record<string, string> = {}, now = () => NOW, shared: { store?: AccountStore; demoStore?: DemoStateStore; sender?: MessageSender; limits?: LimitStore; audit?: AuditLog; reviews?: ReviewStore; news?: NewsStore; guardians?: GuardianStore; chats?: ChatStore } = {}) {
  // Tests work on the scripted visits only; DEMO_TRAFFIC: '1' turns the background patients on.
  const { gateway, ready } = createGateway({ DEMO_TRAFFIC: '0', ...env }, {
    now,
    store: shared.store ?? new MemoryStore(),
    demoStore: shared.demoStore,
    sender: shared.sender,
    limits: shared.limits,
    audit: shared.audit,
    reviews: shared.reviews,
    news: shared.news,
    guardians: shared.guardians,
    chats: shared.chats,
  });
  const handle = createHandler(gateway, ready);
  const call = async (method: string, path: string, opts: { body?: unknown; token?: string; headers?: Record<string, string> } = {}): Promise<Res> => {
    const res = await handle(
      new Request(`http://test/api${path}`, {
        method,
        headers: { ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}), ...(opts.headers ?? {}) },
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      }),
    );
    return { status: res.status, body: await res.json() };
  };
  const login = async (role: 'patient' | 'doctor' | 'manager', phone: string, password = { patient: 'demo2026', doctor: 'doctor2026', manager: 'admin2026' }[role]) => {
    const r = await call('POST', `/auth/${role}/login`, { body: { phone, password } });
    if (r.status !== 200) throw new Error(`login failed: ${JSON.stringify(r.body)}`);
    return r.body.token as string;
  };
  return { gateway, call, login };
}
