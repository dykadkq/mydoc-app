/**
 * MyDoc answers shared by every gateway worker. A cloud worker lives for seconds, so its memory cache dies with it and
 * the next screen paid MyDoc's 2-second pace from scratch. This store keeps answers between workers.
 *
 * The answers hold patient data, so the table never sees them in the clear: each value is sealed with AES-GCM under a
 * key derived from the gateway secret, and the request URL (which can carry a phone number) is kept only as a keyed hash.
 */
import { Postgrest, type SupabaseCreds } from '../supabase.ts';

export type SharedEntry = { value: unknown; exp: number; staleUntil: number };

export interface SharedCache {
  get(url: string): Promise<SharedEntry | null>;
  set(url: string, path: string, value: unknown, exp: number, staleUntil: number): Promise<void>;
  /** Forget every answer of these API paths, e.g. the journal after a booking. */
  drop(paths: string[]): Promise<void>;
}

const enc = new TextEncoder();

function b64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function unb64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Seals values and names keys; shared by the Supabase store and the tests. */
export class Sealer {
  private aes: Promise<CryptoKey>;
  private mac: Promise<CryptoKey>;

  constructor(secret: string) {
    const raw = (label: string) => crypto.subtle.digest('SHA-256', enc.encode(`${secret}:mydoc-cache:${label}:v1`));
    this.aes = raw('aes').then((k) => crypto.subtle.importKey('raw', k, 'AES-GCM', false, ['encrypt', 'decrypt']));
    this.mac = raw('mac').then((k) => crypto.subtle.importKey('raw', k, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']));
  }

  async name(scope: string, url: string): Promise<string> {
    return hex(await crypto.subtle.sign('HMAC', await this.mac, enc.encode(`${scope}\n${url}`)));
  }

  async seal(value: unknown): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await this.aes, enc.encode(JSON.stringify(value)));
    const out = new Uint8Array(12 + data.byteLength);
    out.set(iv);
    out.set(new Uint8Array(data), 12);
    return b64(out);
  }

  async open(sealed: string): Promise<unknown> {
    const bytes = unb64(sealed);
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await this.aes, bytes.slice(12));
    return JSON.parse(new TextDecoder().decode(data));
  }
}

type Row = { value: string; fresh_until: number; stale_until: number };

export class SupabaseMyDocCache implements SharedCache {
  private db: Postgrest;
  private sealer: Sealer;
  private scope: string;

  constructor(creds: SupabaseCreds, scope: string, secret: string, fetchImpl?: typeof fetch) {
    this.scope = scope;
    this.db = new Postgrest(creds, fetchImpl);
    this.sealer = new Sealer(secret);
  }

  async get(url: string): Promise<SharedEntry | null> {
    const key = await this.sealer.name(this.scope, url);
    const rows = (await this.db.call('GET', `/mydoc_cache?scope=eq.${encodeURIComponent(this.scope)}&url_hash=eq.${key}&select=value,fresh_until,stale_until`)) as Row[];
    if (!rows.length) return null;
    // A value sealed under another secret does not open: treat it as missing.
    const value = await this.sealer.open(rows[0].value).catch(() => undefined);
    if (value === undefined) return null;
    return { value, exp: Number(rows[0].fresh_until), staleUntil: Number(rows[0].stale_until) };
  }

  async set(url: string, path: string, value: unknown, exp: number, staleUntil: number): Promise<void> {
    const row = {
      scope: this.scope,
      url_hash: await this.sealer.name(this.scope, url),
      path,
      value: await this.sealer.seal(value),
      fresh_until: exp,
      stale_until: staleUntil,
      updated_at: new Date().toISOString(),
    };
    await this.db.call('POST', '/mydoc_cache?on_conflict=scope,url_hash', row, 'resolution=merge-duplicates,return=minimal');
  }

  async drop(paths: string[]): Promise<void> {
    const list = paths.map((p) => `"${p}"`).join(',');
    await this.db.call('DELETE', `/mydoc_cache?scope=eq.${encodeURIComponent(this.scope)}&path=in.(${encodeURIComponent(list)})`);
  }
}

/** For tests: the same contract, values sealed the same way. */
export class MemoryMyDocCache implements SharedCache {
  rows = new Map<string, { path: string; value: string; exp: number; staleUntil: number }>();
  private sealer = new Sealer('unit-test');

  async get(url: string): Promise<SharedEntry | null> {
    const r = this.rows.get(url);
    return r ? { value: await this.sealer.open(r.value), exp: r.exp, staleUntil: r.staleUntil } : null;
  }

  async set(url: string, path: string, value: unknown, exp: number, staleUntil: number): Promise<void> {
    this.rows.set(url, { path, value: await this.sealer.seal(value), exp, staleUntil });
  }

  async drop(paths: string[]): Promise<void> {
    for (const [k, r] of this.rows) if (paths.includes(r.path)) this.rows.delete(k);
  }
}
