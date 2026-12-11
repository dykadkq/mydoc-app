/** Dates, money and names. Month and weekday names are spelled out here so Russian and Kazakh look the same on every phone. */
import { getLang, tr } from '@/i18n';

const MONTHS_RU_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_RU = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const MONTHS_KK = ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан'];
const WD_RU = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const WD_RU_FULL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const WD_KK = ['жс', 'дс', 'сс', 'ср', 'бс', 'жм', 'сб'];
const WD_KK_FULL = ['жексенбі', 'дүйсенбі', 'сейсенбі', 'сәрсенбі', 'бейсенбі', 'жұма', 'сенбі'];

const kk = () => getLang() === 'kk';

/** "2026-12-12" → local Date at noon (no time-zone surprises around midnight). */
export function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12);
}

export function ymd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const todayYmd = () => ymd(new Date());

export function addDays(date: string, n: number): string {
  const d = parseYmd(date);
  d.setDate(d.getDate() + n);
  return ymd(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseYmd(to).getTime() - parseYmd(from).getTime()) / 86400000);
}

/** "12 декабря" / "12 желтоқсан" */
export function dayMonth(date: string): string {
  const d = parseYmd(date);
  return `${d.getDate()} ${(kk() ? MONTHS_KK : MONTHS_RU_GEN)[d.getMonth()]}`;
}

/** "пт" */
export function weekdayShort(date: string): string {
  return (kk() ? WD_KK : WD_RU)[parseYmd(date).getDay()];
}

/** "пятница, 12 декабря" */
export function longDate(date: string): string {
  return `${(kk() ? WD_KK_FULL : WD_RU_FULL)[parseYmd(date).getDay()]}, ${dayMonth(date)}`;
}

/** "12 декабря 2026": dates in documents carry the year. */
export function fullDate(date: string): string {
  return `${dayMonth(date)} ${parseYmd(date).getFullYear()}`;
}

/** "декабрь 2026" */
export function monthYear(date: string): string {
  const d = parseYmd(date);
  return `${(kk() ? MONTHS_KK : MONTHS_RU)[d.getMonth()]} ${d.getFullYear()}`;
}

/** "Сегодня", "Завтра", "Вчера" or "12 декабря". */
export function relativeDay(date: string): string {
  const diff = daysBetween(todayYmd(), date);
  if (diff === 0) return tr('Сегодня');
  if (diff === 1) return tr('Завтра');
  if (diff === -1) return tr('Вчера');
  return dayMonth(date);
}

/** "Чт, 12 дек." style chip label: weekday and day of month. */
export function chipDay(date: string): { top: string; bottom: string } {
  const diff = daysBetween(todayYmd(), date);
  const top = diff === 0 ? tr('Сегодня') : diff === 1 ? tr('Завтра') : weekdayShort(date);
  return { top, bottom: String(parseYmd(date).getDate()) };
}

/** 8 000 ₸ */
export function money(v: number | null | undefined): string {
  const n = Math.round(Number(v) || 0);
  return `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₸`;
}

/** 1 пациент, 2 пациента, 5 пациентов */
export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} ${one}`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} ${few}`;
  return `${n} ${many}`;
}

export function years(n: number): string {
  return plural(n, tr('год'), tr('года'), tr('лет'));
}

/** "77011234567" → "+7 701 123 45 67" */
export function prettyPhone(digits: string): string {
  const d = digits.replace(/\D/g, '');
  if (d.length !== 11) return digits;
  return `+${d[0]} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}`;
}

export function initials(fio: string): string {
  const parts = fio.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

/** "Серикова Алия Каиратовна" → "Серикова А. К." */
export function shortFio(fio: string): string {
  const p = fio.trim().split(/\s+/);
  if (p.length < 2) return fio;
  return `${p[0]} ${p
    .slice(1)
    .map((x) => `${x[0]}.`)
    .join(' ')}`;
}

/** "Серикова Айсулу Ерлановна" → "Айсулу" */
export function firstName(fio: string): string {
  const p = fio.trim().split(/\s+/);
  return p.length > 1 ? p[1] : fio;
}

/** "09:00" from minutes, "1 ч 30 мин" for durations. */
export function duration(min: number): string {
  if (min < 60) return tr('{0} мин', min);
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? tr('{0} ч {1} мин', h, m) : tr('{0} ч', h);
}

export function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 5) return tr('Доброй ночи,');
  if (h < 12) return tr('Доброе утро,');
  if (h < 18) return tr('Добрый день,');
  return tr('Добрый вечер,');
}

/** "через 3 дня", "через неделю"… for the next visit. */
export function untilText(date: string): string {
  const d = daysBetween(todayYmd(), date);
  if (d <= 0) return tr('сегодня');
  if (d === 1) return tr('завтра');
  return tr('через {0}', plural(d, tr('день'), tr('дня'), tr('дней')));
}

/** "12:30" from an ISO time. */
export function hhmm(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
