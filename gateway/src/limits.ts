/**
 * Counters that slow down password guessing and code spamming. In the cloud they live in Postgres,
 * so every Edge Function isolate sees the same count. Keys arrive hashed: no phone numbers in this table.
 * Table: gateway/sql/schema.sql → public.rate_limits.
 */

import { Postgrest } from './supabase.ts';
import type { SupabaseCreds } from './supabase.ts';

/** `count` failed tries so far; `until` (ms) — locked or throttled until this moment, 0 when not. */
export type Limit = { count: number; until: number };

export interface LimitStore {
  get(key: string): Promise<Limit | null>;
  put(key: string, v: Limit): Promise<void>;
  delete(key: string): Promise<void>;
  /** Atomically claim a time-window lock when absent or expired. */
  claim(key: string, untilMs: number, nowMs: number): Promise<boolean>;
  /** Atomically insert (when expected is null) or replace a counter row if count and deadline still match. */
  compareAndSwap(key: string, expected: Limit | null, next: Limit): Promise<boolean>;
}

export class MemoryLimits implements LimitStore {
  private rows = new Map<string, Limit>();

  async get(key: string) {
    const r = this.rows.get(key);
    return r ? { ...r } : null;
  }
  async put(key: string, v: Limit) {
    this.rows.set(key, { ...v });
  }
  async delete(key: string) {
    this.rows.delete(key);
  }
  async claim(key: string, untilMs: number, nowMs: number) {
    const cur = this.rows.get(key);
    if (cur && cur.until > nowMs) return false;
    await this.put(key, { count: 0, until: untilMs });
    return true;
  }
  async compareAndSwap(key: string, expected: Limit | null, next: Limit) {
    const cur = this.rows.get(key) ?? null;
    if (expected === null) {
      if (cur !== null) return false;
    } else if (!cur || cur.count !== expected.count || cur.until !== expected.until) {
      return false;
    }
    await this.put(key, next);
    return true;
  }
}

export class SupabaseLimits implements LimitStore {
  private db: Postgrest;

  constructor(creds: SupabaseCreds, fetchImpl?: typeof fetch) {
    this.db = new Postgrest(creds, fetchImpl);
  }

  async get(key: string) {
    const rows = (await this.db.call('GET', `/rate_limits?key=eq.${encodeURIComponent(key)}&select=count,until`)) as { count: number; until: string | null }[];
    const r = rows[0];
    return r ? { count: r.count, until: r.until ? Date.parse(r.until) : 0 } : null;
  }
  async put(key: string, v: Limit) {
    await this.db.call(
      'POST',
      '/rate_limits?on_conflict=key',
      { key, count: v.count, until: v.until ? new Date(v.until).toISOString() : null, updated_at: new Date().toISOString() },
      'resolution=merge-duplicates,return=minimal',
    );
  }
  async delete(key: string) {
    await this.db.call('DELETE', `/rate_limits?key=eq.${encodeURIComponent(key)}`, undefined, 'return=minimal');
  }
  async claim(key: string, untilMs: number, nowMs: number) {
    const k = encodeURIComponent(key);
    const body = { count: 0, until: new Date(untilMs).toISOString(), updated_at: new Date(nowMs).toISOString() };
    const updated = (await this.db.call(
      'PATCH',
      `/rate_limits?key=eq.${k}&or=(until.is.null,until.lte.${encodeURIComponent(new Date(nowMs).toISOString())})`,
      body,
      'return=representation',
    )) as unknown[];
    if (updated.length > 0) return true;
    const inserted = (await this.db.call(
      'POST',
      '/rate_limits?on_conflict=key',
      { key, ...body },
      'resolution=ignore-duplicates,return=representation',
    )) as unknown[];
    return inserted.length > 0;
  }
  async compareAndSwap(key: string, expected: Limit | null, next: Limit) {
    const row = { count: next.count, until: next.until ? new Date(next.until).toISOString() : null, updated_at: new Date().toISOString() };
    if (expected === null) {
      const inserted = (await this.db.call(
        'POST',
        '/rate_limits?on_conflict=key',
        { key, ...row },
        'resolution=ignore-duplicates,return=representation',
      )) as unknown[];
      return inserted.length > 0;
    }
    const updated = (await this.db.call(
      'PATCH',
      `/rate_limits?key=eq.${encodeURIComponent(key)}&count=eq.${expected.count}&until=${expected.until ? `eq.${encodeURIComponent(new Date(expected.until).toISOString())}` : 'is.null'}`,
      row,
      'return=representation',
    )) as unknown[];
    return updated.length > 0;
  }
}
