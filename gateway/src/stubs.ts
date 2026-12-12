/**
 * Stubs for what MyDoc API v1.1 does not have: lab results and patient documents. The organizers allowed closing
 * missing methods with stubs. Each answer has the shape a real method would return and carries `stub: true`, so the
 * app labels it and swapping in the real method later changes only this file.
 *
 * Values are made up but stable: a patient sees the same results every time (seeded by the card number), and the
 * dates follow today so the list never looks stale.
 */
import { addDays } from './time.ts';

export type LabItem = { name: string; value: string; unit: string; ref: string; flag: 'low' | 'high' | null };
export type LabOrder = { id: string; clinicId: string; clinicName: string; date: string; title: string; items: LabItem[]; stub: true };
export type PatientDocument = { id: string; clinicId: string; clinicName: string; date: string; kind: 'contract' | 'consent'; title: string; number: string; text: string; stub: true };

/** Small deterministic generator: the same card gives the same numbers. */
function seeded(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Norm = { name: string; unit: string; lo: number; hi: number; digits: number };

const PANELS: { title: string; norms: Norm[] }[] = [
  {
    title: 'Общий анализ крови',
    norms: [
      { name: 'Гемоглобин', unit: 'г/л', lo: 120, hi: 160, digits: 0 },
      { name: 'Эритроциты', unit: '×10¹²/л', lo: 3.9, hi: 5.5, digits: 2 },
      { name: 'Лейкоциты', unit: '×10⁹/л', lo: 4, hi: 9, digits: 1 },
      { name: 'Тромбоциты', unit: '×10⁹/л', lo: 180, hi: 320, digits: 0 },
      { name: 'СОЭ', unit: 'мм/ч', lo: 2, hi: 15, digits: 0 },
    ],
  },
  {
    title: 'Биохимия крови',
    norms: [
      { name: 'Глюкоза', unit: 'ммоль/л', lo: 3.9, hi: 6.1, digits: 1 },
      { name: 'Холестерин общий', unit: 'ммоль/л', lo: 3.0, hi: 5.2, digits: 1 },
      { name: 'АЛТ', unit: 'Ед/л', lo: 7, hi: 40, digits: 0 },
      { name: 'АСТ', unit: 'Ед/л', lo: 10, hi: 40, digits: 0 },
      { name: 'Креатинин', unit: 'мкмоль/л', lo: 62, hi: 106, digits: 0 },
    ],
  },
  {
    title: 'Общий анализ мочи',
    norms: [
      { name: 'Удельный вес', unit: '', lo: 1.01, hi: 1.025, digits: 3 },
      { name: 'pH', unit: '', lo: 5, hi: 7, digits: 1 },
      { name: 'Лейкоциты', unit: 'в п/зр', lo: 0, hi: 5, digits: 0 },
    ],
  },
];

const fmt = (n: number, digits: number) => n.toFixed(digits).replace('.', ',');

/** Three recent orders per clinic card: a blood count, biochemistry and a urine test, one or two values off range. */
export function labsFor(clinicId: string, clinicName: string, patientId: number, today: string): LabOrder[] {
  const rnd = seeded(patientId * 7919 + clinicId.length);
  return PANELS.map((p, i) => {
    const items = p.norms.map((n) => {
      // Mostly inside the range; about one value in eight is a little off, as in real life.
      const off = rnd() < 0.12;
      const span = n.hi - n.lo;
      const v = off ? (rnd() < 0.5 ? n.lo - span * (0.05 + rnd() * 0.15) : n.hi + span * (0.05 + rnd() * 0.2)) : n.lo + span * (0.15 + rnd() * 0.7);
      // The flag follows the number the patient sees, rounded, so «160» is never marked high.
      const value = Number(Math.max(0, v).toFixed(n.digits));
      return {
        name: n.name,
        value: fmt(value, n.digits),
        unit: n.unit,
        ref: `${fmt(n.lo, n.digits)}–${fmt(n.hi, n.digits)}`,
        flag: value < n.lo ? ('low' as const) : value > n.hi ? ('high' as const) : null,
      };
    });
    return { id: `lab-${clinicId}-${patientId}-${i}`, clinicId, clinicName, date: addDays(today, -(6 + i * 9 + Math.floor(rnd() * 4))), title: p.title, items, stub: true as const };
  });
}

/** The papers a clinic signs with a patient: the service contract and the consent to data processing. */
export function documentsFor(clinicId: string, clinicName: string, patientId: number, today: string): PatientDocument[] {
  const since = addDays(today, -120 - (patientId % 60));
  const [y] = since.split('-');
  return [
    {
      id: `doc-${clinicId}-${patientId}-contract`,
      clinicId,
      clinicName,
      date: since,
      kind: 'contract',
      title: 'Договор на оказание платных медицинских услуг',
      number: `${y}/${String(patientId).padStart(6, '0')}`,
      text: `${clinicName} оказывает пациенту медицинские услуги по прейскуранту клиники, пациент оплачивает их до начала приёма. Договор действует год и продлевается сам, если ни одна сторона не откажется.`,
      stub: true,
    },
    {
      id: `doc-${clinicId}-${patientId}-consent`,
      clinicId,
      clinicName,
      date: since,
      kind: 'consent',
      title: 'Согласие на сбор и обработку персональных данных',
      number: `${y}/${String(patientId).padStart(6, '0')}-ПД`,
      text: `Пациент разрешает ${clinicName} собирать и обрабатывать его персональные данные для оказания медицинской помощи, по Закону Республики Казахстан «О персональных данных и их защите». Согласие можно отозвать письменным заявлением в регистратуре.`,
      stub: true,
    },
  ];
}
