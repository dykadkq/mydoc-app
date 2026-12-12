/**
 * Typos and shorthand in the live clinic's own data («Оснновная», «Узи почее», «кон-ция»), fixed on the way to the app.
 * MyDoc keeps its spelling; only what patients and doctors read changes. Fixes are exact phrases, so a patient's
 * name or a doctor's text never matches by chance.
 */
// JavaScript's \b knows only Latin letters: whole words are marked with W(...) instead.
const W = (src: string, flags = 'gu') => new RegExp(`(?<![\\p{L}\\d])${src}(?![\\p{L}\\d])`, flags);
const FIXES: [RegExp, string][] = [
  [W('Оснновная'), 'Основная'],
  [W('Узи почее', 'giu'), 'УЗИ почек'],
  [W('Узи'), 'УЗИ'],
  [W('Онлайн кон-ция'), 'Онлайн-консультация'],
  [W('кон-ция'), 'консультация'],
  [W('акушера гинеколога'), 'акушера-гинеколога'],
  [/(?<![\p{L}\d])ВПЧ 16,18 тип\./gu, 'ВПЧ 16 и 18 типов'],
  [/^1 скрининг по беременности$/u, 'Первый скрининг при беременности'],
];

/** Fields that carry names of services, categories and positions; free text (comments, protocols) is left alone. */
const FIELDS = new Set(['name', 'onlinename', 'cat_name', 'category_name', 'service_name', 'serv_name', 'position']);

export function tidyText(s: string): string {
  let out = s;
  for (const [re, to] of FIXES) out = out.replace(re, to);
  return out;
}

/** Walks a MyDoc answer and fixes the name fields in place. */
export function tidy<T>(value: T): T {
  if (Array.isArray(value)) {
    for (const v of value) tidy(v);
  } else if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'string') {
        if (FIELDS.has(k)) o[k] = tidyText(v);
      } else if (v && typeof v === 'object') tidy(v);
    }
  }
  return value;
}
