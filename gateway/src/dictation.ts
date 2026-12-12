/**
 * Dictation → protocol fields. The doctor speaks the visit (complaints, onset, findings, diagnosis, treatment) into
 * the phone's own speech recognition, the app sends the text here, and the gateway spreads it over the fields of the
 * chosen template. Nothing is saved at this step: the doctor checks every field and saves the protocol as usual.
 *
 * With ANTHROPIC_API_KEY set, Claude fills the fields under a JSON schema built from the template, so select fields
 * can only take their listed options. Without the key, or when Claude does not answer, a keyword parser fills what it
 * can recognise, so the feature still works on stage. The dictation text is not stored anywhere.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { ProtocolTemplate, TemplateField } from './templates.ts';
import { addDays } from './time.ts';

export type DraftValues = Record<string, string | boolean>;

export type Draft = {
  values: DraftValues;
  /** Fields that got a value. */
  filled: string[];
  /** Fields the engine inferred instead of hearing them, e.g. an ICD-10 code from the diagnosis name. */
  suggested: string[];
  engine: 'claude' | 'rules';
  /** Why the keyword parser ran instead of Claude, when it did. */
  note: string | null;
};

export interface Structurer {
  draft(t: ProtocolTemplate, text: string, today: string): Promise<Draft>;
}

export const DICTATION_MODEL = 'claude-opus-5-5';

type CreateMessage = (
  params: Anthropic.Beta.MessageCreateParamsNonStreaming,
  options?: { timeout?: number; maxRetries?: number },
) => Promise<Anthropic.Beta.BetaMessage>;

class DraftError extends Error {}

const SYSTEM = `You turn a doctor's dictated visit notes into the fields of a clinic protocol template. The dictation is Russian and comes from phone speech recognition. The doctor reviews every field before saving, so an empty field is better than a guess.

- Use only what the dictation states. Never add symptoms, findings, drugs, doses or advice that were not said.
- Write field text in Russian, in the doctor's own wording. Fix obvious speech-recognition slips, punctuation and capitalisation, nothing more.
- Put each fact in the most specific field: onset and course of the illness go to the anamnesis, examination findings to the examination, drugs with doses to prescriptions, regimen and advice to recommendations.
- A select field takes one of its listed options exactly, or "" when the dictation does not say.
- Numbers are digits with a dot, like "37.4". Blood pressure looks like "120/80".
- Dates are YYYY-MM-DD, resolved from the date given in the message ("через неделю" is seven days later), or "".
- A boolean field is true only when the dictation says so.
- An ICD-10 code may be filled from a stated diagnosis when the code is unambiguous. List every field you inferred rather than heard in "inferred".`;

/** JSON schema for one template: every field present, select fields limited to their options. */
export function schemaFor(t: ProtocolTemplate): Record<string, unknown> {
  const ids = t.groups.flatMap((g) => g.fields.map((f) => f.id));
  const properties: Record<string, unknown> = {};
  for (const g of t.groups) {
    for (const f of g.fields) {
      const description = `${g.name}: ${f.label}${f.unit ? `, ${f.unit}` : ''}${f.hint ? ` (например, ${f.hint})` : ''}`;
      if (f.type === 'select') properties[f.id] = { type: 'string', enum: [...(f.options ?? []), ''], description };
      else if (f.type === 'checkbox') properties[f.id] = { type: 'boolean', description };
      else if (f.type === 'date') properties[f.id] = { type: 'string', description: `${description}. ГГГГ-ММ-ДД или пустая строка` };
      else if (f.type === 'number') properties[f.id] = { type: 'string', description: `${description}. Число цифрами или пустая строка` };
      else properties[f.id] = { type: 'string', description };
    }
  }
  properties.inferred = { type: 'array', items: { type: 'string', enum: ids }, description: 'Поля, выведенные самостоятельно, а не услышанные' };
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

/** Keeps only values a field can take, in the form the protocol form expects. */
export function cleanValues(t: ProtocolTemplate, raw: Record<string, unknown>): DraftValues {
  const out: DraftValues = {};
  for (const g of t.groups) {
    for (const f of g.fields) {
      const v = raw[f.id];
      if (f.type === 'checkbox') {
        if (v === true) out[f.id] = true;
        continue;
      }
      if (typeof v !== 'string' && typeof v !== 'number') continue;
      const s = String(v).trim();
      if (!s) continue;
      if (f.type === 'select') {
        if (f.options?.includes(s)) out[f.id] = s;
      } else if (f.type === 'date') {
        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) out[f.id] = s;
      } else if (f.type === 'number') {
        const n = Number(s.replace(',', '.'));
        if (Number.isFinite(n)) out[f.id] = String(n).replace('.', ',');
      } else {
        out[f.id] = s.slice(0, 4000);
      }
    }
  }
  return out;
}

export class Dictation implements Structurer {
  private create: CreateMessage | null;

  /** `create` is the Messages API call (beta namespace, for server-side fallbacks); null means no key is set. */
  constructor(create: CreateMessage | null) {
    this.create = create;
  }

  static fromKey(apiKey: string | undefined): Dictation {
    if (!apiKey?.trim()) return new Dictation(null);
    const client = new Anthropic({ apiKey: apiKey.trim() });
    return new Dictation((params, options) => client.beta.messages.create(params, options));
  }

  get engine(): 'claude' | 'rules' {
    return this.create ? 'claude' : 'rules';
  }

  async draft(t: ProtocolTemplate, text: string, today: string): Promise<Draft> {
    if (!this.create) return rulesDraft(t, text, today);
    try {
      return await this.viaClaude(this.create, t, text, today);
    } catch (e) {
      let why = 'Claude не ответил';
      if (e instanceof Anthropic.AuthenticationError) why = 'Ключ Claude не принят';
      else if (e instanceof Anthropic.RateLimitError) why = 'Claude сейчас перегружен';
      else if (e instanceof Anthropic.APIError) why = `Claude ответил ошибкой ${e.status ?? 'сети'}`;
      else if (e instanceof DraftError) why = e.message;
      console.error('dictation via Claude failed', e);
      return { ...rulesDraft(t, text, today), note: `${why}, поля разобраны по ключевым словам` };
    }
  }

  private async viaClaude(create: CreateMessage, t: ProtocolTemplate, text: string, today: string): Promise<Draft> {
    const res = await create(
      {
        model: DICTATION_MODEL,
        max_tokens: 16000,
        // On a policy decline the API re-runs the request on a fallback model it picks by refusal category.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low', format: { type: 'json_schema', schema: schemaFor(t) } },
        system: SYSTEM,
        messages: [{ role: 'user', content: `Сегодня ${today}. Шаблон: ${t.name}.\n\nДиктовка врача:\n${text}` }],
      },
      { timeout: 60_000, maxRetries: 1 },
    );
    if (res.stop_reason === 'refusal') throw new DraftError('Claude отказался разбирать текст');
    if (res.stop_reason === 'max_tokens') throw new DraftError('Ответ Claude оборвался');
    const block = res.content.find((b) => b.type === 'text');
    if (!block || block.type !== 'text') throw new DraftError('Claude вернул пустой ответ');
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(block.text) as Record<string, unknown>;
    } catch {
      throw new DraftError('Claude вернул ответ не по схеме');
    }
    const values = cleanValues(t, raw);
    const filled = Object.keys(values);
    const inferred = Array.isArray(raw.inferred) ? raw.inferred.filter((x): x is string => typeof x === 'string') : [];
    return { values, filled, suggested: inferred.filter((id) => filled.includes(id)), engine: 'claude', note: null };
  }
}

// ============ keyword parser (no AI) ============

/** A Cyrillic word ending. JS `\w` does not cover Cyrillic. */
const W = '[а-яё]*';
/** Start of a Cyrillic word. */
const S = '(?<![а-яё])';

type Extract =
  | { kind: 'text' }
  | { kind: 'number' }
  | { kind: 'bp' }
  | { kind: 'date' }
  | { kind: 'options'; map: [RegExp, string][]; rest?: string }
  | { kind: 'flag'; re: RegExp };

type Slot = {
  field: string;
  cue: RegExp;
  /** Cue words that are only a heading and leave the value, like «диагноз» or «назначаю». Others stay, like «болеет». */
  drop?: RegExp;
  extract?: Extract;
  /** In punctuated text the cue counts only at the start of a sentence: «поджелудочная» inside the conclusion stays there. */
  head?: boolean;
};

type Plan = {
  slots: Slot[];
  /** Extra fields read from a slot's text: [slot field, field, extract]. */
  extra?: [string, string, Extract][];
  /** Fields found anywhere in the text, without a cue. */
  anywhere?: [string, Extract][];
  /** Field that takes the text before the first cue. */
  lead?: string;
};

const re = (s: string) => new RegExp(s, 'g');

const STATE: [RegExp, string][] = [
  [/удовлетворительн/, 'удовлетворительное'],
  [/средн[а-яё]*\s+тяжест/, 'средней тяжести'],
  [/тяжел/, 'тяжёлое'],
];

const PLANS: Record<string, Plan> = {
  consult_general: {
    lead: 'complaints',
    slots: [
      { field: 'complaints', cue: re(`${S}(пациент${W}\\s+)?(жалоб${W}|жалуетс${W}|беспоко(ит|ят))(\\s+на)?`), drop: /./ },
      { field: 'anamnesis', cue: re(`${S}(анамнез${W}|болеет|болен|больна|заболел${W}|со\\s+слов${W}|появил${W}|началось|начался|началась)`), drop: /анамнез|со слов/ },
      { field: 'state', cue: re(`${S}(общее\\s+)?состояни${W}`), drop: /./, extract: { kind: 'options', map: STATE, rest: 'objective' } },
      { field: 'temp', cue: re(`${S}(температур${W}|t)(\\s+тела)?(?=\\s*[:—-]?\\s*\\d)`), drop: /./, extract: { kind: 'number' } },
      { field: 'bp', cue: re(`${S}(артериальное\\s+)?(давлени${W}|ад)(?![а-яё])(?=\\s*[:—-]?\\s*\\d)`), drop: /./, extract: { kind: 'bp' } },
      { field: 'pulse', cue: re(`${S}(пульс${W}|чсс)`), drop: /./, extract: { kind: 'number' } },
      { field: 'objective', cue: re(`${S}(при\\s+осмотре|объективно|осмотр${W}|в\\s+л[её]гких|зев${W}|горло|живот\\s+мягк${W}|кожные\\s+покровы)`), drop: /осмотр|объективно/ },
      { field: 'diagnosis', cue: re(`${S}((предварительный|клинический|основной)\\s+)?диагноз${W}`), drop: /./ },
      { field: 'prescriptions', cue: re(`${S}(назнача${W}|назначен${W}|лечение|принимать|препарат${W})`), drop: /назнач|лечение|препарат/ },
      { field: 'recommendations', cue: re(`${S}(рекоменд${W}|советую|обильное\\s+пить${W}|постельный\\s+режим)`), drop: /рекоменд|советую/ },
      { field: 'next_visit', cue: re(`${S}(повторн${W}\\s+(при[её]м|явк${W}|визит${W}|осмотр${W}|консультаци${W})|явк${W}|контрол${W}\\s+(?=через))`), drop: /./, extract: { kind: 'date' } },
    ],
  },
  us_abdomen: {
    slots: [
      { field: 'liver_note', cue: re(`${S}печен${W}`), drop: /./, head: true },
      { field: 'gb_shape', cue: re(`${S}ж[её]лчн${W}\\s+пузыр${W}`), drop: /./, head: true, extract: { kind: 'options', map: [[/деформ/, 'деформирован'], [/удал/, 'удалён'], [/обычн|нормальн|не изменен/, 'обычная']] } },
      { field: 'pancreas', cue: re(`${S}поджелудочн${W}(\\s+желез${W})?`), drop: /./, head: true, extract: { kind: 'options', map: [[/диффузн/, 'диффузные изменения'], [/не изменен|без изменени|без особенност|нормальн|норм/, 'не изменена']] } },
      { field: 'spleen', cue: re(`${S}сел[её]з[её]нк${W}`), drop: /./, head: true, extract: { kind: 'options', map: [[/не\s+увелич|обычн|нормальн/, 'не увеличена'], [/увелич/, 'увеличена']] } },
      { field: 'conclusion', cue: re(`${S}заключени${W}`), drop: /./ },
      { field: 'us_recommendations', cue: re(`${S}(рекоменд${W}|советую)`), drop: /./ },
    ],
    extra: [
      ['liver_note', 'liver_size', { kind: 'options', map: [[/не\s+увелич|обычн[а-яё]*\s+размер|размер[а-яё]*\s+(не\s+изменен|обычн|норм)/, 'не увеличена'], [/увелич/, 'увеличена']] }],
      ['liver_note', 'liver_contour', { kind: 'options', map: [[/неровн/, 'неровные'], [/ровн/, 'ровные']] }],
      ['liver_note', 'liver_echo', { kind: 'options', map: [[/эхогенност[а-яё]*\s+(обычн|нормальн|не изменен)/, 'обычная'], [/повыш/, 'повышена'], [/сниж/, 'снижена']] }],
      ['gb_shape', 'gb_stones', { kind: 'options', map: [[/(конкремент|камн|камен)[а-яё]*\s+(нет|не\s+выявлен|не\s+обнаружен|отсутств)|без\s+(конкремент|камн)|(нет|не\s+выявлено|не\s+обнаружено)\s+(конкремент|камн|камен)/, 'нет'], [/конкремент|камн|камен/, 'есть']] }],
    ],
  },
  cert_075: {
    slots: [
      { field: 'valid_until', cue: re(`${S}(действительн${W}|справк${W}\\s+на|сроком\\s+на)`), drop: /./, extract: { kind: 'date' } },
      { field: 'cert_note', cue: re(`${S}примечани${W}`), drop: /./ },
    ],
    anywhere: [
      ['purpose', { kind: 'options', map: [[/учеб|учёб|школ|колледж|университет|институт|вуз|садик|детский сад/, 'по месту учёбы'], [/водител|водительск|права/, 'для водительского удостоверения'], [/спорт|секци|бассейн|соревнован/, 'для занятий спортом'], [/работ/, 'по месту работы']] }],
      ['fit', { kind: 'options', map: [[/не\s+годен|не\s+годна/, 'не годен'], [/огранич/, 'годен с ограничениями'], [/годен|годна/, 'годен']] }],
      ['no_contra', { kind: 'flag', re: /противопоказани[а-яё]*\s+(нет|не\s+выявлен|отсутств)|без\s+противопоказани|противопоказаний\s+не\s+выявлено/ }],
    ],
  },
};

/** ICD-10 codes for diagnoses doctors name most often; a suggestion the doctor confirms. */
const ICD: [RegExp, string][] = [
  [/орви|острая\s+респираторн/, 'J06.9'],
  [/грипп/, 'J11.1'],
  [/фарингит/, 'J02.9'],
  [/тонзиллит|ангин/, 'J03.9'],
  [/ринит/, 'J00'],
  [/бронхит/, 'J20.9'],
  [/пневмони/, 'J18.9'],
  [/гипертони|гипертензи/, 'I10'],
  [/гастрит/, 'K29.7'],
  [/цистит/, 'N30.9'],
  [/остеохондроз/, 'M42.9'],
  [/мигрен/, 'G43.9'],
  [/отит/, 'H66.9'],
  [/конъюнктивит/, 'H10.9'],
  [/дерматит/, 'L30.9'],
  [/сахарн[а-яё]*\s+диабет/, 'E11.9'],
  [/здоров/, 'Z00.0'],
];

const NUM_WORDS: Record<string, number> = {
  один: 1, одну: 1, одна: 1, два: 2, две: 2, пару: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10,
  четырнадцать: 14, пятнадцать: 15, двадцать: 20, тридцать: 30, несколько: 3,
};
const MONTHS = ['январ', 'феврал', 'март', 'апрел', 'ма', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр'];

const pad = (n: number) => String(n).padStart(2, '0');

/** A date said in words or digits, from today: «через неделю», «через 10 дней», «20 декабря», «20.12», «на год». */
export function parseWhen(s: string, today: string): string | null {
  const t = s.toLowerCase().replace(/ё/g, 'е');
  if (/послезавтра/.test(t)) return addDays(today, 2);
  if (/завтра/.test(t)) return addDays(today, 1);
  // An exact date first, so «до 31 декабря 2026 года» is not read as «through 2026 years».
  const [ty] = today.split('-').map(Number);
  const dotted = t.match(/(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?/);
  const worded = t.match(/(\d{1,2})\s+(январ|феврал|март|апрел|ма[яй]|июн|июл|август|сентябр|октябр|ноябр|декабр)[а-я]*(?:\s+(\d{4}))?/);
  let d = 0;
  let m = 0;
  let y = 0;
  if (dotted) {
    d = Number(dotted[1]);
    m = Number(dotted[2]);
    if (dotted[3]) y = dotted[3].length === 2 ? 2000 + Number(dotted[3]) : Number(dotted[3]);
  } else if (worded) {
    d = Number(worded[1]);
    m = MONTHS.findIndex((x) => worded[2].startsWith(x)) + 1;
    if (worded[3]) y = Number(worded[3]);
  }
  if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
    if (y) return `${y}-${pad(m)}-${pad(d)}`;
    const date = `${ty}-${pad(m)}-${pad(d)}`;
    return date < today ? `${ty + 1}-${pad(m)}-${pad(d)}` : date;
  }
  const rel = t.match(/(?:(?:через|на|сроком на)\s+)?(?:(\d{1,3}|[а-я]+)\s+)?(дн|день|дня|дней|сут|недел|месяц|полгода|год|лет)[а-я]*/);
  if (!rel) return null;
  const n = rel[1] ? (/^\d+$/.test(rel[1]) ? Number(rel[1]) : NUM_WORDS[rel[1]] ?? 1) : 1;
  const unit = rel[2];
  const days = unit === 'недел' ? 7 * n : unit === 'месяц' ? 30 * n : unit === 'полгода' ? 182 : unit === 'год' || unit === 'лет' ? 365 * n : n;
  return days > 0 && days <= 3 * 365 ? addDays(today, days) : null;
}

function tidy(s: string): string {
  const x = s
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.:;—–-]+/, '')
    .replace(/^(на|это|у пациента)\s+/i, '')
    .replace(/[\s,;:—–-]+$/, '')
    .replace(/\.+$/, '')
    .trim();
  return x ? x[0].toUpperCase() + x.slice(1) : '';
}

function pick(map: [RegExp, string][], text: string): { value: string; at: number; len: number } | null {
  const low = text.toLowerCase().replace(/ё/g, 'е');
  for (const [r, value] of map) {
    const m = low.match(new RegExp(r.source.replace(/ё/g, 'е'), r.flags));
    if (m && m.index !== undefined) return { value, at: m.index, len: m[0].length };
  }
  return null;
}

function extract(e: Extract, text: string, today: string): string | boolean | null {
  switch (e.kind) {
    case 'number': {
      const m = text.match(/\d{2,3}(?:[.,]\d)?/);
      return m ? m[0].replace('.', ',') : null;
    }
    case 'bp': {
      const m = text.match(/(\d{2,3})\s*(?:на|\/|\\|-)\s*(\d{2,3})/i);
      return m ? `${m[1]}/${m[2]}` : null;
    }
    case 'date':
      return parseWhen(text, today);
    case 'options':
      return pick(e.map, text)?.value ?? null;
    case 'flag':
      return e.re.test(text.toLowerCase().replace(/ё/g, 'е')) ? true : null;
    default:
      return tidy(text) || null;
  }
}

const DURATION = new RegExp(
  `((в течение|около|уже|последние|последних)\\s+)?((\\d+|одн${W}|дв${W}|тр[иеё]${W}|четыр${W}|пят${W}|шест${W}|сем${W}|нескольк${W}|пар${W})\\s+)?(дн${W}|день|сут${W}|недел${W}|месяц${W}|час${W})(\\s+назад)?|(со\\s+)?вчера(шнего\\s+дня)?|позавчера|с\\s+утра`,
);

/** The keyword parser: finds cue words («жалобы», «диагноз», «назначаю»…) and hands each the text up to the next cue. */
export function rulesDraft(t: ProtocolTemplate, text: string, today: string): Draft {
  const plan = PLANS[t.id] ?? { slots: [] };
  const fields = new Map<string, TemplateField>(t.groups.flatMap((g) => g.fields.map((f) => [f.id, f] as const)));
  const low = text.toLowerCase().replace(/ё/g, 'е');
  const punctuated = /[.;\n]/.test(text);
  const hits: { slot: Slot; at: number; end: number; cue: string }[] = [];
  for (const slot of plan.slots) {
    const cue = new RegExp(slot.cue.source.replace(/ё/g, 'е'), 'g');
    for (const m of low.matchAll(cue)) {
      if (slot.head && punctuated && !/(^|[.;:\n!?])\s*$/.test(low.slice(Math.max(0, m.index - 40), m.index))) continue;
      hits.push({ slot, at: m.index, end: m.index + m[0].length, cue: m[0] });
    }
  }
  hits.sort((a, b) => a.at - b.at || b.end - a.end);
  // Overlapping cues (e.g. «назначаю принимать») keep the first one.
  const cues = hits.filter((h, i) => !hits.slice(0, i).some((p) => h.at < p.end));

  const segments = new Map<string, string[]>();
  const add = (field: string, s: string) => {
    if (!s.trim()) return;
    segments.set(field, [...(segments.get(field) ?? []), s]);
  };
  if (plan.lead) add(plan.lead, text.slice(0, cues[0]?.at ?? text.length));
  cues.forEach((h, i) => {
    const body = text.slice(h.end, cues[i + 1]?.at ?? text.length);
    const keep = h.slot.drop && h.slot.drop.test(h.cue) ? '' : text.slice(h.at, h.end);
    add(h.slot.field, `${keep}${body}`);
  });

  const values: DraftValues = {};
  const suggested: string[] = [];
  const put = (id: string, v: string | boolean | null) => {
    if (v === null || v === '' || !fields.has(id) || values[id] !== undefined) return;
    values[id] = v;
  };

  for (const slot of plan.slots) {
    const parts = segments.get(slot.field);
    if (!parts) continue;
    const joined = parts.map((p) => tidy(p)).filter(Boolean).join('. ');
    const e = slot.extract ?? { kind: 'text' };
    if (e.kind === 'options') {
      const found = pick(e.map, joined);
      if (found) {
        put(slot.field, found.value);
        // What follows «состояние удовлетворительное» is usually the examination.
        const rest = tidy(joined.slice(0, found.at) + ' ' + joined.slice(found.at + found.len));
        if (e.rest && rest.length > 3) add(e.rest, rest);
      } else if (fields.get(slot.field)?.type !== 'select') {
        put(slot.field, joined);
      }
    } else {
      put(slot.field, extract(e, joined, today));
    }
  }
  // Segments a select slot passed on (its `rest`) land after the first pass.
  for (const slot of plan.slots) {
    if (values[slot.field] !== undefined || slot.extract) continue;
    const parts = segments.get(slot.field);
    if (parts) put(slot.field, parts.map((p) => tidy(p)).filter(Boolean).join('. '));
  }
  for (const [from, id, e] of plan.extra ?? []) {
    const parts = segments.get(from);
    if (parts) put(id, extract(e, parts.join(' '), today));
  }
  for (const [id, e] of plan.anywhere ?? []) put(id, extract(e, text, today));

  if (t.id === 'us_abdomen' && typeof values.liver_note === 'string') {
    // The liver description keeps only what the size, contour and echogenicity choices did not already say.
    let rest = values.liver_note as string;
    for (const [, id, e] of plan.extra ?? []) {
      if (e.kind !== 'options' || !id.startsWith('liver_') || values[id] === undefined) continue;
      for (const [r] of e.map) rest = rest.replace(new RegExp(`(контур${W}\\s+|эхогенност${W}\\s+|размер${W}\\s+)?(${r.source})${W}`, 'gi'), '');
    }
    rest = tidy(rest.replace(/(^|[,.]\s*)[,.]/g, '$1'));
    if (rest.length > 8) values.liver_note = rest;
    else delete values.liver_note;
  }

  if (t.id === 'consult_general') {
    // Onset said inside the complaints («кашель три дня») goes to the anamnesis.
    if (!values.anamnesis && typeof values.complaints === 'string') {
      const m = (values.complaints as string).toLowerCase().match(DURATION);
      if (m?.[0]) put('anamnesis', /назад|вчера|утра/.test(m[0]) ? `Начало заболевания: ${m[0].trim()}` : `Длительность: ${m[0].trim()}`);
    }
    const code = text.match(/(?<![A-Za-z])([A-TV-Z]\d{2}(?:\.\d{1,2})?)(?!\d)/);
    if (code) put('icd', code[1]);
    else if (typeof values.diagnosis === 'string') {
      const guess = pick(ICD, values.diagnosis as string);
      if (guess) {
        put('icd', guess.value);
        suggested.push('icd');
      }
    }
  }

  // Clean through the same rules as Claude's answer: options, dates and numbers only in the form the form expects.
  const clean = cleanValues(t, Object.fromEntries(Object.entries(values).map(([k, v]) => [k, typeof v === 'string' && fields.get(k)?.type === 'number' ? v.replace(',', '.') : v])));
  const filled = Object.keys(clean);
  return { values: clean, filled, suggested: suggested.filter((id) => filled.includes(id)), engine: 'rules', note: null };
}
