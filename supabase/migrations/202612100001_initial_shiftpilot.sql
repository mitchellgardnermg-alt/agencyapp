create extension if not exists pgcrypto;
create schema if not exists private;

create table public.agencies (
  id bigint generated always as identity primary key,
  name text not null,
  slug text not null unique,
  timezone text not null default 'Europe/London',
  currency text not null default 'GBP' check (currency ~ '^[A-Z]{3}$'),
  vat_rate numeric(5,2) not null default 20 check (vat_rate between 0 and 100),
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  phone text,
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.agency_memberships (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner','admin','scheduler','finance','worker','client')),
  status text not null default 'active' check (status in ('invited','active','suspended','inactive')),
  client_id bigint,
  worker_id bigint,
  created_at timestamptz not null default now(),
  unique (agency_id, user_id)
);

create table public.job_roles (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  name text not null,
  description text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (agency_id, name)
);

create table public.workers (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  profile_id uuid unique references public.profiles(id) on delete set null,
  employee_number text,
  status text not null default 'onboarding' check (status in ('active','inactive','onboarding','suspended')),
  address jsonb not null default '{}'::jsonb,
  preferred_locations text[] not null default '{}',
  max_travel_miles numeric(6,2) check (max_travel_miles >= 0),
  emergency_contact jsonb not null default '{}'::jsonb,
  employment_type text not null default 'worker',
  right_to_work_status text not null default 'pending' check (right_to_work_status in ('pending','verified','expired','rejected')),
  reliability_score numeric(5,2) not null default 100 check (reliability_score between 0 and 100),
  internal_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agency_id, employee_number)
);

alter table public.agency_memberships add constraint agency_memberships_worker_id_fkey foreign key (worker_id) references public.workers(id) on delete set null;

create table public.worker_roles (
  agency_id bigint not null references public.agencies(id) on delete cascade,
  worker_id bigint not null references public.workers(id) on delete cascade,
  job_role_id bigint not null references public.job_roles(id) on delete cascade,
  pay_rate numeric(10,2) not null check (pay_rate >= 0),
  primary key (worker_id, job_role_id)
);

create table public.worker_documents (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  worker_id bigint not null references public.workers(id) on delete cascade,
  document_type text not null,
  storage_path text not null,
  status text not null default 'pending' check (status in ('pending','verified','rejected','expired')),
  issued_on date,
  expires_on date,
  verified_by uuid references public.profiles(id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.clients (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  company_name text not null,
  logo_path text,
  main_contact_name text,
  phone text,
  email text,
  billing_address jsonb not null default '{}'::jsonb,
  payment_terms_days integer not null default 30 check (payment_terms_days between 0 and 365),
  status text not null default 'active' check (status in ('lead','active','on_hold','inactive')),
  internal_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agency_id, company_name)
);

alter table public.agency_memberships add constraint agency_memberships_client_id_fkey foreign key (client_id) references public.clients(id) on delete set null;

create table public.venues (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  client_id bigint not null references public.clients(id) on delete cascade,
  name text not null,
  address jsonb not null default '{}'::jsonb,
  contact_name text,
  contact_phone text,
  uniform_requirements text,
  access_instructions text,
  reporting_point text,
  latitude numeric(9,6),
  longitude numeric(9,6),
  created_at timestamptz not null default now(),
  unique (client_id, name)
);

create table public.charge_rates (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  client_id bigint not null references public.clients(id) on delete cascade,
  venue_id bigint references public.venues(id) on delete cascade,
  job_role_id bigint not null references public.job_roles(id) on delete cascade,
  hourly_rate numeric(10,2) not null check (hourly_rate >= 0),
  overtime_rate numeric(10,2) check (overtime_rate >= 0),
  bank_holiday_rate numeric(10,2) check (bank_holiday_rate >= 0),
  effective_from date not null default current_date,
  effective_to date,
  check (effective_to is null or effective_to >= effective_from)
);

create table public.availability (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  worker_id bigint not null references public.workers(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  kind text not null check (kind in ('available','unavailable')),
  recurrence_rule text,
  notes text,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table public.bookings (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  client_id bigint not null references public.clients(id) on delete restrict,
  venue_id bigint not null references public.venues(id) on delete restrict,
  requested_by uuid references public.profiles(id) on delete set null,
  job_role_id bigint not null references public.job_roles(id) on delete restrict,
  status text not null default 'pending_request' check (status in ('pending_request','unfilled','partially_filled','fully_staffed','in_progress','completed','cancelled')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  break_minutes integer not null default 0 check (break_minutes >= 0),
  workers_required integer not null check (workers_required > 0),
  pay_rate numeric(10,2) not null check (pay_rate >= 0),
  charge_rate numeric(10,2) not null check (charge_rate >= 0),
  uniform_requirements text,
  description text,
  additional_instructions text,
  recurrence_group uuid,
  cancellation_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table public.shift_positions (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  booking_id bigint not null references public.bookings(id) on delete cascade,
  position_number integer not null check (position_number > 0),
  status text not null default 'open' check (status in ('open','offered','assigned','completed','cancelled')),
  assigned_worker_id bigint references public.workers(id) on delete set null,
  reserve_worker_id bigint references public.workers(id) on delete set null,
  assigned_at timestamptz,
  unique (booking_id, position_number)
);

create table public.shift_offers (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  shift_position_id bigint not null references public.shift_positions(id) on delete cascade,
  worker_id bigint not null references public.workers(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined','expired','withdrawn')),
  offered_at timestamptz not null default now(),
  responded_at timestamptz,
  expires_at timestamptz,
  unique (shift_position_id, worker_id)
);

create table public.attendance_records (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  shift_position_id bigint not null unique references public.shift_positions(id) on delete cascade,
  worker_id bigint not null references public.workers(id) on delete restrict,
  clocked_in_at timestamptz,
  clocked_out_at timestamptz,
  break_minutes integer not null default 0 check (break_minutes >= 0),
  clock_in_location jsonb,
  clock_out_location jsonb,
  location_consent boolean not null default false,
  status text not null default 'not_started' check (status in ('not_started','clocked_in','on_break','completed','adjustment_requested','approved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (clocked_out_at is null or clocked_in_at is null or clocked_out_at >= clocked_in_at)
);

create table public.attendance_events (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  attendance_id bigint not null references public.attendance_records(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  event_type text not null,
  event_at timestamptz not null default now(),
  payload jsonb not null default '{}'::jsonb
);

create table public.timesheets (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  attendance_id bigint not null unique references public.attendance_records(id) on delete restrict,
  booking_id bigint not null references public.bookings(id) on delete restrict,
  worker_id bigint not null references public.workers(id) on delete restrict,
  client_id bigint not null references public.clients(id) on delete restrict,
  scheduled_minutes integer not null check (scheduled_minutes >= 0),
  worked_minutes integer not null check (worked_minutes >= 0),
  break_minutes integer not null default 0 check (break_minutes >= 0),
  payable_minutes integer not null check (payable_minutes >= 0),
  pay_rate numeric(10,2) not null check (pay_rate >= 0),
  charge_rate numeric(10,2) not null check (charge_rate >= 0),
  status text not null default 'draft' check (status in ('draft','worker_submitted','client_approved','client_disputed','admin_approved','rejected')),
  worker_submitted_at timestamptz,
  client_reviewed_at timestamptz,
  admin_reviewed_at timestamptz,
  dispute_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.invoices (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  client_id bigint not null references public.clients(id) on delete restrict,
  invoice_number text not null,
  status text not null default 'draft' check (status in ('draft','sent','part_paid','paid','overdue','void','credited')),
  issue_date date,
  due_date date,
  subtotal numeric(12,2) not null default 0,
  vat_amount numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  paid_amount numeric(12,2) not null default 0,
  pdf_path text,
  sent_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agency_id, invoice_number)
);

create table public.invoice_items (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  invoice_id bigint not null references public.invoices(id) on delete cascade,
  timesheet_id bigint references public.timesheets(id) on delete restrict,
  description text not null,
  quantity numeric(10,2) not null check (quantity >= 0),
  unit_price numeric(10,2) not null check (unit_price >= 0),
  amount numeric(12,2) not null check (amount >= 0)
);

create table public.notifications (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  action_url text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.worker_feedback (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  booking_id bigint not null references public.bookings(id) on delete cascade,
  worker_id bigint not null references public.workers(id) on delete cascade,
  client_id bigint not null references public.clients(id) on delete cascade,
  rating integer check (rating between 1 and 5),
  attendance_issue text,
  comments text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  agency_id bigint references public.agencies(id) on delete set null,
  actor_id uuid references public.profiles(id) on delete set null,
  entity_type text not null,
  entity_id text,
  action text not null,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);

create index agency_memberships_user_idx on public.agency_memberships (user_id, status);
create index workers_agency_status_idx on public.workers (agency_id, status);
create index worker_documents_expiry_idx on public.worker_documents (agency_id, expires_on) where expires_on is not null;
create index clients_agency_status_idx on public.clients (agency_id, status);
create index venues_client_idx on public.venues (client_id);
create index availability_worker_time_idx on public.availability (worker_id, starts_at, ends_at);
create index bookings_agency_time_idx on public.bookings (agency_id, starts_at);
create index bookings_client_time_idx on public.bookings (client_id, starts_at);
create index bookings_open_idx on public.bookings (agency_id, starts_at) where status in ('pending_request','unfilled','partially_filled');
create index shift_positions_booking_idx on public.shift_positions (booking_id, status);
create index shift_positions_worker_idx on public.shift_positions (assigned_worker_id) where assigned_worker_id is not null;
create index shift_offers_worker_status_idx on public.shift_offers (worker_id, status);
create index attendance_worker_idx on public.attendance_records (worker_id);
create index attendance_events_attendance_idx on public.attendance_events (attendance_id, event_at);
create index timesheets_agency_status_idx on public.timesheets (agency_id, status);
create index timesheets_client_status_idx on public.timesheets (client_id, status);
create index invoices_client_status_idx on public.invoices (client_id, status);
create index invoice_items_invoice_idx on public.invoice_items (invoice_id);
create index notifications_user_unread_idx on public.notifications (user_id, created_at desc) where read_at is null;
create index audit_logs_agency_time_idx on public.audit_logs (agency_id, created_at desc);

create or replace function private.has_agency_role(target_agency bigint, allowed_roles text[] default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.agency_memberships m
    where m.agency_id = target_agency
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and (allowed_roles is null or m.role = any(allowed_roles))
  );
$$;
revoke all on function private.has_agency_role(bigint, text[]) from public;
grant execute on function private.has_agency_role(bigint, text[]) to authenticated;

create or replace function private.current_worker_id(target_agency bigint)
returns bigint language sql stable security definer set search_path = '' as $$
  select m.worker_id from public.agency_memberships m
  where m.agency_id = target_agency and m.user_id = (select auth.uid()) and m.role = 'worker' and m.status = 'active';
$$;
revoke all on function private.current_worker_id(bigint) from public;
grant execute on function private.current_worker_id(bigint) to authenticated;

create or replace function private.current_client_id(target_agency bigint)
returns bigint language sql stable security definer set search_path = '' as $$
  select m.client_id from public.agency_memberships m
  where m.agency_id = target_agency and m.user_id = (select auth.uid()) and m.role = 'client' and m.status = 'active';
$$;
revoke all on function private.current_client_id(bigint) from public;
grant execute on function private.current_client_id(bigint) to authenticated;

do $$ declare t text; begin
  foreach t in array array['agencies','profiles','agency_memberships','job_roles','workers','worker_roles','worker_documents','clients','venues','charge_rates','availability','bookings','shift_positions','shift_offers','attendance_records','attendance_events','timesheets','invoices','invoice_items','notifications','worker_feedback','audit_logs'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

create policy profiles_self_select on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_self_update on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy memberships_visible on public.agency_memberships for select to authenticated using ((select private.has_agency_role(agency_id, null)));
create policy agencies_visible on public.agencies for select to authenticated using ((select private.has_agency_role(id, null)));

do $$ declare t text; begin
  foreach t in array array['job_roles','workers','worker_roles','worker_documents','clients','venues','charge_rates','availability','bookings','shift_positions','shift_offers','attendance_records','attendance_events','timesheets','invoices','invoice_items','notifications','worker_feedback','audit_logs'] loop
    execute format('create policy %I on public.%I for all to authenticated using ((select private.has_agency_role(agency_id, array[''owner'',''admin'',''scheduler'',''finance'']))) with check ((select private.has_agency_role(agency_id, array[''owner'',''admin'',''scheduler'',''finance''])))', t || '_staff_all', t);
  end loop;
end $$;

create policy worker_self on public.workers for select to authenticated using (id = (select private.current_worker_id(agency_id)));
create policy worker_availability on public.availability for all to authenticated using (worker_id = (select private.current_worker_id(agency_id))) with check (worker_id = (select private.current_worker_id(agency_id)));
create policy worker_documents_self on public.worker_documents for select to authenticated using (worker_id = (select private.current_worker_id(agency_id)));
create policy worker_offers_self on public.shift_offers for select to authenticated using (worker_id = (select private.current_worker_id(agency_id)));
create policy worker_attendance_self on public.attendance_records for all to authenticated using (worker_id = (select private.current_worker_id(agency_id))) with check (worker_id = (select private.current_worker_id(agency_id)));
create policy worker_timesheets_self on public.timesheets for select to authenticated using (worker_id = (select private.current_worker_id(agency_id)));
create policy user_notifications_self on public.notifications for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy client_self on public.clients for select to authenticated using (id = (select private.current_client_id(agency_id)));
create policy client_venues on public.venues for select to authenticated using (client_id = (select private.current_client_id(agency_id)));
create policy client_bookings on public.bookings for select to authenticated using (client_id = (select private.current_client_id(agency_id)));
create policy client_timesheets on public.timesheets for select to authenticated using (client_id = (select private.current_client_id(agency_id)));
create policy client_invoices on public.invoices for select to authenticated using (client_id = (select private.current_client_id(agency_id)));
create policy client_feedback on public.worker_feedback for all to authenticated using (client_id = (select private.current_client_id(agency_id))) with check (client_id = (select private.current_client_id(agency_id)));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('worker-documents','worker-documents',false,10485760,array['application/pdf','image/jpeg','image/png']),('avatars','avatars',false,5242880,array['image/jpeg','image/png','image/webp']),('invoices','invoices',false,10485760,array['application/pdf'])
on conflict (id) do nothing;

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on all tables in schema public from anon;

create policy storage_worker_docs_staff on storage.objects for all to authenticated
using (bucket_id = 'worker-documents' and (select private.has_agency_role((storage.foldername(name))[1]::bigint, array['owner','admin','scheduler'])))
with check (bucket_id = 'worker-documents' and (select private.has_agency_role((storage.foldername(name))[1]::bigint, array['owner','admin','scheduler'])));
create policy storage_avatars_member on storage.objects for select to authenticated using (bucket_id = 'avatars');
create policy storage_invoices_staff on storage.objects for all to authenticated
using (bucket_id = 'invoices' and (select private.has_agency_role((storage.foldername(name))[1]::bigint, array['owner','admin','finance'])))
with check (bucket_id = 'invoices' and (select private.has_agency_role((storage.foldername(name))[1]::bigint, array['owner','admin','finance'])));
