-- Gateway tables in the Supabase project. Applied as the migrations "gateway_tables",
-- "manager_role_and_waitlist", "staff_email_login" and "rate_limits_and_audit_log"
-- (this file is their combined result).
-- No medical data lives here: patient cards, visits and protocols stay in MyDoc.
-- Only the gateway (Edge Function `api`, secret key → service_role) reads and writes these tables:
-- RLS is on with no policies, and anon / authenticated have no privileges at all.

create table if not exists public.app_accounts (
  phone          text        not null check (phone ~ '^7[0-9]{10}$'),
  role           text        not null check (role in ('patient', 'doctor', 'manager')),
  password_hash  text,
  links          jsonb       not null default '{}'::jsonb,
  display_name   text,
  email          text        check (email is null or email = lower(email)),
  updated_at     timestamptz not null default now(),
  primary key (phone, role)
);
create unique index if not exists app_accounts_email_role on public.app_accounts (email, role) where email is not null;
comment on table public.app_accounts is 'MyDoc gateway logins: phone + role → password hash and, for doctors and clinic owners, the clinics they may open. No medical data.';

create table if not exists public.app_otp (
  phone       text        primary key check (phone ~ '^7[0-9]{10}$'),
  code_hash   text        not null,
  expires_at  timestamptz not null,
  attempts    integer     not null default 0 check (attempts >= 0)
);
comment on table public.app_otp is 'One-time WhatsApp login codes for doctors (hashed, 5 minutes).';

create table if not exists public.demo_state (
  clinic_id   text        primary key,
  state       jsonb       not null,
  version     integer     not null default 1 check (version >= 1),
  updated_at  timestamptz not null default now()
);
comment on table public.demo_state is 'State of the fictional demo clinics, shared by all gateway isolates (optimistic version check). Reset daily.';

create table if not exists public.waitlist (
  id           uuid        primary key default gen_random_uuid(),
  phone        text        not null check (phone ~ '^7[0-9]{10}$'),
  clinic_id    text        not null,
  branch_id    integer     not null,
  doctor_id    integer     not null,
  service_id   integer     not null,
  date         date        not null,
  created_at   timestamptz not null default now(),
  notified_at  timestamptz
);
comment on table public.waitlist is 'Patients waiting for a cancellation with a doctor on a given day. Booking intent only, no medical data.';
create unique index if not exists waitlist_request_key on public.waitlist (phone, clinic_id, doctor_id, service_id, date);
create index if not exists waitlist_clinic_date on public.waitlist (clinic_id, date);

-- Acquire all keys in one INSERT. No names, phones or appointment data are stored here.
create table if not exists public.booking_locks (
  key         text        primary key check (key ~ '^[0-9a-f]{64}$'),
  owner       uuid        not null,
  expires_at  timestamptz not null default now() + interval '2 minutes'
);
alter table public.booking_locks enable row level security;
revoke all on table public.booking_locks from anon, authenticated, public, service_role;
grant select, insert, delete on table public.booking_locks to service_role;

-- Sign-in limits shared by every gateway isolate. Keys are SHA-256 hashes: no phone numbers or e-mails here.
create table if not exists public.rate_limits (
  key         text        primary key check (key ~ '^[0-9a-f]{64}$'),
  count       integer     not null default 0 check (count >= 0),
  until       timestamptz,
  updated_at  timestamptz not null default now()
);
comment on table public.rate_limits is 'Failed sign-ins and WhatsApp code sends per hashed login: lockouts and resend throttling for all gateway isolates.';

-- Who did what with patient data. Append-only for the gateway.
create table if not exists public.audit_log (
  id           bigint      generated always as identity primary key,
  at           timestamptz not null default now(),
  action       text        not null,
  actor_role   text        not null,
  actor_phone  text        not null,
  actor_name   text        not null default '',
  clinic_id    text,
  patient_id   integer,
  details      jsonb       not null default '{}'::jsonb
);
comment on table public.audit_log is 'Audit log: sign-ins, opened patient cards, saved protocols, bookings, moves and cancellations. Rows are never changed.';
create index if not exists audit_log_clinic_at on public.audit_log (clinic_id, at desc);

create table if not exists public.reviews (
  clinic_id      text        not null,
  appointment_id integer     not null,
  doctor_id      integer     not null,
  doctor_name    text        not null default '',
  rating         smallint    not null check (rating between 1 and 5),
  tags           text[]      not null default '{}' check (cardinality(tags) <= 5),
  comment        text        not null default '' check (char_length(comment) <= 500),
  author_hash    text        not null,
  created_at     timestamptz not null default now(),
  primary key (clinic_id, appointment_id)
);
comment on table public.reviews is 'Patients'' ratings of visits that took place. No names or phones: the author is a salted hash. One per visit; rating again replaces it.';
create index if not exists reviews_clinic_time on public.reviews (clinic_id, created_at desc);

create table if not exists public.clinic_news (
  id          bigint      generated always as identity primary key,
  clinic_id   text        not null,
  title       text        not null check (char_length(title) between 3 and 120),
  body        text        not null default '' check (char_length(body) <= 1000),
  author_name text        not null default '',
  created_at  timestamptz not null default now()
);
comment on table public.clinic_news is 'Short notes of a clinic owner for the clinic''s patients (hours, new doctors, offers). No patient data.';
create index if not exists clinic_news_clinic_time on public.clinic_news (clinic_id, created_at desc);

create table if not exists public.guardians (
  id           bigint      generated always as identity primary key,
  clinic_id    text        not null,
  child_id     integer     not null,
  child_name   text        not null,
  child_age    integer,
  parent_phone text        not null check (parent_phone ~ '^7[0-9]{10}$'),
  parent_name  text        not null default '',
  status       text        not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  requested_at timestamptz not null default now(),
  decided_at   timestamptz,
  decided_by   text,
  unique (clinic_id, child_id, parent_phone)
);
comment on table public.guardians is 'Parents asking to see a child''s records; the clinic owner confirms after the front desk checks the documents.';
create index if not exists guardians_clinic_time on public.guardians (clinic_id, requested_at desc);

create table if not exists public.chat_messages (
  id          bigint      generated always as identity primary key,
  thread_id   text        not null check (thread_id ~ '^(c\.[A-Za-z0-9_-]+\.[0-9]+|d\.[A-Za-z0-9_-]+\.[0-9]+\.[0-9]+)$'),
  clinic_id   text        not null,
  patient_id  bigint      not null,
  doctor_id   bigint,
  author_role text        not null check (author_role in ('patient', 'doctor', 'manager')),
  author_name text        not null default '',
  body        text        not null check (char_length(body) between 1 and 2000),
  created_at  timestamptz not null default now()
);
comment on table public.chat_messages is 'Chats of a patient with the clinic''s concierge (doctor_id is null) or with a doctor they have a visit with. MyDoc has no chat methods; only the gateway reads and writes here.';
create index if not exists chat_messages_thread on public.chat_messages (thread_id, id);
create index if not exists chat_messages_clinic_doctor on public.chat_messages (clinic_id, doctor_id, id desc);

create table if not exists public.protocols (
  id            bigint      generated always as identity primary key,
  clinic_id     text        not null,
  branch_id     bigint      not null,
  patient_id    bigint      not null,
  doctor_id     bigint      not null,
  journal_id    bigint      not null,
  journal_token text,
  template_id   text        not null,
  details       jsonb       not null check (jsonb_typeof(details) = 'array'),
  created_at    timestamptz not null default now()
);
comment on table public.protocols is 'Protocols doctors filled in the app for live clinics while MyDoc cannot store them (POST /patientseeing answers 501, checked 2026-12-12). Shown to the patient and the doctor next to MyDoc''s records; only the gateway reads and adds here.';
create index if not exists protocols_patient on public.protocols (clinic_id, patient_id, id desc);

create table if not exists public.outages (
  id           bigint      generated always as identity primary key,
  clinic_id    text        not null,
  branch_id    bigint      not null,
  equipment    text        not null check (char_length(equipment) between 3 and 80),
  service_ids  bigint[]    not null check (cardinality(service_ids) between 1 and 200),
  date_from    date        not null,
  date_to      date        not null check (date_to >= date_from),
  reason       text        not null default '' check (char_length(reason) <= 300),
  author_name  text        not null default '',
  affected     integer     not null default 0,
  notified     integer     not null default 0,
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz
);
comment on table public.outages is 'Broken equipment per branch (MyDoc has no equipment, so a machine is a set of services). Patients booked on it in the window are told; new bookings on those services and days are refused until resolved_at is set. No patient data here.';
create index if not exists outages_open on public.outages (clinic_id, date_to) where resolved_at is null;

create table if not exists public.patient_profiles (
  phone       text        primary key check (phone ~ '^7[0-9]{10}$'),
  fio         text        not null check (char_length(fio) between 3 and 100),
  birth_date  date        not null,
  sex         smallint    not null check (sex in (0, 1)),
  iin         text        check (iin ~ '^[0-9]{12}$'),
  consent_at  timestamptz not null,
  created_at  timestamptz not null default now()
);
comment on table public.patient_profiles is 'People who registered in the app with a phone and a WhatsApp code but have no card in any clinic yet. The first booking opens the card in MyDoc from this profile; after that the clinic card wins. Personal data: only the gateway reads and writes here.';

create table if not exists public.family_members (
  id            bigint      generated always as identity primary key,
  owner_phone   text        not null check (owner_phone ~ '^7[0-9]{10}$'),
  member_iin    text        not null check (member_iin ~ '^[0-9]{12}$'),
  member_name   text        not null,
  birth_date    date,
  sex           smallint,
  relation      text        not null check (relation in ('child', 'parent', 'spouse', 'grandparent', 'other')),
  cards         jsonb       not null check (jsonb_typeof(cards) = 'array'),
  member_phone  text,
  status        text        not null check (status in ('code', 'clinic', 'confirmed')),
  code_hash     text,
  code_expires  bigint,
  attempts      integer     not null default 0,
  created_at    timestamptz not null default now(),
  confirmed_at  timestamptz,
  unique (owner_phone, member_iin)
);
comment on table public.family_members is 'Family mode: relatives a patient added by IIN. Records open only with the relative''s WhatsApp-code consent (status confirmed) or the clinic''s confirmation (status clinic, decided in guardians). Only the gateway reads and writes here.';

alter table public.app_accounts enable row level security;
alter table public.app_otp      enable row level security;
alter table public.demo_state   enable row level security;
alter table public.waitlist     enable row level security;
alter table public.rate_limits  enable row level security;
alter table public.audit_log    enable row level security;
alter table public.reviews      enable row level security;
alter table public.clinic_news  enable row level security;
alter table public.guardians    enable row level security;
alter table public.chat_messages enable row level security;
alter table public.protocols    enable row level security;
alter table public.outages      enable row level security;
alter table public.patient_profiles enable row level security;
alter table public.family_members enable row level security;

revoke all on table public.app_accounts, public.app_otp, public.demo_state, public.waitlist from anon, authenticated, public;
grant select, insert, update, delete on table public.app_accounts, public.app_otp, public.demo_state, public.waitlist to service_role;

revoke all on table public.rate_limits, public.audit_log from anon, authenticated, public;
grant select, insert, update, delete on table public.rate_limits to service_role;
-- The gateway may only add to the audit log and read it.
revoke all on table public.audit_log from service_role;
grant select, insert on table public.audit_log to service_role;

revoke all on table public.reviews from anon, authenticated, public;
grant select, insert, update on table public.reviews to service_role;

revoke all on table public.clinic_news from anon, authenticated, public;
grant select, insert, delete on table public.clinic_news to service_role;

revoke all on table public.guardians from anon, authenticated, public;
grant select, insert, update on table public.guardians to service_role;

revoke all on table public.chat_messages from anon, authenticated, public;
-- Messages are added and read; the gateway never edits or deletes them. Supabase's default privileges
-- give service_role everything on a new table, so take that back first, as for the audit log.
revoke all on table public.chat_messages from service_role;
grant select, insert on table public.chat_messages to service_role;

revoke all on table public.protocols from anon, authenticated, public;
-- Protocols are added and read, never edited or deleted here, like the chats and the audit log.
revoke all on table public.protocols from service_role;
grant select, insert on table public.protocols to service_role;

revoke all on table public.outages from anon, authenticated, public;
-- An outage is announced and later closed; closing touches only resolved_at.
revoke all on table public.outages from service_role;
grant select, insert on table public.outages to service_role;
grant update (resolved_at) on table public.outages to service_role;

revoke all on table public.patient_profiles from anon, authenticated, public;
-- A profile is created and corrected by its owner through the gateway; it is never deleted from here.
revoke all on table public.patient_profiles from service_role;
grant select, insert, update on table public.patient_profiles to service_role;

revoke all on table public.family_members from anon, authenticated, public;
-- A patient adds, confirms and removes relatives; nothing else changes here.
revoke all on table public.family_members from service_role;
grant select, insert, update, delete on table public.family_members to service_role;

-- Operational queue only. The journal stays in MyDoc. Old days can be removed after the shift.
create table if not exists public.visit_queue (
  scope text not null,
  slot text not null,
  day date not null,
  state text not null check (state in ('settings', 'here', 'called', 'skipped', 'done')),
  delay integer not null default 0 check (delay between 0 and 120),
  room text not null default '' check (char_length(room) <= 12),
  primary key (scope, slot)
);
-- 1.5: «Пригласить в кабинет» (called) and «Не подошёл» (skipped). For a table created before, swap the check.
alter table public.visit_queue drop constraint if exists visit_queue_state_check;
alter table public.visit_queue add constraint visit_queue_state_check check (state in ('settings', 'here', 'called', 'skipped', 'done'));

create table if not exists public.screening_invites (
  id           bigint      generated always as identity primary key,
  from_phone   text        not null check (from_phone ~ '^7[0-9]{10}$'),
  from_name    text        not null check (char_length(from_name) <= 100),
  to_phone     text        not null check (to_phone ~ '^7[0-9]{10}$'),
  rec_key      text        not null check (char_length(rec_key) <= 100),
  tests        jsonb       not null check (jsonb_typeof(tests) = 'array'),
  search       text        not null default '' check (char_length(search) <= 40),
  reason       text        check (char_length(reason) <= 120),
  created_at   timestamptz not null default now(),
  dismissed_at timestamptz,
  unique (from_phone, to_phone, rec_key)
);
comment on table public.screening_invites is 'Family screening: a patient recommends tests to relatives who consented in family mode. Holds the tests and, only with the patient''s consent, a short reason; never the diagnosis. Only the gateway reads and writes here.';
alter table public.screening_invites enable row level security;
revoke all on table public.screening_invites from anon, authenticated, public;
revoke all on table public.screening_invites from service_role;
grant select, insert, update on table public.screening_invites to service_role;

alter table public.visit_queue enable row level security;
revoke all on table public.visit_queue from anon, authenticated, public;
grant select, insert, update, delete on table public.visit_queue to service_role;

-- MyDoc answers shared by gateway workers. A cloud worker lives for seconds and MyDoc takes one request in 2 s, so
-- without this every screen started cold. Values are sealed with AES-GCM by the gateway; the request URL is kept only
-- as a keyed hash. Nothing here is readable without the gateway secret.
create table if not exists public.mydoc_cache (
  scope        text        not null check (char_length(scope) <= 64),
  url_hash     text        not null check (url_hash ~ '^[0-9a-f]{64}$'),
  path         text        not null check (path ~ '^/[a-z]+$'),
  value        text        not null,
  fresh_until  bigint      not null,
  stale_until  bigint      not null,
  updated_at   timestamptz not null default now(),
  primary key (scope, url_hash)
);
create index if not exists mydoc_cache_scope_path on public.mydoc_cache (scope, path);
comment on table public.mydoc_cache is 'Sealed MyDoc API answers shared by gateway workers (AES-GCM, key from the gateway secret). Only the gateway reads and writes here.';
alter table public.mydoc_cache enable row level security;
revoke all on table public.mydoc_cache from anon, authenticated, public;
revoke all on table public.mydoc_cache from service_role;
grant select, insert, update, delete on table public.mydoc_cache to service_role;
