/** Thin JSON client for the MyDoc gateway. The gateway already sends error messages in Russian. */
import { tr } from '@/i18n';
import type { BookingOverlap } from './types';

/** The deployed gateway (Supabase Edge Function `api`). `EXPO_PUBLIC_GATEWAY_URL` overrides it, e.g. for a local gateway. */
export const CLOUD_GATEWAY = 'https://gxaucmtgdtmsrueyeqyx.supabase.co/functions/v1/api';
export const GATEWAY_URL = (process.env.EXPO_PUBLIC_GATEWAY_URL || CLOUD_GATEWAY).replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly overlap?: BookingOverlap,
  ) {
    super(message);
  }

  get isNetwork() {
    return this.status === 0;
  }
}

export function errorText(e: unknown): string {
  return e instanceof ApiError ? tr(e.message) : tr('Что-то пошло не так. Попробуйте ещё раз.');
}

type Query = Record<string, string | number | null | undefined>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Timeout extends Error {}

async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (e) {
    if (ctrl.signal.aborted) throw new Timeout();
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export class Api {
  token: string | null = null;
  /** Called when the gateway says the session is no longer valid. */
  onExpired?: () => void;

  constructor(readonly base = GATEWAY_URL) {}

  get<T>(path: string, query?: Query) {
    return this.send<T>('GET', path, undefined, query);
  }
  post<T>(path: string, body: unknown = {}, headers?: Record<string, string>) {
    return this.send<T>('POST', path, body, undefined, headers);
  }
  patch<T>(path: string, body: unknown) {
    return this.send<T>('PATCH', path, body);
  }
  delete<T>(path: string) {
    return this.send<T>('DELETE', path);
  }

  private async send<T>(method: string, path: string, body?: unknown, query?: Query, headers?: Record<string, string>): Promise<T> {
    const qs = Object.entries(query ?? {})
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join('&');
    const url = `${this.base}${path}${qs ? `?${qs}` : ''}`;
    const init: RequestInit = {
      method,
      headers: {
        Accept: 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    };
    // MyDoc allows one request per 2 seconds per clinic, so a cold screen may take a while.
    const attempt = () => fetchWithTimeout(url, init, 60_000);
    let res: Response;
    try {
      try {
        res = await attempt();
      } catch (e) {
        // A kept-alive connection the server closed a moment ago fails before the request leaves the phone.
        // Reads are safe to send once more; writes are never repeated automatically.
        if (method !== 'GET' || e instanceof Timeout) throw e;
        await sleep(300);
        res = await attempt();
      }
    } catch (e) {
      throw e instanceof Timeout
        ? new ApiError(0, 'timeout', tr('Сервер долго не отвечает. Проверьте интернет и попробуйте ещё раз.'))
        : new ApiError(0, 'network', tr('Нет связи с сервером. Проверьте интернет.'));
    }
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const err = data?.error;
      const e = new ApiError(res.status, err?.code ?? `http_${res.status}`, err?.message ?? tr('Ошибка сервера ({0}).', res.status),
        err?.code === 'booking_overlap' ? err.details : undefined);
      if (res.status === 401 && this.token && (e.code === 'session_expired' || e.code === 'unauthorized')) this.onExpired?.();
      throw e;
    }
    return data as T;
  }
}

/** One key per booking attempt: a retried request does not create a second visit. */
export function idempotencyKey(): string {
  let s = '';
  for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}
