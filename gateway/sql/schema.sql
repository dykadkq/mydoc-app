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

alter table public.app_accounts enable row level security;
alter table public.app_otp      enable row level security;
alter table public.demo_state   enable row level security;
alter table public.waitlist     enable row level security;
alter table public.rate_limits  enable row level security;
alter table public.audit_log    enable row level security;

revoke all on table public.app_accounts, public.app_otp, public.demo_state, public.waitlist from anon, authenticated, public;
grant select, insert, update, delete on table public.app_accounts, public.app_otp, public.demo_state, public.waitlist to service_role;

revoke all on table public.rate_limits, public.audit_log from anon, authenticated, public;
grant select, insert, update, delete on table public.rate_limits to service_role;
-- The gateway may only add to the audit log and read it.
revoke all on table public.audit_log from service_role;
grant select, insert on table public.audit_log to service_role;
