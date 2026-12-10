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
}
