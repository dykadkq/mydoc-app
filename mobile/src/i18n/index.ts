/**
 * The interface language: Russian (the language of the clinics' own records) or Kazakh.
 * The Russian text in the code is the key; in Kazakh it is looked up in `kk`, a missing one stays Russian.
 * `{0}`, `{1}`… are filled after the lookup, so word order may change in a translation.
 */
import { kk } from './kk';
import { kkMore } from './kk-more';

const KK: Record<string, string> = { ...kk, ...kkMore };

export type Lang = 'ru' | 'kk';

let current: Lang = 'ru';

export function setLang(l: Lang) {
  current = l === 'kk' ? 'kk' : 'ru';
}

export const getLang = () => current;

export function tr(ru: string, ...args: (string | number)[]): string {
  let s = current === 'kk' ? (KK[ru] ?? ru) : ru;
  args.forEach((a, i) => {
    s = s.split(`{${i}}`).join(String(a));
  });
  return s;
}
