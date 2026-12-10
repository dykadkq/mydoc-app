/**
 * Server-side access to the project's own Postgres through the Supabase Data API (PostgREST).
 * Used only for gateway data (logins, one-time codes, demo-clinic state), never for medical records.
 */

export type SupabaseCreds = { url: string; key: string };

/**
 * Edge Functions get SUPABASE_URL plus SUPABASE_SECRET_KEYS (JSON: name → sb_secret_… key).
 * The legacy SUPABASE_SERVICE_ROLE_KEY is used only when no new secret key exists.
 */
export function supabaseCredsFromEnv(env: Record<string, string | undefined>): SupabaseCreds | null {
  const url = env.SUPABASE_URL;
  let key: string | undefined;
  if (env.SUPABASE_SECRET_KEYS) {
    try {
      const keys = JSON.parse(env.SUPABASE_SECRET_KEYS) as Record<string, string>;
      key = keys.default ?? Object.values(keys)[0];
    } catch {
      key = undefined;
    }
  }
  key ??= env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url: url.replace(/\/+$/, ''), key } : null;
}

/** New sb_secret_ keys are not JWTs: they go only in `apikey`. Legacy JWT keys also go in Authorization. */
export function authHeaders(key: string): Record<string, string> {
  return key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
}

export class Postgrest {
  private base: string;
  private key: string;
  private fetchImpl: typeof fetch;

  constructor(creds: SupabaseCreds, fetchImpl?: typeof fetch) {
    this.base = `${creds.url}/rest/v1`;
    this.key = creds.key;
    this.fetchImpl = fetchImpl ?? ((input, init) => fetch(input, init));
  }

  async request(method: string, path: string, body?: unknown, prefer?: string): Promise<{ status: number; data: unknown }> {
    const res = await this.fetchImpl(this.base + path, {
      method,
      headers: { ...authHeaders(this.key), 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    return { status: res.status, data };
  }

  /** Same as request(), but any non-2xx answer throws. The query string stays out of the message: it holds phone numbers. */
  async call(method: string, path: string, body?: unknown, prefer?: string): Promise<unknown> {
    const r = await this.request(method, path, body, prefer);
    if (r.status >= 300) {
      throw new Error(`Supabase ${method} ${path.split('?')[0]}: HTTP ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
    }
    return r.data;
  }
}
