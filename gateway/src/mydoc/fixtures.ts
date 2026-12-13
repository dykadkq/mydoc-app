/**
 * Demo data for two fictional clinics. Every name, phone and IIN here is made up.
 * Appointment dates are relative to "today", so the demo always has past and upcoming visits.
 */

import type { RawBranch, RawCategory, RawPatient, RawService } from './api.ts';
import type { BranchContact } from '../service.ts';

export type StaffSeed = {
  id: number;
  fullname: string;
  username: string;
  position: string;
  branch_ids: number[];
  service_ids: number[];
  rating: number | null;
  reviews_count: number;
  /** Working weekdays, 0 = Sunday. */
  days: number[];
  from: string;
  to: string;
  /** Photo URL as MyDoc would send it. `demo://doctors/x.jpg` points at a picture bundled with the app. */
  photo?: string;
};

/** `workday` counts the master's working days from today: 0 = today or the next working day, -1 = previous one. */
export type JournalSeed = {
  patient_id: number;
  master_id: number;
  branch_id: number;
  service_ids: number[];
  workday: number;
  time: string;
  status: number;
  rec_status?: number;
};

/** `nextVisitWorkday`: the doctor recommended a repeat visit on that working day (relative to today). */
export type SeeingSeed = { journal: number; sections: [string, string][]; nextVisitWorkday?: number };

/**
 * Background patients filling the schedule, so the demo looks like a working clinic:
 * past days are mostly attended (some no-shows and cancellations), future days half booked.
 * `full` marks a doctor's working day that is booked out completely (to show the waiting list).
 */
export type TrafficSeed = {
  patients: RawPatient[];
  fill: number;
  daysBack: number;
  daysAhead: number;
  full?: { master_id: number; workday: number }[];
};

export type ClinicSeed = {
  branches: RawBranch[];
  categories: RawCategory[];
  services: RawService[];
  staff: StaffSeed[];
  patients: RawPatient[];
  journal: JournalSeed[];
  seeing: SeeingSeed[];
  traffic?: TrafficSeed;
};

const svc = (id: number, branch_id: number, cat_id: number, name: string, cost: number, duration: number): RawService => ({
  id,
  branch_id,
  cat_id,
  name,
  cost,
  duration,
  isonline: 1,
  status: 1,
  description: null,
});

const patient = (id: number, branch_id: number, fio: string, dob: string, sex: number, phone: string, iin: string): RawPatient => ({
  id,
  branch_id,
  fio,
  dob,
  sex,
  phone,
  iin,
  resident: 1,
  online_access: 1,
});

const SAMAL: ClinicSeed = {
  branches: [
    { id: 1, name: 'Самал на Абая', short_name: 'Абая' },
    { id: 2, name: 'Самал на Жамбыла', short_name: 'Жамбыла' },
  ],
  categories: [
    { id: 1, name: 'Терапия', branch_id: 1 },
    { id: 2, name: 'УЗИ-диагностика', branch_id: 1 },
    { id: 3, name: 'Кардиология', branch_id: 1 },
    { id: 4, name: 'Терапия', branch_id: 2 },
    { id: 5, name: 'УЗИ-диагностика', branch_id: 2 },
  ],
  services: [
    svc(101, 1, 1, 'Консультация терапевта', 7000, 30),
    svc(102, 1, 1, 'Повторный приём терапевта', 5000, 20),
    svc(201, 1, 2, 'УЗИ органов брюшной полости', 9000, 30),
    svc(202, 1, 2, 'УЗИ щитовидной железы', 6500, 20),
    svc(301, 1, 3, 'Консультация кардиолога', 9500, 30),
    svc(302, 1, 3, 'ЭКГ с расшифровкой', 4500, 15),
    svc(1101, 2, 4, 'Консультация терапевта', 6500, 30),
    svc(1201, 2, 5, 'УЗИ органов брюшной полости', 8500, 30),
  ],
  staff: [
    { id: 7, fullname: 'Ахметова Динара Сериковна', username: 'akhmetova', position: 'Врач-терапевт', branch_ids: [1, 2], service_ids: [101, 102, 1101], rating: 5, reviews_count: 34, days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00', photo: 'demo://doctors/akhmetova.jpg' },
    { id: 8, fullname: 'Ким Сергей Викторович', username: 'kim', position: 'Врач УЗИ-диагностики', branch_ids: [1, 2], service_ids: [201, 202, 1201], rating: 5, reviews_count: 21, days: [1, 2, 3, 4, 5, 6], from: '10:00', to: '18:00', photo: 'demo://doctors/kim.jpg' },
    { id: 9, fullname: 'Жумабаев Ерлан Маратович', username: 'zhumabaev', position: 'Врач-кардиолог', branch_ids: [1], service_ids: [301, 302], rating: 4, reviews_count: 9, days: [2, 4, 6], from: '09:00', to: '15:00', photo: 'demo://doctors/zhumabaev.jpg' },
    { id: 10, fullname: 'Мусина Лаура Аскаровна', username: 'musina', position: 'Врач УЗИ-диагностики', branch_ids: [2], service_ids: [1201], rating: null, reviews_count: 0, days: [1, 2, 4, 5, 6], from: '13:00', to: '19:00' },
  ],
  patients: [
    patient(123, 1, 'Серикова Алия Каиратовна', '1990-05-15', 0, '+7 700 000 00 01', '900515400017'),
    patient(124, 1, 'Оспанов Тимур Асланович', '1985-11-02', 1, '+7 700 000 00 03', '851102300024'),
    patient(126, 1, 'Бекова Жанна Ериковна', '1978-07-21', 0, '+7 700 000 00 05', '780721400051'),
    // Алия's mother, with her own phone: the family mode adds her by IIN and she confirms with a WhatsApp code.
    patient(127, 1, 'Серикова Гульнара Ахметовна', '1958-03-10', 0, '+7 700 000 00 11', '580310400078'),
  ],
  journal: [
    { patient_id: 123, master_id: 7, branch_id: 1, service_ids: [101], workday: -15, time: '10:00', status: 2 },
    { patient_id: 123, master_id: 8, branch_id: 1, service_ids: [201], workday: -7, time: '11:30', status: 2 },
    { patient_id: 124, master_id: 7, branch_id: 1, service_ids: [101], workday: -3, time: '16:00', status: 2 },
    { patient_id: 124, master_id: 7, branch_id: 1, service_ids: [102], workday: 0, time: '09:30', status: 4 },
    { patient_id: 123, master_id: 7, branch_id: 1, service_ids: [102], workday: 0, time: '11:00', status: 1 },
    { patient_id: 126, master_id: 7, branch_id: 1, service_ids: [101], workday: 0, time: '15:30', status: 5 },
    { patient_id: 126, master_id: 8, branch_id: 1, service_ids: [201], workday: 0, time: '12:00', status: 1 },
    { patient_id: 123, master_id: 9, branch_id: 1, service_ids: [301, 302], workday: 1, time: '10:00', status: 4 },
    { patient_id: 127, master_id: 9, branch_id: 1, service_ids: [301], workday: -20, time: '10:00', status: 2 },
  ],
  seeing: [
    {
      journal: 0,
      sections: [
        ['Жалобы', 'Слабость и быстрая утомляемость в течение месяца.'],
        ['Объективный статус', 'Состояние удовлетворительное. АД 118/76, пульс 72 уд/мин. Кожа бледная.'],
        ['Диагноз', 'Железодефицитная анемия лёгкой степени (D50.9)'],
        ['Назначения и рекомендации', 'Общий анализ крови, ферритин. Препараты железа 2 месяца. Контроль через 4 недели.'],
      ],
    },
    {
      journal: 1,
      sections: [
        ['Печень', 'Не увеличена, контуры ровные, эхогенность обычная.'],
        ['Желчный пузырь', 'Обычной формы, конкрементов нет.'],
        ['Заключение', 'Эхопризнаков патологии органов брюшной полости не выявлено.'],
        ['Назначения и рекомендации', 'Контрольное УЗИ через две недели, натощак.'],
      ],
      nextVisitWorkday: 9,
    },
    {
      journal: 2,
      sections: [
        ['Жалобы', 'Головные боли по утрам, иногда шум в ушах.'],
        ['Диагноз', 'Артериальная гипертензия 1 степени (I10)'],
        ['Назначения и рекомендации', 'Дневник АД 2 недели, ограничить соль. Консультация кардиолога.'],
      ],
    },
    {
      journal: 8,
      sections: [
        ['Жалобы', 'Одышка при подъёме на третий этаж, отёки голеней к вечеру.'],
        ['Диагноз', 'Хроническая сердечная недостаточность I стадии (I50.0)'],
        ['Назначения и рекомендации', 'ЭКГ и ЭхоКГ, контроль веса ежедневно. Повторный приём через месяц.'],
      ],
    },
  ],
  traffic: {
    fill: 0.6,
    daysBack: 12,
    daysAhead: 8,
    patients: [
      patient(300, 1, 'Абенова Сауле Маратовна', '1983-02-11', 0, '+7 700 000 20 30', '830211413008'),
      patient(301, 1, 'Ли Виктор Андреевич', '1975-08-30', 1, '+7 700 000 20 31', '750830313016'),
      patient(302, 1, 'Кусаинова Дана Ериковна', '1996-12-03', 0, '+7 700 000 20 32', '961203413023'),
      patient(303, 1, 'Иванов Павел Сергеевич', '1969-04-17', 1, '+7 700 000 20 33', '690417313030'),
      patient(304, 1, 'Жакупова Асель Нурлановна', '1991-06-25', 0, '+7 700 000 20 34', '910625413046'),
      patient(305, 1, 'Тен Марина Олеговна', '1987-10-09', 0, '+7 700 000 20 35', '871009413059'),
      patient(306, 1, 'Сагинтаев Нурлан Бекович', '1979-01-22', 1, '+7 700 000 20 36', '790122313068'),
      patient(307, 1, 'Омарова Камила Асхатовна', '2001-03-14', 0, '+7 700 000 20 37', '010314613077'),
      patient(308, 1, 'Ким Денис Игоревич', '1993-07-05', 1, '+7 700 000 20 38', '930705313088'),
      patient(309, 1, 'Мухамеджанова Айжан Саматовна', '1985-11-28', 0, '+7 700 000 20 39', '851128413093'),
      patient(310, 1, 'Петренко Игорь Васильевич', '1972-05-19', 1, '+7 700 000 21 40', '720519313102'),
      patient(311, 1, 'Есенова Гульмира Каировна', '1966-09-02', 0, '+7 700 000 21 41', '660902413117'),
    ],
  },
};

const BEREKE: ClinicSeed = {
  branches: [{ id: 1, name: 'Береке — Центральный', short_name: 'Центральный' }],
  categories: [
    { id: 1, name: 'Педиатрия', branch_id: 1 },
    { id: 2, name: 'Гинекология', branch_id: 1 },
    { id: 3, name: 'Справки', branch_id: 1 },
  ],
  services: [
    svc(501, 1, 1, 'Консультация педиатра', 6000, 30),
    svc(601, 1, 2, 'Консультация гинеколога', 8000, 30),
    svc(602, 1, 2, 'УЗИ органов малого таза', 8500, 30),
    svc(701, 1, 3, 'Медицинская справка 075/у', 5000, 20),
  ],
  staff: [
    { id: 21, fullname: 'Нурланова Айгерим Болатовна', username: 'nurlanova', position: 'Врач-педиатр', branch_ids: [1], service_ids: [501], rating: 5, reviews_count: 48, days: [1, 2, 3, 4, 5], from: '08:30', to: '14:00', photo: 'demo://doctors/nurlanova.jpg' },
    { id: 22, fullname: 'Петрова Ольга Николаевна', username: 'petrova', position: 'Врач акушер-гинеколог', branch_ids: [1], service_ids: [601, 602], rating: 5, reviews_count: 17, days: [1, 2, 3, 4, 5, 6], from: '10:00', to: '19:00', photo: 'demo://doctors/petrova.jpg' },
    { id: 23, fullname: 'Ахметова Динара Сериковна', username: 'akhmetova_b', position: 'Врач-терапевт', branch_ids: [1], service_ids: [701], rating: null, reviews_count: 0, days: [1, 3, 6], from: '10:00', to: '15:00', photo: 'demo://doctors/akhmetova.jpg' },
  ],
  patients: [
    patient(555, 1, 'Серикова Алия Каиратовна', '1990-05-15', 0, '+7 700 000 00 01', '900515400017'),
    patient(556, 1, 'Ахметова Динара Сериковна', '1988-03-12', 0, '+7 700 000 00 02', '880312400035'),
    // Aliya's daughter: the card carries her mother's number, as children's cards usually do.
    patient(557, 1, 'Серикова Айсулу Ерлановна', '2020-05-14', 0, '+7 700 000 00 01', '200514600013'),
    patient(558, 1, 'Жаксыбекова Мадина Ерлановна', '1979-08-21', 0, '+7 700 000 00 21', '790821410008'),
  ],
  journal: [
    { patient_id: 555, master_id: 22, branch_id: 1, service_ids: [601], workday: -10, time: '12:00', status: 2 },
    { patient_id: 555, master_id: 22, branch_id: 1, service_ids: [602], workday: 3, time: '16:30', status: 4 },
    { patient_id: 556, master_id: 22, branch_id: 1, service_ids: [601], workday: 1, time: '18:00', status: 1 },
    // Aliya saw this doctor here before; she is not booked in both clinics at once.
    { patient_id: 555, master_id: 23, branch_id: 1, service_ids: [701], workday: -2, time: '11:00', status: 2 },
    { patient_id: 557, master_id: 21, branch_id: 1, service_ids: [501], workday: -6, time: '09:30', status: 2 },
    // Last in the list: seeing entries point at visits by their index.
    // A real overlap to show on the doctor's day: when both clinics share it, Akhmetova sees Aliya in Samal at 11:00
    // and Madina here at 11:10, each card saying with what. The rehearsal works on later days and is not touched.
    { patient_id: 558, master_id: 23, branch_id: 1, service_ids: [701], workday: 0, time: '11:10', status: 1 },
  ],
  seeing: [
    {
      journal: 0,
      sections: [
        ['Жалобы', 'Жалоб нет, плановый осмотр.'],
        ['Заключение', 'Гинекологически здорова.'],
        ['Назначения и рекомендации', 'Плановый осмотр через 12 месяцев.'],
      ],
    },
    {
      journal: 4,
      sections: [
        ['Жалобы', 'Насморк и кашель три дня, температура до 37,5 °C.'],
        ['Заключение', 'ОРВИ, лёгкое течение.'],
        ['Назначения и рекомендации', 'Обильное тёплое питьё, промывание носа солевым раствором. Повторный осмотр, если температура поднимется выше 38 °C.'],
      ],
    },
  ],
  traffic: {
    fill: 0.55,
    daysBack: 12,
    daysAhead: 8,
    // Petrova's next working day is booked out: the waiting-list demo starts there.
    full: [{ master_id: 22, workday: 1 }],
    patients: [
      patient(600, 1, 'Нуртаева Мадина Ерлановна', '1990-04-12', 0, '+7 700 000 30 30', '900412416000'),
      patient(601, 1, 'Смирнова Елена Павловна', '1984-01-30', 0, '+7 700 000 30 31', '840130416014'),
      patient(602, 1, 'Байжанова Алина Маратовна', '1998-08-21', 0, '+7 700 000 30 32', '980821416029'),
      patient(603, 1, 'Ахметжанова Жанар Болатовна', '1988-12-07', 0, '+7 700 000 30 33', '881207416032'),
      patient(604, 1, 'Касымова Дильназ Ринатовна', '1995-03-03', 0, '+7 700 000 30 34', '950303416047'),
      patient(605, 1, 'Волкова Анна Дмитриевна', '1979-10-15', 0, '+7 700 000 30 35', '791015416050'),
      patient(606, 1, 'Серикбаева Томирис Асхатовна', '2016-05-10', 0, '+7 700 000 30 36', '160510616068'),
      patient(607, 1, 'Оспанов Алихан Тимурович', '2018-02-14', 1, '+7 700 000 30 37', '180214516078'),
      patient(608, 1, 'Ким Арина Сергеевна', '2019-09-09', 0, '+7 700 000 30 38', '190909616084'),
      patient(609, 1, 'Жумабек Айсулу Ериковна', '1992-06-01', 0, '+7 700 000 30 39', '920601416091'),
    ],
  },
};

export const DEMO_CLINICS: { id: string; name: string; seed: ClinicSeed }[] = [
  { id: 'samal', name: 'Клиника «Самал»', seed: SAMAL },
  { id: 'bereke', name: 'Медцентр «Береке»', seed: BEREKE },
];

/** Test logins for the demo clinics. Documented in README; they open fictional data only. */
export const DEMO_ACCOUNTS: {
  phone: string;
  role: 'patient' | 'doctor' | 'manager';
  password: string;
  name: string;
  label: string;
  links: Record<string, number>;
  /** Staff only. The .demo zone does not exist: these addresses are fictional. */
  email?: string;
}[] = [
  { phone: '77000000001', role: 'patient', password: 'demo2026', name: 'Серикова Алия Каиратовна', label: 'Алия — карточки в двух клиниках', links: {} },
  { phone: '77000000003', role: 'patient', password: 'demo2026', name: 'Оспанов Тимур Асланович', label: 'Тимур — одна клиника', links: {} },
  { phone: '77000000002', role: 'doctor', password: 'doctor2026', name: 'Ахметова Динара Сериковна', label: 'Терапевт — две клиники, ещё и пациент', links: { samal: 7, bereke: 23 }, email: 'akhmetova@mydoc.demo' },
  { phone: '77000000004', role: 'doctor', password: 'doctor2026', name: 'Ким Сергей Викторович', label: 'УЗИ-диагност, одна клиника', links: { samal: 8 }, email: 'kim@mydoc.demo' },
  { phone: '77000000009', role: 'manager', password: 'admin2026', name: 'Жунусова Айгерим Маратовна', label: 'Руководитель, «Самал» и «Береке»', links: { samal: 1, bereke: 1 }, email: 'admin@mydoc.demo' },
];

/**
 * Fictional addresses of the demo branches, on real Almaty streets so the map and the route buttons can be
 * shown. No clinic works there; the app marks them as demo. Phone numbers use the unassigned 000 range.
 */
export const DEMO_CONTACTS: Record<string, Record<number, BranchContact>> = {
  samal: {
    1: { address: 'Алматы, пр. Абая, 52', phone: '+77270000001', hours: 'Пн–Пт 8:00–20:00, Сб 9:00–15:00', lat: 43.2404, lon: 76.9289 },
    2: { address: 'Алматы, ул. Жамбыла, 114', phone: '+77270000002', hours: 'Пн–Сб 9:00–19:00', lat: 43.2474, lon: 76.933 },
  },
  bereke: {
    1: { address: 'Алматы, ул. Гоголя, 39', phone: '+77270000003', hours: 'Ежедневно 8:00–21:00', lat: 43.2585, lon: 76.9415 },
  },
};
