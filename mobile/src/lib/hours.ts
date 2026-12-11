/**
 * Opening hours from the clinic's settings ("Пн–Пт 8:00–20:00, Сб 9:00–15:00", "Ежедневно 8:00–21:00") and whether the
 * branch is open right now. Unknown formats give no status rather than a wrong one.
 */
import { tr } from '@/i18n';

const DAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const DAY_NAMES = ['в понедельник', 'во вторник', 'в среду', 'в четверг', 'в пятницу', 'в субботу', 'в воскресенье'];

type Span = { days: boolean[]; from: number; to: number };

const dayIndex = (d: string) => DAYS.indexOf(d.trim().toLowerCase().slice(0, 2));
const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

export function parseHours(text?: string | null): Span[] | null {
  if (!text) return null;
  const out: Span[] = [];
  for (const part of text.split(/[;,]\s*(?=[А-Яа-яЁё])/)) {
    const m = part.trim().match(/^(.+?)\s+(\d{1,2})[:.](\d{2})\s*[–—-]\s*(\d{1,2})[:.](\d{2})$/);
    if (!m) continue;
    const daysText = m[1].trim().toLowerCase();
    const days = Array<boolean>(7).fill(false);
    if (/ежедн|без выходн|круглосут/.test(daysText)) days.fill(true);
    else {
      for (const seg of daysText.split(/\s*,\s*/)) {
        const [a, b] = seg.split(/\s*[–—-]\s*/).map(dayIndex);
        if (a < 0) continue;
        const end = b === undefined || b < 0 ? a : b;
        for (let i = a; ; i = (i + 1) % 7) {
          days[i] = true;
          if (i === end) break;
        }
      }
    }
    if (days.some(Boolean)) out.push({ days, from: +m[2] * 60 + +m[3], to: +m[4] * 60 + +m[5] });
  }
  return out.length ? out : null;
}

export type OpenState = { open: boolean; label: string };

/** "Открыто до 20:00", "Закрыто, откроется в 9:00", "Закрыто, откроется завтра в 9:00" — or null when unknown. */
export function openState(text?: string | null, now = new Date()): OpenState | null {
  const spans = parseHours(text);
  if (!spans) return null;
  const wd = (now.getDay() + 6) % 7;
  const min = now.getHours() * 60 + now.getMinutes();
  const current = spans.find((s) => s.days[wd] && min >= s.from && min < s.to);
  if (current) return { open: true, label: tr('Открыто до {0}', hm(current.to)) };
  const later = spans.filter((s) => s.days[wd] && s.from > min).sort((a, b) => a.from - b.from)[0];
  if (later) return { open: false, label: tr('Закрыто, откроется в {0}', hm(later.from)) };
  for (let k = 1; k <= 7; k++) {
    const d = (wd + k) % 7;
    const next = spans.filter((s) => s.days[d]).sort((a, b) => a.from - b.from)[0];
    if (next) {
      return { open: false, label: k === 1 ? tr('Закрыто, откроется завтра в {0}', hm(next.from)) : tr('Закрыто, откроется {0} в {1}', tr(DAY_NAMES[d]), hm(next.from)) };
    }
  }
  return { open: false, label: tr('Сейчас закрыто') };
}
