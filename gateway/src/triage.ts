/**
 * «Что беспокоит?»: the patient writes symptoms in their own words, the app suggests which doctor to see. A keyword
 * match, not a diagnosis and not AI: it works for free and offline, and every suggestion says which words led to it.
 * Symptoms that need an ambulance come first and stop the suggestion.
 */

type Rule = { specialty: string; search: string; words: RegExp };

const W = '[а-яё]*';
const rx = (stems: string[]) => new RegExp(`(?<![а-яё])(${stems.join('|')})${W}`, 'gi');

const URGENT = rx([
  'боль в груди', 'боли в груди', 'давит в груди', 'жжёт в груди', 'жжет в груди',
  'потерял сознани', 'потеряла сознани', 'потеря сознани', 'обморок', 'судорог',
  'не может говорить', 'перекосило', 'онемела половин', 'онемела рука и', 'сильное кровотечени', 'кровь не останавлива',
  'задыхаюсь', 'задыхается', 'не могу дышать', 'синеют губы',
]);

const RULES: Rule[] = [
  { specialty: 'Кардиолог', search: 'кардиолог', words: rx(['сердц', 'сердеч', 'давлени', 'давление', 'одышк', 'отёк', 'отек', 'сердцебиени', 'аритми', 'гипертони', 'пульс']) },
  { specialty: 'Педиатр', search: 'педиатр', words: rx(['ребён', 'ребен', 'дет', 'сын', 'доч', 'малыш', 'младен', 'школьник']) },
  { specialty: 'Гинеколог', search: 'гинеколог', words: rx(['месячн', 'менстру', 'беремен', 'гинеколог', 'цикл', 'выделени', 'молочн', 'грудь болит']) },
  { specialty: 'УЗИ-диагностика', search: 'УЗИ', words: rx(['живот', 'желуд', 'печен', 'тошнот', 'изжог', 'щитовид', 'жёлчн', 'желчн', 'почк']) },
  { specialty: 'Невролог', search: 'невролог', words: rx(['голов', 'мигрен', 'головокружени', 'кружится', 'онемени', 'немеет', 'спин', 'поясниц', 'шея', 'шеи', 'бессонниц']) },
  { specialty: 'ЛОР', search: 'лор', words: rx(['ухо', 'уши', 'ушах', 'уха', 'нос', 'насморк', 'пазух', 'гайморит', 'горл', 'миндалин', 'ангин']) },
  { specialty: 'Офтальмолог', search: 'офтальмолог', words: rx(['глаз', 'зрени', 'видит хуже', 'вижу хуже', 'слезит']) },
  { specialty: 'Дерматолог', search: 'дерматолог', words: rx(['кож', 'сып', 'зуд', 'чешется', 'прыщ', 'родинк', 'пятн']) },
  { specialty: 'Уролог', search: 'уролог', words: rx(['мочеиспуск', 'мочи', 'моча', 'писать', 'простат']) },
  { specialty: 'Травматолог', search: 'травматолог', words: rx(['перелом', 'ушиб', 'травм', 'вывих', 'растяжени', 'сустав', 'колен', 'упал', 'упала']) },
  { specialty: 'Эндокринолог', search: 'эндокринолог', words: rx(['сахар', 'диабет', 'жажд', 'похудел', 'набрал вес', 'гормон']) },
  { specialty: 'Терапевт', search: 'терапевт', words: rx(['температур', 'кашл', 'кашель', 'простуд', 'орви', 'слабост', 'озноб', 'ломит', 'устал', 'знобит', 'грипп']) },
];

export type TriageMatch = { specialty: string; search: string; because: string[] };
export type Triage = { urgent: string | null; matches: TriageMatch[] };

export function triage(raw: string): Triage {
  const text = raw.toLowerCase().replace(/ё/g, 'е');
  const urgent = [...text.matchAll(new RegExp(URGENT.source.replace(/ё/g, 'е'), 'gi'))].map((m) => m[0]);
  if (urgent.length) return { urgent: `«${urgent[0]}» — это может быть опасно. Позвоните в скорую: 103 или 112. Запись к врачу подождёт.`, matches: [] };
  const scored = RULES.map((r) => {
    const hits = [...new Set([...text.matchAll(new RegExp(r.words.source.replace(/ё/g, 'е'), 'gi'))].map((m) => m[0]))];
    return { specialty: r.specialty, search: r.search, because: hits, score: hits.length };
  }).filter((x) => x.score > 0);
  scored.sort((a, b) => b.score - a.score);
  const matches = scored.slice(0, 3).map(({ specialty, search, because }) => ({ specialty, search, because }));
  // Nothing recognised: the general practitioner sees everyone first.
  return { urgent: null, matches: matches.length ? matches : [{ specialty: 'Терапевт', search: 'терапевт', because: [] }] };
}
