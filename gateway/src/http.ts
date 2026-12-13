/** HTTP helpers shared by the router and the business logic. */

export class HttpError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, message: string, code = 'error', details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, idempotency-key, x-client-info, apikey',
  'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'access-control-max-age': '86400',
};

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS_HEADERS },
  });
}

export function errorResponse(err: unknown): Response {
  if (err instanceof HttpError) {
    return json({ error: { code: err.code, message: err.message, details: err.details } }, err.status);
  }
  console.error('Unhandled error', err);
  return json({ error: { code: 'internal', message: 'Внутренняя ошибка шлюза. Попробуйте ещё раз.' } }, 500);
}

export type Body = Record<string, unknown>;

/** No request of the app comes near this: a protocol or a chat message is a few kilobytes. */
export const MAX_BODY_BYTES = 128 * 1024;

export async function readJson(req: Request): Promise<Body> {
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) throw new HttpError(413, 'Слишком большой запрос.', 'too_large');
  const text = await req.text();
  // The header may be missing or wrong: the length that counts is the one read.
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) throw new HttpError(413, 'Слишком большой запрос.', 'too_large');
  if (!text) return {};
  try {
    const v = JSON.parse(text);
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Body;
  } catch {
    // fall through
  }
  throw new HttpError(400, 'Тело запроса должно быть JSON-объектом.', 'bad_json');
}

export function str(body: Body, key: string, opts: { required?: boolean; max?: number } = {}): string {
  const v = body[key];
  if (v === undefined || v === null || v === '') {
    if (opts.required) throw new HttpError(400, `Не заполнено поле «${key}».`, 'validation');
    return '';
  }
  if (typeof v !== 'string' && typeof v !== 'number') {
    throw new HttpError(400, `Поле «${key}» должно быть строкой.`, 'validation');
  }
  const s = String(v).trim();
  const max = opts.max ?? 500;
  if (s.length > max) throw new HttpError(400, `Поле «${key}» длиннее ${max} символов.`, 'validation');
  return s;
}

export function int(body: Body | URLSearchParams, key: string, required = true): number | undefined {
  const raw = body instanceof URLSearchParams ? body.get(key) : body[key];
  if (raw === undefined || raw === null || raw === '') {
    if (required) throw new HttpError(400, `Не заполнено поле «${key}».`, 'validation');
    return undefined;
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `Поле «${key}» должно быть целым положительным числом.`, 'validation');
  return n;
}
