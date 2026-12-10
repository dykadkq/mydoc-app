/**
 * MyDoc API works in Asia/Almaty (UTC+5, no DST) and sends local times without an offset.
 * All conversions between unix timestamps and local dates live here.
 */

export const TZ_OFFSET_SEC = 5 * 3600;

const pad = (n: number) => String(n).padStart(2, '0');

export function tsToLocalDate(ts: number): string {
  const d = new Date((ts + TZ_OFFSET_SEC) * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function tsToLocalTime(ts: number): string {
  const d = new Date((ts + TZ_OFFSET_SEC) * 1000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** Unix timestamp of 00:00 local time on `date` (YYYY-MM-DD). */
export function localDayStartTs(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 1000 - TZ_OFFSET_SEC;
}

export function todayLocal(nowMs: number): string {
  return tsToLocalDate(Math.floor(nowMs / 1000));
}

/** Seconds since local midnight. */
export function nowLocalSec(nowMs: number): number {
  const ts = Math.floor(nowMs / 1000);
  return ts - localDayStartTs(tsToLocalDate(ts));
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** 0 = Sunday ... 6 = Saturday. */
export function weekday(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function secToHHMM(sec: number): string {
  return `${pad(Math.floor(sec / 3600))}:${pad(Math.floor((sec % 3600) / 60))}`;
}

export function hhmmToSec(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 3600 + m * 60;
}

/** A real calendar date in YYYY-MM-DD (2027-02-31 is not). */
export const isDate = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const ms = Date.parse(s + 'T00:00:00Z');
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === s;
};
export const isTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

/** YYYY-MM-DD → dd.mm.YYYY (format the API wants for date of birth). */
export function toRuDate(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}.${m}.${y}`;
}

export function ageOn(dob: string | null, today: string): number | null {
  if (!dob || !isDate(dob)) return null;
  const [y, m, d] = dob.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  let age = ty - y;
  if (tm < m || (tm === m && td < d)) age--;
  return age;
}
