/**
 * «Обследование для семьи»: some diagnoses mean the people around the patient should be checked too — contacts of an
 * infection, or blood relatives of a disease that runs in families. Found by the ICD-10 code in the doctor's
 * conclusion, or by the doctor's own tick «Рекомендовано обследование родственников» in the protocol.
 *
 * Privacy: the diagnosis stays with the patient. They choose which relatives get a recommendation; the relative
 * sees the tests and, only if the patient allows it, a short reason («в семье выявлен сахарный диабет»), never the
 * conclusion itself. General advice for a demo: before a real launch a doctor has to check this list.
 */
import { Postgrest, type SupabaseCreds } from './supabase.ts';

export type ScreeningWho = 'contacts' | 'blood' | 'family';

export type ScreeningRule = {
  id: string;
  /** ICD-10 codes, matched at the start of a code found in the conclusion. */
  codes: RegExp | null;
  /** What the patient reads on their card. */
  title: string;
  /** The reason a relative may see, if the patient allows it. Says nothing about whose diagnosis it is. */
  reason: string;
  who: ScreeningWho;
  tests: string[];
  /** A word the booking tab searches doctors and services by. */
  search: string;
};

export const MANUAL_MARK = 'Рекомендовано обследование родственников';

export const SCREENING_RULES: ScreeningRule[] = [
  {
    id: 'tb', codes: /^A1[5-9]/, title: 'Туберкулёз', reason: 'контакт с туберкулёзом',
    who: 'contacts', tests: ['Флюорография', 'Консультация терапевта'], search: 'терапевт',
  },
  {
    id: 'hep_b', codes: /^(B16|B18\.[01])/, title: 'Гепатит B', reason: 'в семье выявлен гепатит B',
    who: 'contacts', tests: ['Анализ крови на HBsAg', 'Консультация терапевта'], search: 'терапевт',
  },
  {
    id: 'hep_c', codes: /^(B17\.1|B18\.2)/, title: 'Гепатит C', reason: 'в семье выявлен гепатит C',
    who: 'contacts', tests: ['Анализ крови на антитела к гепатиту C', 'Консультация терапевта'], search: 'терапевт',
  },
  {
    id: 'h_pylori', codes: /^(B96\.8|K25|K26|K29\.[3-5])/, title: 'Хеликобактер', reason: 'в семье выявлен хеликобактер',
    who: 'family', tests: ['Дыхательный тест на хеликобактер'], search: 'терапевт',
  },
  {
    id: 'diabetes', codes: /^E1[14]/, title: 'Сахарный диабет 2 типа', reason: 'в семье выявлен сахарный диабет',
    who: 'blood', tests: ['Глюкоза крови натощак', 'Гликированный гемоглобин (HbA1c)'], search: 'терапевт',
  },
  {
    id: 'hypertension', codes: /^I1[0-5]/, title: 'Артериальная гипертензия', reason: 'в семье повышенное давление',
    who: 'blood', tests: ['Измерение давления', 'ЭКГ', 'Липидограмма'], search: 'кардио',
  },
  {
    id: 'ischemia', codes: /^I2[0-5]/, title: 'Ишемическая болезнь сердца', reason: 'в семье болезнь сердца',
    who: 'blood', tests: ['ЭКГ', 'Липидограмма', 'Консультация кардиолога'], search: 'кардио',
  },
  {
    id: 'breast', codes: /^(C50|C56)/, title: 'Онкология груди или яичников', reason: 'в семье онкологическое заболевание',
    who: 'blood', tests: ['УЗИ молочных желёз или маммография', 'Консультация маммолога'], search: 'УЗИ',
  },
  {
    id: 'colon', codes: /^C(18|19|20)/, title: 'Онкология кишечника', reason: 'в семье онкологическое заболевание',
    who: 'blood', tests: ['Анализ кала на скрытую кровь', 'Консультация гастроэнтеролога'], search: 'терапевт',
  },
  {
    id: 'blood_disorder', codes: /^(D56|D57|D66|D67)/, title: 'Наследственное заболевание крови', reason: 'в семье заболевание крови',
    who: 'blood', tests: ['Общий анализ крови', 'Консультация гематолога'], search: 'терапевт',
  },
  {
    id: 'manual', codes: null, title: 'Врач рекомендовал обследовать родственников', reason: 'так рекомендовал врач',
    who: 'family', tests: ['Консультация терапевта'], search: 'терапевт',
  },
];

/** ICD-10 codes in a conclusion: «Сахарный диабет 2 типа (E11.9)» → E11.9. Latin letter, two digits, optional part. */
export function icdCodes(text: string): string[] {
  return [...text.matchAll(/(?<![A-Za-z0-9])([A-TV-Z]\d{2}(?:\.\d{1,2})?)(?![0-9])/g)].map((m) => m[1]);
}

/** The rules a visit triggers, each once. */
export function rulesFor(text: string): ScreeningRule[] {
  const codes = icdCodes(text);
  const out = SCREENING_RULES.filter((r) => r.codes && codes.some((c) => r.codes!.test(c)));
  if (!out.length && text.includes(MANUAL_MARK)) out.push(SCREENING_RULES.find((r) => r.id === 'manual')!);
  return out;
}

export type InviteRow = {
  id?: number;
  /** Who recommends: the patient whose diagnosis it is. */
  from_phone: string;
  from_name: string;
  to_phone: string;
  /** clinic:visit:rule, so one recommendation reaches one relative once. */
  rec_key: string;
  tests: string[];
  search: string;
  /** Only when the patient allowed it; otherwise the relative sees the tests alone. */
  reason: string | null;
  created_at: string;
  dismissed_at: string | null;
};

export interface ScreeningStore {
  sentBy(fromPhone: string): Promise<InviteRow[]>;
  sentTo(toPhone: string): Promise<InviteRow[]>;
  add(r: InviteRow): Promise<InviteRow>;
  dismiss(toPhone: string, id: number, at: string): Promise<boolean>;
}

export class MemoryScreening implements ScreeningStore {
  rows: InviteRow[] = [];
  private id = 0;
  async sentBy(fromPhone: string) {
    return this.rows.filter((r) => r.from_phone === fromPhone).map((r) => structuredClone(r));
  }
  async sentTo(toPhone: string) {
    return this.rows.filter((r) => r.to_phone === toPhone).map((r) => structuredClone(r));
  }
  async add(r: InviteRow) {
    if (this.rows.some((x) => x.from_phone === r.from_phone && x.to_phone === r.to_phone && x.rec_key === r.rec_key)) {
      throw new Error('Supabase POST /screening_invites: HTTP 409 23505 duplicate key');
    }
    const row = { ...structuredClone(r), id: ++this.id };
    this.rows.push(row);
    return structuredClone(row);
  }
  async dismiss(toPhone: string, id: number, at: string) {
    const r = this.rows.find((x) => x.to_phone === toPhone && x.id === id);
    if (!r) return false;
    r.dismissed_at = at;
    return true;
  }
}

export class SupabaseScreening implements ScreeningStore {
  private db: Postgrest;
  constructor(creds: SupabaseCreds, fetchImpl?: typeof fetch) {
    this.db = new Postgrest(creds, fetchImpl);
  }
  async sentBy(fromPhone: string) {
    return (await this.db.call('GET', `/screening_invites?from_phone=eq.${encodeURIComponent(fromPhone)}&order=id.asc&select=*`)) as InviteRow[];
  }
  async sentTo(toPhone: string) {
    return (await this.db.call('GET', `/screening_invites?to_phone=eq.${encodeURIComponent(toPhone)}&order=id.desc&select=*`)) as InviteRow[];
  }
  async add(r: InviteRow) {
    const rows = (await this.db.call('POST', '/screening_invites', r, 'return=representation')) as InviteRow[];
    return rows[0];
  }
  async dismiss(toPhone: string, id: number, at: string) {
    const rows = (await this.db.call(
      'PATCH',
      `/screening_invites?to_phone=eq.${encodeURIComponent(toPhone)}&id=eq.${Math.trunc(id)}`,
      { dismissed_at: at },
      'return=representation',
    )) as InviteRow[];
    return rows.length > 0;
  }
}
