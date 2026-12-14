/**
 * Raw shapes of MyDoc REST API v1.1 (https://api.my-doc.kz/) and the client contract.
 * Field names stay exactly as the API sends them; mapping to app DTOs happens in service.ts.
 */

export type RawBranch = { id: number; name: string; short_name?: string | null; director?: string | null; bin?: string | null };

export type RawPatient = {
  id: number;
  branch_id: number;
  fio: string;
  dob: string | null;
  sex: number | null;
  phone: string | null;
  iin: string | null;
  resident?: number;
  online_access?: number;
  last_update_time?: string;
};

export type RawService = {
  id: number;
  branch_id: number;
  cat_id: number;
  name: string;
  cost: string | number;
  duration: number;
  description?: string | null;
  isonline?: number;
  status?: number;
};

export type RawCategory = { id: number; name: string; branch_id: number };

export type RawBookingService = {
  id: number;
  cat_id: number;
  branch_id: number;
  name: string;
  cost: number;
  minCost: number;
  maxCost: number;
  duration: number; // seconds
  isonline: number;
  status: number;
  slots_count: number;
  max_window: number;
  first_date: string | null;
};

export type RawBookingServices = { categories: RawCategory[]; services: RawBookingService[] };

export type RawStaff = {
  id: number;
  fullname: string;
  position: string | null;
  photo: string | null;
  reviews_count: number;
  rating: number | null;
  duration: number | null;
  cost: number | null;
  sort: string | null;
};

export type RawSlot = { from: number; to: number; from_time: string; to_time: string };

export type RawAvailability = {
  date: string | null;
  date_ts: number | null;
  master_id: number;
  service_ids: number[];
  min_duration: number | null;
  slots: RawSlot[];
  available_dates: string[];
};

export type RawJournalDetail = {
  detail_id: number;
  service_id: number;
  cost: number;
  serv_cost?: number;
  duration: number;
  detail_status: number;
};

/** status: 1 waiting, 2 arrived, 3 no-show, 4 confirmed, 5 prepaid. rec_status: 1 active, 0 deleted. */
export type RawJournal = {
  id: number;
  patient_id: number;
  dateadd?: number;
  day: number;
  timefrom: number;
  timeto: number;
  comment?: string | null;
  master_id: number;
  status: number;
  rec_status: number;
  token?: string | null;
  branch_id: number;
  last_update_time?: string;
  details: RawJournalDetail[];
};

export type RawSeeingDetail = { detail_id: number; group_num: number; group_name: string; data: string | null };

export type RawSeeing = {
  id: number;
  patient_id: number;
  user_id: number;
  create_date: number;
  status: number;
  token?: string | null;
  branch_id: number;
  last_update_time?: string;
  details: RawSeeingDetail[];
  /** Not from MyDoc: a protocol the gateway keeps because MyDoc cannot store it yet (see protocols.ts). */
  keptInApp?: boolean;
};

export type RawUser = { id: number; fullname: string; username?: string | null };

export type RawWorktime = {
  id: number;
  branch_id: number;
  day: number;
  /** The doctor the shift belongs to. */
  doc_id: number;
  time_from: number;
  time_to: number;
  /** Who entered the shift: in the live clinic the administrator, not the doctor. */
  user_id: number;
  is_staff?: number;
};

export type RawCountry = { id: number; name: string; prefix: string; code: string; mask: string };
export type RawSource = { id: number; name: string };

export type NewPatientFields = {
  cl_name: string;
  cl_dob: string; // dd.mm.YYYY
  cl_sex: string; // '0' | '1'
  cl_phone: string; // digits with country prefix
  cl_resident: number;
  cl_iin?: string;
  cl_passport?: string;
  cl_need_update?: number;
};

export type CreateAppointmentBody = {
  branch_id: number;
  master_id: number;
  service_ids: string; // CSV
  day: string; // YYYY-MM-DD
  time_from: string; // HH:MM
  country_id: number;
  source?: number; // id from /patientsources; left out when the clinic lists none
  cl_id?: number;
} & Partial<NewPatientFields>;

export type RawCreatedAppointment = {
  id: number;
  token?: string;
  day: string;
  time_from: string;
  time_to: string;
  master_id: number;
  patient_id: number;
  is_new_patient: boolean;
  total_cost: number;
  duration: number;
};

export type MoveAppointmentBody = { day: string; time_from: string; master_id: number; service_ids: string };

export type RawMovedAppointment = {
  id: number;
  day: string;
  time_from: string;
  time_to: string;
  master_id: number;
  patient_id: number;
  duration: number;
  total_cost: number;
  updated_at?: string;
};

export type RawCancelled = { id: number; status: number; comment?: string | null; cancelled_at: string };

/**
 * Saving a filled protocol. NOT part of MyDoc API v1.1: the real client answers 501
 * until MyDoc confirms the method. The demo client stores it as a patient-seeing record.
 */
export type SaveProtocolBody = {
  branch_id: number;
  patient_id: number;
  user_id: number;
  journal_id: number;
  journal_token: string | null;
  template_id: string;
  details: { group_num: number; group_name: string; data: string }[];
};

export class MyDocError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface MyDocApi {
  readonly mode: 'live' | 'demo';
  branches(): Promise<RawBranch[]>;
  patients(q: { id?: number; phone?: string; iin?: string; fio?: string; branch_id?: number }, fresh?: boolean): Promise<RawPatient[]>;
  services(q: { branch_id?: number; id?: number }): Promise<RawService[]>;
  bookingServices(q: { branch_id: number; staff_id?: number }): Promise<RawBookingServices>;
  bookingStaff(q: { branch_id: number; service_ids?: string }): Promise<RawStaff[]>;
  availability(q: { branch_id: number; service_ids: string; staff_id: number; datetime?: string }, fresh?: boolean): Promise<RawAvailability>;
  createAppointment(body: CreateAppointmentBody): Promise<RawCreatedAppointment>;
  cancelAppointment(id: number, q: { branch_id?: number; comment?: string }): Promise<RawCancelled>;
  moveAppointment(id: number, body: MoveAppointmentBody): Promise<RawMovedAppointment>;
  journal(q: { id?: number; patient_id?: number; master_id?: number; branch_id?: number; day?: string; rec_status?: number }, fresh?: boolean): Promise<RawJournal[]>;
  patientSeeing(q: { id?: number; patient_id?: number; user_id?: number; branch_id?: number }): Promise<RawSeeing[]>;
  users(q: { id?: number; branch_id?: number }, fresh?: boolean): Promise<RawUser[]>;
  worktime(q: { branch_id?: number; doc_id?: number; day?: number }): Promise<RawWorktime[]>;
  countries(): Promise<RawCountry[]>;
  patientSources(): Promise<RawSource[]>;
  saveProtocol(body: SaveProtocolBody): Promise<{ id: number }>;
}
