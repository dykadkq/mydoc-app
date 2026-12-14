/** Shapes of the gateway's JSON (camelCase). Mirrors gateway/src/service.ts. */

/** `guest`: came in with «Войти» and no account. Sees the clinics and doctors, nothing personal. */
export type Role = 'patient' | 'doctor' | 'manager' | 'guest';

export type ClinicRef = { id: string; name: string; mode?: 'live' | 'demo'; hasCard?: boolean };

export type SessionDto = {
  token: string;
  expiresAt: string;
  role: Role;
  name: string;
  clinics: ClinicRef[];
  /** Set by the app, not the gateway: entered with a test account from the first screen, without a password. */
  guest?: boolean;
};

export type DemoAccount = { role: Role; phone: string; password: string; label: string; email?: string };

export type Meta = { demo: boolean; delivery: string; clinics: ClinicRef[]; demoAccounts: DemoAccount[] };

export type Me = { role: Role; name: string; phone: string; clinics: ClinicRef[]; canSwitchToPatient: boolean; canSwitchToStaff?: 'doctor' | 'manager' | null };

export type Branch = {
  id: number;
  name: string;
  shortName?: string | null;
  demo?: boolean;
  address?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  hours?: string | null;
  lat?: number | null;
  lon?: number | null;
};

export type Service = {
  id: number;
  name: string;
  categoryId?: number;
  categoryName: string;
  price: number;
  priceFrom?: number;
  priceTo?: number;
  durationMin: number;
  firstDate?: string | null;
};

export type Doctor = {
  id: number;
  name: string;
  position: string;
  photo?: string | null;
  rating?: number | null;
  reviewsCount?: number;
  price?: number | null;
  durationMin?: number | null;
};

export type Slots = { date: string | null; durationMin: number; times: string[]; full: boolean; availableDates: string[] };

export type ApptService = { id: number; name: string; price: number };

export type Appointment = {
  id: number;
  clinicId: string;
  clinicName: string;
  branchId: number;
  branchName: string;
  date: string;
  timeFrom: string;
  timeTo: string;
  doctorId: number;
  doctorName: string;
  doctorPhoto?: string | null;
  services: ApptService[];
  total: number;
  status: string;
  statusLabel: string;
  isPast: boolean;
  queuePreview?: boolean;
  delayMinutes?: number;
  canChange: boolean;
  patient?: { id: number; fio: string; age: number | null };
  review?: { rating: number; tags: string[]; comment: string } | null;
  canReview?: boolean;
  /** The machine this visit needs is broken on that day (the clinic marked an outage). */
  outage?: { equipment: string; reason: string; dateTo: string; phone: string | null } | null;
};

export type BookResult = { appointment: Appointment; session: SessionDto | null };

export type BookingOverlap = {
  reason: 'patient' | 'travel' | 'doctor';
  clinicName?: string;
  from?: string;
  to?: string;
  alternatives: { date: string; time: string }[];
};

/** «Обследование для семьи»: one of the patient's own diagnoses that concerns relatives too. */
export type ScreeningRec = {
  key: string;
  title: string;
  reason: string;
  who: 'contacts' | 'blood' | 'family';
  tests: string[];
  search: string;
  clinicName: string;
  date: string;
  doctorName: string;
  diagnosis: string | null;
  sentTo: { name: string; at: string }[];
};
export type ScreeningList = { recommendations: ScreeningRec[]; relatives: { id: number; name: string; relation: string }[] };
/** A recommendation a relative sent to this patient: tests and, if allowed, a short reason; never the diagnosis. */
export type ScreeningInvite = { id: number; fromName: string; tests: string[]; reason: string | null; search: string; date: string };

export type Visit = {
  id: number;
  clinicId: string;
  clinicName: string;
  demo?: boolean;
  branchName: string;
  date: string;
  doctorName: string;
  appointmentId: number | null;
  services: string[];
  sections: { title: string; text: string }[];
  /** Kept in the app, not yet in MyDoc: its API cannot store protocols (POST /patientseeing answers 501). */
  inApp?: boolean;
};

export type FollowUp = {
  id: string;
  clinicId: string;
  clinicName: string;
  branchId: number;
  branchName: string;
  doctorId: number;
  doctorName: string;
  doctorPosition: string;
  doctorPhoto?: string | null;
  serviceId: number;
  serviceName: string;
  price: number;
  durationMin: number;
  visitDate: string;
  recommendedDate: string;
  overdue: boolean;
  slotDate: string;
  times: string[];
};

export type WaitEntry = {
  id: string;
  clinicId: string;
  clinicName: string;
  branchId: number;
  doctorId: number;
  doctorName: string;
  doctorPosition: string;
  doctorPhoto?: string | null;
  serviceId: number;
  serviceName: string;
  price?: number | null;
  durationMin?: number | null;
  date: string;
  status: 'waiting' | 'offered';
  times: string[];
};

export type Relation = 'child' | 'parent' | 'spouse' | 'grandparent' | 'other';

/**
 * Someone in the patient's family: a child found by the patient's phone (`kind: 'phone'`) or a relative added by IIN
 * (`kind: 'added'`, `memberId` set). `code`: waiting for the relative's WhatsApp consent code.
 */
export type Child = {
  clinicId: string;
  clinicName: string;
  id: number;
  name: string;
  age: number | null;
  access: 'none' | 'pending' | 'code' | 'confirmed' | 'rejected';
  kind?: 'phone' | 'added';
  relation?: Relation;
  memberId?: number | null;
};

/** Before adding by IIN: initials, age and how the consent will be asked. */
export type FamilyLookup = { name: string; age: number | null; minor: boolean; clinics: string[]; phone: string | null; consent: 'code' | 'own_phone' | 'clinic' };

/** `demo`: a fictional post of a demo clinic; it cannot be deleted. */
export type NewsItem = { id: string; clinicId: string; clinicName: string; title: string; body: string; date: string; demo?: boolean };

/** Review tags the gateway accepts, with their labels. */
export const GOOD_TAGS = ['attentive', 'explained', 'on_time', 'clean', 'polite_staff'] as const;
export const BAD_TAGS = ['long_wait', 'rushed', 'unclear', 'rude'] as const;
export const TAG_LABELS: Record<string, string> = {
  attentive: 'Внимательный врач',
  explained: 'Понятно объяснили',
  on_time: 'Приняли вовремя',
  clean: 'Чисто и уютно',
  polite_staff: 'Вежливый персонал',
  long_wait: 'Долгое ожидание',
  rushed: 'Слишком быстрый приём',
  unclear: 'Остались вопросы',
  rude: 'Невежливо',
};

// ---------- doctor ----------

export type DoctorClinic = { id: string; name: string; mode: string; branches: Branch[] };

export type Schedule = { date: string; workHours: { from: string; to: string }[]; appointments: Appointment[] };

export type ActiveDate = { date: string; count: number };
export type ActiveDatesResponse = { dates: ActiveDate[] };

export type DoctorPatientItem = {
  id: number;
  fio: string;
  age: number | null;
  phone: string | null;
  iin: string | null;
  visitCount: number;
  cancelledCount: number;
  lastDate: string;
  lastTime: string;
  lastBranchName: string;
  lastServices: string[];
};

export type DoctorPatientsResponse = {
  patients: DoctorPatientItem[];
  total: number;
  offset: number;
  truncated: boolean;
  dates: ActiveDate[];
};

export type PatientInfo = { id: number; fio: string; dob?: string | null; age?: number | null; sex?: string | null; phone?: string | null; iin?: string | null };

export type PatientCard = { patient: PatientInfo; appointments: Appointment[]; visits: Visit[]; labs?: LabOrder[] };

export type TemplateField = { id: string; label: string; type: 'text' | 'multiline' | 'number' | 'select' | 'date' | string; required?: boolean; options?: string[]; unit?: string; hint?: string };

export type ProtocolTemplate = { id: string; name: string; kind: string; groups: { num: number; name: string; fields: TemplateField[] }[] };

// ---------- clinic owner ----------

export type ManagerClinic = { id: string; name: string; mode: string; branches: Branch[] };

export type DoctorLoad = {
  id: number;
  name: string;
  position: string;
  photo?: string | null;
  workMin: number;
  bookedMin: number;
  freeMin: number;
  visits: number;
  revenue: number;
  load: number;
};

export type DayPulse = {
  date: string;
  isToday: boolean;
  load: number;
  freeMin: number;
  extraVisits: number;
  nextFree: { doctorName: string; time: string } | null;
  revenueExpected: number;
  counts: Record<string, number>;
  doctors: DoctorLoad[];
  waitlist: number;
};

export type WeekPulse = {
  from: string;
  to: string;
  days: { date: string; visits: number; done: number; noShows: number; cancelled: number; revenue: number }[];
  totals: { visits: number; done: number; noShows: number; cancelled: number; revenue: number; noShowRate: number; avgCheck: number };
  topServices: { name: string; count: number; revenue: number }[];
  topDoctors: { id: number; name: string; position?: string; photo?: string | null; visits: number; revenue: number }[];
  tips: string[];
};

export type AuditItem = { action: string; time: string; title: string; actor: string; actorRole: string; patientId?: number | null };

export type ReviewSummary = {
  days: number;
  count: number;
  average: number | null;
  stars: number[];
  tags: { tag: string; count: number }[];
  doctors: { name: string; average: number; count: number }[];
  latest: { rating: number; comment: string; doctorName: string; date: string }[];
};

export type GuardianRequest = { id: number; childName: string; childAge?: number | null; parentName: string; parentPhone: string; status: string; requestedAt: string };

// ---------- chats ----------

export type ChatKind = 'concierge' | 'doctor';

export type ChatThread = {
  id: string;
  clinicId: string;
  clinicName: string;
  kind: ChatKind;
  /** Who is on the other side: the clinic's concierge, a doctor or a patient. */
  title: string;
  subtitle: string;
  photo?: string | null;
  patientId: number;
  doctorId: number | null;
  last: ChatMessage | null;
  unread: number;
};

export type ChatMessage = { id: number; threadId: string; author: Role | 'system'; authorName: string; text: string; createdAt: string; mine: boolean };

/** MyDoc API v1.1 has no lab or document methods: the gateway answers from stubs, marked `stub: true`. */
export type LabItem = { name: string; value: string; unit: string; ref: string; flag: 'low' | 'high' | null };
export type LabOrder = { id: string; clinicId: string; clinicName: string; date: string; title: string; items: LabItem[]; stub: boolean };
export type PatientDocument = { id: string; clinicId: string; clinicName: string; date: string; kind: 'contract' | 'consent'; title: string; number: string; text: string; stub: boolean };
