-- Operational integrity for a live agency.
-- Reason strings are kept in step with lib/domain/timesheet.ts and lib/domain/assignment.ts.

alter table public.worker_documents alter column storage_path drop not null;
alter table public.worker_documents add column share_code text;
alter table public.worker_documents add column checked_on date;

alter table public.worker_documents drop constraint if exists worker_documents_type_check;
alter table public.worker_documents add constraint worker_documents_type_check
  check (document_type in ('right_to_work', 'food_hygiene_l2', 'other'));

alter table public.worker_documents drop constraint if exists worker_documents_has_evidence;
alter table public.worker_documents add constraint worker_documents_has_evidence
  check (
    storage_path is not null
    or (document_type = 'right_to_work' and nullif(btrim(share_code), '') is not null)
  );

alter table public.shift_positions add column pay_rate numeric(10,2);
alter table public.shift_positions drop constraint if exists shift_positions_pay_rate_check;
alter table public.shift_positions add constraint shift_positions_pay_rate_check
  check (pay_rate is null or pay_rate >= 0);

alter table public.workers add column email text;
alter table public.workers add column phone text;
create unique index workers_agency_email_idx on public.workers (agency_id, lower(email)) where email is not null;

create table public.invites (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin', 'scheduler', 'finance', 'worker', 'client')),
  worker_id bigint references public.workers(id) on delete cascade,
  client_id bigint references public.clients(id) on delete cascade,
  invited_by uuid references public.profiles(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  check (
    (role = 'worker' and worker_id is not null and client_id is null)
    or (role = 'client' and client_id is not null and worker_id is null)
    or (role in ('admin', 'scheduler', 'finance') and worker_id is null and client_id is null)
  )
);

create unique index invites_pending_email_idx on public.invites (agency_id, lower(email)) where status = 'pending';
create index invites_email_idx on public.invites (lower(email), status);

alter table public.invites enable row level security;
grant select, insert, update, delete on public.invites to authenticated;
grant usage, select on sequence public.invites_id_seq to authenticated;

create policy invites_staff_select on public.invites
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin'])));

create policy invites_staff_insert on public.invites
  for insert to authenticated
  with check (
    status = 'pending'
    and invited_by = (select auth.uid())
    and (select private.has_agency_role(agency_id, array['owner', 'admin']))
  );

-- Workers must not rewrite clock times. Staff must not rewrite locked pay data or the audit trail.
drop policy if exists worker_attendance_self on public.attendance_records;
drop policy if exists attendance_records_staff_all on public.attendance_records;
create policy attendance_staff_select on public.attendance_records
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])));
create policy attendance_worker_select on public.attendance_records
  for select to authenticated
  using (worker_id = (select private.current_worker_id(agency_id)));

drop policy if exists timesheets_staff_all on public.timesheets;
create policy timesheets_staff_select on public.timesheets
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])));

drop policy if exists audit_logs_staff_all on public.audit_logs;
create policy audit_logs_read on public.audit_logs
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'finance'])));

drop policy if exists worker_documents_staff_all on public.worker_documents;
create policy worker_documents_staff_select on public.worker_documents
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])));
create policy worker_documents_staff_insert on public.worker_documents
  for insert to authenticated
  with check (
    status = 'pending'
    and (select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler']))
  );
create policy worker_documents_worker_insert on public.worker_documents
  for insert to authenticated
  with check (
    status = 'pending'
    and worker_id = (select private.current_worker_id(agency_id))
  );

create policy client_job_roles_select on public.job_roles
  for select to authenticated
  using ((select private.current_client_id(agency_id)) is not null);

create policy client_shift_positions_select on public.shift_positions
  for select to authenticated
  using (
    exists (
      select 1 from public.bookings b
      where b.id = shift_positions.booking_id
        and b.client_id = (select private.current_client_id(shift_positions.agency_id))
    )
  );

drop policy if exists storage_avatars_member on storage.objects;

create policy storage_worker_docs_self_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'worker-documents'
    and (select private.current_worker_id((storage.foldername(name))[1]::bigint))::text = (storage.foldername(name))[2]
  );

create policy storage_worker_docs_self_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'worker-documents'
    and (select private.current_worker_id((storage.foldername(name))[1]::bigint))::text = (storage.foldername(name))[2]
  );

create or replace function public.set_worker_display_name()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.display_name is null or btrim(new.display_name) = '' then
    new.display_name := coalesce(nullif(btrim(new.employee_number), ''), 'Worker');
  end if;
  return new;
end;
$$;

create or replace function public.seed_demo_agency()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Demo seeding has been removed';
end;
$$;
revoke all on function public.seed_demo_agency() from public, anon, authenticated;

create or replace function public.get_shift_workspace()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  result jsonb;
begin
  select * into member
  from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
  order by m.id limit 1;
  if member.id is null then raise exception 'Active agency membership required'; end if;

  if member.role = 'worker' then
    select jsonb_build_object(
      'role', member.role,
      'shifts', coalesce((
        select jsonb_agg(jsonb_build_object(
          'positionId', sp.id, 'status', sp.status, 'bookingId', b.id,
          'client', c.company_name, 'venue', v.name, 'roleName', jr.name,
          'startsAt', b.starts_at, 'endsAt', b.ends_at,
          'address', v.address, 'uniform', coalesce(b.uniform_requirements, v.uniform_requirements),
          'payRate', coalesce(sp.pay_rate, b.pay_rate), 'attendanceId', ar.id,
          'attendanceStatus', coalesce(ar.status, 'not_started'),
          'clockedInAt', ar.clocked_in_at, 'clockedOutAt', ar.clocked_out_at,
          'timesheetId', t.id, 'timesheetStatus', t.status
        ) order by b.starts_at)
        from public.shift_positions sp
        join public.bookings b on b.id = sp.booking_id
        join public.clients c on c.id = b.client_id
        join public.venues v on v.id = b.venue_id
        join public.job_roles jr on jr.id = b.job_role_id
        left join public.attendance_records ar on ar.shift_position_id = sp.id
        left join public.timesheets t on t.attendance_id = ar.id
        where sp.assigned_worker_id = member.worker_id and sp.status in ('assigned', 'completed')
      ), '[]'::jsonb),
      'timesheets', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', t.id, 'status', t.status, 'venue', v.name, 'client', c.company_name,
          'startsAt', b.starts_at, 'workedMinutes', t.worked_minutes,
          'payableMinutes', t.payable_minutes, 'payRate', t.pay_rate
        ) order by b.starts_at desc)
        from public.timesheets t
        join public.bookings b on b.id = t.booking_id
        join public.venues v on v.id = b.venue_id
        join public.clients c on c.id = b.client_id
        where t.worker_id = member.worker_id
      ), '[]'::jsonb)
    ) into result;
  elsif member.role = 'client' then
    select jsonb_build_object(
      'role', member.role,
      'timesheets', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', t.id, 'status', t.status, 'worker', w.display_name,
          'bookingId', b.id, 'venue', v.name, 'startsAt', b.starts_at,
          'workedMinutes', t.worked_minutes, 'payableMinutes', t.payable_minutes,
          'chargeRate', t.charge_rate,
          'clientTotal', round((t.payable_minutes::numeric / 60) * t.charge_rate, 2)
        ) order by b.starts_at desc)
        from public.timesheets t
        join public.workers w on w.id = t.worker_id
        join public.bookings b on b.id = t.booking_id
        join public.venues v on v.id = b.venue_id
        where t.client_id = member.client_id
      ), '[]'::jsonb)
    ) into result;
  else
    select jsonb_build_object(
      'role', member.role,
      'timesheets', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', t.id, 'status', t.status, 'worker', w.display_name,
          'bookingId', b.id, 'client', c.company_name, 'venue', v.name,
          'startsAt', b.starts_at, 'workedMinutes', t.worked_minutes,
          'payableMinutes', t.payable_minutes, 'payRate', t.pay_rate,
          'chargeRate', t.charge_rate,
          'clientTotal', round((t.payable_minutes::numeric / 60) * t.charge_rate, 2)
        ) order by b.starts_at desc)
        from public.timesheets t
        join public.workers w on w.id = t.worker_id
        join public.bookings b on b.id = t.booking_id
        join public.clients c on c.id = t.client_id
        join public.venues v on v.id = b.venue_id
        where t.agency_id = member.agency_id
      ), '[]'::jsonb)
    ) into result;
  end if;

  return coalesce(result, jsonb_build_object('role', member.role));
end;
$$;

create or replace function public.clock_shift(
  p_shift_position_id bigint,
  p_action text,
  p_latitude numeric default null,
  p_longitude numeric default null,
  p_location_consent boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  shift_row record;
  attendance public.attendance_records%rowtype;
  worked integer;
  deducted integer;
  payable integer;
  applied_pay numeric;
  timesheet_id bigint;
begin
  if p_action not in ('clock_in', 'clock_out') then raise exception 'Unsupported clock action'; end if;

  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.role = 'worker' and m.status = 'active'
  order by m.id limit 1;
  if member.worker_id is null then raise exception 'Active worker account required'; end if;

  select sp.id, sp.agency_id, sp.booking_id, sp.status, sp.assigned_worker_id, sp.pay_rate,
         b.starts_at, b.ends_at, b.break_minutes, b.pay_rate as booking_pay, b.charge_rate, b.client_id
  into shift_row
  from public.shift_positions sp
  join public.bookings b on b.id = sp.booking_id
  where sp.id = p_shift_position_id
  for update of sp;

  if shift_row.id is null or shift_row.assigned_worker_id <> member.worker_id
    or shift_row.agency_id <> member.agency_id then raise exception 'Shift is not assigned to this worker'; end if;
  if shift_row.status not in ('assigned', 'completed') then raise exception 'Shift cannot be clocked in its current state'; end if;

  if p_action = 'clock_in' then
    if now() < shift_row.starts_at - interval '4 hours' or now() > shift_row.ends_at + interval '12 hours'
      then raise exception 'Clock-in is outside the permitted shift window'; end if;
    insert into public.attendance_records
      (agency_id, shift_position_id, worker_id, clocked_in_at, clock_in_location, location_consent, status)
    values
      (member.agency_id, shift_row.id, member.worker_id, now(),
       case when p_location_consent then jsonb_build_object('latitude', p_latitude, 'longitude', p_longitude) else null end,
       p_location_consent, 'clocked_in')
    on conflict (shift_position_id) do update
      set clocked_in_at = coalesce(public.attendance_records.clocked_in_at, excluded.clocked_in_at),
          clock_in_location = coalesce(public.attendance_records.clock_in_location, excluded.clock_in_location),
          location_consent = public.attendance_records.location_consent or excluded.location_consent,
          status = case when public.attendance_records.status = 'not_started' then 'clocked_in' else public.attendance_records.status end,
          updated_at = now()
    returning * into attendance;
    if attendance.clocked_out_at is not null then raise exception 'Shift is already complete'; end if;
    update public.bookings set status = 'in_progress', updated_at = now() where id = shift_row.booking_id;
  else
    select * into attendance from public.attendance_records ar
    where ar.shift_position_id = shift_row.id for update;
    if attendance.id is null or attendance.clocked_in_at is null then raise exception 'Clock in before clocking out'; end if;
    if attendance.clocked_out_at is not null then raise exception 'Shift is already complete'; end if;

    update public.attendance_records set
      clocked_out_at = now(),
      clock_out_location = case when p_location_consent then jsonb_build_object('latitude', p_latitude, 'longitude', p_longitude) else null end,
      location_consent = location_consent or p_location_consent,
      status = 'completed', updated_at = now()
    where id = attendance.id returning * into attendance;

    worked := greatest(0, floor(extract(epoch from (attendance.clocked_out_at - attendance.clocked_in_at)) / 60)::integer);
    deducted := greatest(coalesce(attendance.break_minutes, 0), coalesce(shift_row.break_minutes, 0));
    payable := greatest(0, worked - deducted);
    applied_pay := coalesce(shift_row.pay_rate, shift_row.booking_pay);
    update public.attendance_records set break_minutes = deducted, updated_at = now() where id = attendance.id;

    insert into public.timesheets
      (agency_id, attendance_id, booking_id, worker_id, client_id, scheduled_minutes, worked_minutes,
       break_minutes, payable_minutes, pay_rate, charge_rate, status, worker_submitted_at)
    values
      (member.agency_id, attendance.id, shift_row.booking_id, member.worker_id, shift_row.client_id,
       floor(extract(epoch from (shift_row.ends_at - shift_row.starts_at)) / 60)::integer,
       worked, deducted, payable, applied_pay, shift_row.charge_rate, 'worker_submitted', now())
    on conflict (attendance_id) do update set
      worked_minutes = excluded.worked_minutes, break_minutes = excluded.break_minutes,
      payable_minutes = excluded.payable_minutes, pay_rate = excluded.pay_rate,
      status = 'worker_submitted', worker_submitted_at = now(), updated_at = now()
    where public.timesheets.status in ('draft', 'worker_submitted')
    returning id into timesheet_id;

    update public.shift_positions set status = 'completed' where id = shift_row.id;
    if not exists (
      select 1 from public.shift_positions
      where booking_id = shift_row.booking_id and status not in ('completed', 'cancelled')
    ) then
      update public.bookings set status = 'completed', updated_at = now() where id = shift_row.booking_id;
    end if;
  end if;

  insert into public.attendance_events (agency_id, attendance_id, actor_id, event_type, payload)
  values (member.agency_id, attendance.id, (select auth.uid()), p_action,
    jsonb_build_object('location_consent', p_location_consent, 'recorded_at', now()));
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'attendance', attendance.id::text, p_action,
    jsonb_build_object('shift_position_id', shift_row.id, 'timesheet_id', timesheet_id));

  return jsonb_build_object(
    'attendanceId', attendance.id, 'status', attendance.status, 'timesheetId', timesheet_id,
    'clockedInAt', attendance.clocked_in_at, 'clockedOutAt', attendance.clocked_out_at,
    'payableMinutes', payable, 'breakMinutes', deducted, 'payRate', applied_pay
  );
end;
$$;

create or replace function public.review_timesheet(p_timesheet_id bigint, p_decision text, p_reason text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  sheet public.timesheets%rowtype;
  new_status text;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' order by m.id limit 1;
  select * into sheet from public.timesheets t where t.id = p_timesheet_id for update;
  if member.id is null or sheet.id is null or sheet.agency_id <> member.agency_id then
    raise exception 'Timesheet not found';
  end if;
  if sheet.status in ('admin_approved', 'rejected') then
    raise exception 'This timesheet is locked';
  end if;

  if member.role = 'client' then
    if member.client_id <> sheet.client_id then raise exception 'Timesheet is not for this client'; end if;
    if p_decision = 'approve' and sheet.status in ('worker_submitted', 'client_disputed') then
      new_status := 'client_approved';
    elsif p_decision = 'dispute' and sheet.status = 'worker_submitted' and nullif(btrim(p_reason), '') is not null then
      new_status := 'client_disputed';
    elsif p_decision = 'dispute' and sheet.status = 'worker_submitted' then
      raise exception 'A dispute reason is required';
    else
      raise exception 'Clients can approve submitted hours or dispute them before approval';
    end if;
    update public.timesheets
      set status = new_status, client_reviewed_at = now(), dispute_reason = nullif(btrim(p_reason), ''), updated_at = now()
      where id = sheet.id;
  elsif member.role in ('owner', 'admin', 'finance') then
    if p_decision = 'approve' and sheet.status = 'client_approved' then
      new_status := 'admin_approved';
    elsif p_decision = 'approve' then
      raise exception 'Agency lock requires client approval first';
    elsif p_decision = 'reject' and sheet.status = 'client_disputed' then
      new_status := 'rejected';
    else
      raise exception 'That review is not available for this timesheet';
    end if;
    update public.timesheets
      set status = new_status, admin_reviewed_at = now(), updated_at = now()
      where id = sheet.id;
  else
    raise exception 'Approval access required';
  end if;

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, old_data, new_data)
  values (sheet.agency_id, (select auth.uid()), 'timesheet', sheet.id::text, 'review',
    jsonb_build_object('status', sheet.status), jsonb_build_object('status', new_status));
  return new_status;
end;
$$;

create or replace function public.get_assignment_candidates(p_booking_id bigint)
returns table (
  worker_id bigint,
  display_name text,
  employee_number text,
  reliability_score numeric,
  match_score integer,
  is_available boolean,
  has_conflict boolean,
  compliance_status text,
  eligibility_status text,
  eligibility_reason text
)
language sql
stable
security invoker
set search_path = ''
as $$
  with target as (
    select b.*, (b.starts_at at time zone a.timezone)::date as shift_date
    from public.bookings b
    join public.agencies a on a.id = b.agency_id
    where b.id = p_booking_id
      and (select private.has_agency_role(b.agency_id, array['owner', 'admin', 'scheduler']))
  ), assessed as (
    select
      w.id worker_id,
      w.display_name,
      w.employee_number,
      w.reliability_score,
      w.status worker_status,
      exists (
        select 1 from public.worker_documents d
        where d.worker_id = w.id and d.document_type = 'right_to_work' and d.status = 'verified'
          and d.checked_on is not null and d.checked_on <= t.shift_date
          and (d.storage_path is not null or nullif(btrim(d.share_code), '') is not null)
          and (d.expires_on is null or d.expires_on >= t.shift_date)
      ) right_to_work_ok,
      exists (
        select 1 from public.worker_documents d
        where d.worker_id = w.id and d.document_type = 'food_hygiene_l2' and d.status = 'verified'
          and d.storage_path is not null and d.expires_on is not null and d.expires_on >= t.shift_date
      ) food_hygiene_ok,
      exists (
        select 1 from public.worker_roles wr
        where wr.worker_id = w.id and wr.job_role_id = t.job_role_id
      ) qualified,
      not exists (
        select 1 from public.availability av
        where av.worker_id = w.id and av.kind = 'unavailable'
          and tstzrange(av.starts_at, av.ends_at, '[)') && tstzrange(t.starts_at, t.ends_at, '[)')
      ) and (
        not exists (select 1 from public.availability av where av.worker_id = w.id)
        or exists (
          select 1 from public.availability av
          where av.worker_id = w.id and av.kind = 'available'
            and av.starts_at <= t.starts_at and av.ends_at >= t.ends_at
        )
      ) is_available,
      exists (
        select 1 from public.shift_positions sp
        join public.bookings existing on existing.id = sp.booking_id
        where sp.assigned_worker_id = w.id
          and sp.status in ('assigned', 'completed')
          and tstzrange(existing.starts_at, existing.ends_at, '[)') && tstzrange(t.starts_at, t.ends_at, '[)')
      ) has_conflict
    from target t
    join public.workers w on w.agency_id = t.agency_id
  )
  select
    a.worker_id,
    a.display_name,
    a.employee_number,
    a.reliability_score,
    greatest(0, least(100, round(
      a.reliability_score * 0.55
      + case when a.qualified then 15 else 0 end
      + case when a.is_available then 10 else 0 end
      + case when a.right_to_work_ok then 10 else 0 end
      + case when a.food_hygiene_ok then 10 else 0 end
    )))::integer match_score,
    a.is_available,
    a.has_conflict,
    case when a.right_to_work_ok and a.food_hygiene_ok then 'verified' else 'missing' end compliance_status,
    case
      when a.worker_status <> 'active' then 'ineligible'
      when not a.right_to_work_ok then 'ineligible'
      when not a.food_hygiene_ok then 'ineligible'
      when not a.qualified then 'ineligible'
      when a.has_conflict then 'ineligible'
      when not a.is_available then 'warning'
      else 'eligible'
    end eligibility_status,
    case
      when a.worker_status <> 'active' then 'Worker account is not active'
      when not a.right_to_work_ok then 'Right-to-work evidence with a check date is required'
      when not a.food_hygiene_ok then 'Level 2 food hygiene certificate must be verified and in date'
      when not a.qualified then 'Worker is not qualified for this job role'
      when a.has_conflict then 'Worker has an overlapping assigned shift'
      when not a.is_available then 'No matching availability has been submitted'
      else 'Qualified, compliant and available'
    end eligibility_reason
  from assessed a
  order by
    case
      when a.worker_status = 'active' and a.right_to_work_ok and a.food_hygiene_ok and a.qualified and not a.has_conflict then 0
      else 1
    end,
    match_score desc,
    a.display_name;
$$;

create or replace function public.assign_worker_to_booking(p_booking_id bigint, p_worker_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_position bigint;
  target_agency bigint;
  target_role bigint;
  booking_start timestamptz;
  booking_end timestamptz;
  shift_date date;
  open_count integer;
  worker_pay numeric;
  booking_pay numeric;
begin
  select b.agency_id, b.job_role_id, b.starts_at, b.ends_at, b.pay_rate,
         (b.starts_at at time zone a.timezone)::date
  into target_agency, target_role, booking_start, booking_end, booking_pay, shift_date
  from public.bookings b
  join public.agencies a on a.id = b.agency_id
  where b.id = p_booking_id
    and (select private.has_agency_role(b.agency_id, array['owner', 'admin', 'scheduler']))
  for update of b;

  if target_agency is null then raise exception 'Booking not found or scheduler access required'; end if;
  if not exists (
    select 1 from public.workers w
    where w.id = p_worker_id and w.agency_id = target_agency and w.status = 'active'
  ) then raise exception 'Worker account is not active'; end if;
  if not exists (
    select 1 from public.worker_documents d
    where d.worker_id = p_worker_id and d.document_type = 'right_to_work' and d.status = 'verified'
      and d.checked_on is not null and d.checked_on <= shift_date
      and (d.storage_path is not null or nullif(btrim(d.share_code), '') is not null)
      and (d.expires_on is null or d.expires_on >= shift_date)
  ) then raise exception 'Right-to-work evidence with a check date is required'; end if;
  if not exists (
    select 1 from public.worker_documents d
    where d.worker_id = p_worker_id and d.document_type = 'food_hygiene_l2' and d.status = 'verified'
      and d.storage_path is not null and d.expires_on is not null and d.expires_on >= shift_date
  ) then raise exception 'Level 2 food hygiene certificate must be verified and in date'; end if;
  if not exists (
    select 1 from public.worker_roles wr
    where wr.worker_id = p_worker_id and wr.job_role_id = target_role
  ) then raise exception 'Worker is not qualified for this job role'; end if;
  if exists (
    select 1 from public.shift_positions sp
    join public.bookings b on b.id = sp.booking_id
    where sp.assigned_worker_id = p_worker_id
      and sp.status in ('assigned', 'completed')
      and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(booking_start, booking_end, '[)')
  ) then raise exception 'Worker has an overlapping assigned shift'; end if;

  select wr.pay_rate into worker_pay
  from public.worker_roles wr
  where wr.worker_id = p_worker_id and wr.job_role_id = target_role;

  select sp.id into target_position
  from public.shift_positions sp
  where sp.booking_id = p_booking_id and sp.status in ('open', 'offered')
  order by sp.position_number
  for update skip locked
  limit 1;
  if target_position is null then raise exception 'No open position remains'; end if;

  update public.shift_positions
  set status = 'assigned', assigned_worker_id = p_worker_id, assigned_at = now(),
      pay_rate = coalesce(worker_pay, booking_pay)
  where id = target_position;

  select count(*) into open_count from public.shift_positions
  where booking_id = p_booking_id and status in ('open', 'offered');
  update public.bookings
  set status = case when open_count = 0 then 'fully_staffed' else 'partially_filled' end,
      updated_at = now()
  where id = p_booking_id;

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (target_agency, (select auth.uid()), 'shift_position', target_position::text, 'worker_assigned',
    jsonb_build_object('booking_id', p_booking_id, 'worker_id', p_worker_id, 'pay_rate', coalesce(worker_pay, booking_pay)));
  return target_position;
end;
$$;

create or replace function public.verify_worker_document(p_document_id bigint, p_decision text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  doc public.worker_documents%rowtype;
  new_status text;
begin
  if p_decision not in ('approve', 'reject') then raise exception 'Unsupported document decision'; end if;
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and m.role in ('owner', 'admin', 'scheduler')
  order by m.id limit 1;
  select * into doc from public.worker_documents d where d.id = p_document_id for update;
  if member.id is null or doc.id is null or doc.agency_id <> member.agency_id then
    raise exception 'Document not found';
  end if;
  if doc.status <> 'pending' then raise exception 'Only a pending document can be reviewed'; end if;

  if p_decision = 'approve' then
    if doc.document_type = 'right_to_work' and (
      doc.checked_on is null
      or (doc.storage_path is null and nullif(btrim(doc.share_code), '') is null)
    ) then
      raise exception 'Right-to-work evidence with a check date is required';
    end if;
    if doc.document_type = 'food_hygiene_l2' and (doc.storage_path is null or doc.expires_on is null) then
      raise exception 'Level 2 food hygiene needs a certificate file and an expiry date';
    end if;
    new_status := 'verified';
  else
    new_status := 'rejected';
  end if;

  update public.worker_documents
  set status = new_status, verified_by = (select auth.uid()), verified_at = now()
  where id = doc.id;

  update public.workers w
  set right_to_work_status = case
        when exists (
          select 1 from public.worker_documents d
          where d.worker_id = w.id and d.document_type = 'right_to_work' and d.status = 'verified'
            and d.checked_on is not null
            and (d.storage_path is not null or nullif(btrim(d.share_code), '') is not null)
            and (d.expires_on is null or d.expires_on >= current_date)
        ) then 'verified'
        when exists (
          select 1 from public.worker_documents d
          where d.worker_id = w.id and d.document_type = 'right_to_work' and d.status = 'verified'
            and d.expires_on is not null and d.expires_on < current_date
        ) then 'expired'
        else 'pending'
      end,
      updated_at = now()
  where w.id = doc.worker_id;

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (doc.agency_id, (select auth.uid()), 'worker_document', doc.id::text, p_decision,
    jsonb_build_object('status', new_status, 'worker_id', doc.worker_id, 'document_type', doc.document_type));
  return new_status;
end;
$$;

create or replace function public.accept_my_invites()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  em text;
  inv public.invites%rowtype;
  accepted_count integer := 0;
  skipped_count integer := 0;
begin
  if uid is null then raise exception 'Authentication required'; end if;
  select p.email into em from public.profiles p where p.id = uid;
  if em is null then
    select u.email into em from auth.users u where u.id = uid;
  end if;
  if em is null then raise exception 'Profile not found'; end if;

  for inv in
    select * from public.invites i
    where i.status = 'pending' and lower(i.email) = lower(em)
    order by i.id
  loop
    if exists (
      select 1 from public.agency_memberships m
      where m.user_id = uid and m.agency_id <> inv.agency_id
    ) then
      skipped_count := skipped_count + 1;
      continue;
    end if;
    if exists (
      select 1 from public.agency_memberships m
      where m.user_id = uid and m.agency_id = inv.agency_id
        and m.role in ('owner', 'admin', 'scheduler', 'finance')
    ) then
      update public.invites set status = 'revoked' where id = inv.id;
      skipped_count := skipped_count + 1;
      continue;
    end if;
    if inv.worker_id is not null and exists (
      select 1 from public.workers w where w.id = inv.worker_id and w.profile_id is not null and w.profile_id <> uid
    ) then
      skipped_count := skipped_count + 1;
      continue;
    end if;

    insert into public.agency_memberships (agency_id, user_id, role, status, worker_id, client_id)
    values (inv.agency_id, uid, inv.role, 'active', inv.worker_id, inv.client_id)
    on conflict (agency_id, user_id) do update
      set role = excluded.role, status = 'active', worker_id = excluded.worker_id, client_id = excluded.client_id;
    if inv.worker_id is not null then
      update public.workers set profile_id = uid, updated_at = now() where id = inv.worker_id;
    end if;
    update public.invites set status = 'accepted', accepted_at = now() where id = inv.id;
    insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
    values (inv.agency_id, uid, 'invite', inv.id::text, 'accepted', jsonb_build_object('role', inv.role));
    accepted_count := accepted_count + 1;
  end loop;

  return jsonb_build_object('accepted', accepted_count, 'skipped', skipped_count);
end;
$$;

create or replace function public.get_client_bookings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'client'
  order by m.id limit 1;
  if member.client_id is null then raise exception 'Client account required'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', b.id,
      'role', jr.name,
      'venue', v.name,
      'startsAt', b.starts_at,
      'endsAt', b.ends_at,
      'needed', b.workers_required,
      'filled', (select count(*) from public.shift_positions sp where sp.booking_id = b.id and sp.status in ('assigned', 'completed')),
      'status', b.status,
      'chargeRate', b.charge_rate,
      'workers', coalesce((
        select jsonb_agg(w.display_name order by w.display_name)
        from public.shift_positions sp
        join public.workers w on w.id = sp.assigned_worker_id
        where sp.booking_id = b.id and sp.assigned_worker_id is not null
      ), '[]'::jsonb)
    ) order by b.starts_at)
    from public.bookings b
    join public.venues v on v.id = b.venue_id
    join public.job_roles jr on jr.id = b.job_role_id
    where b.client_id = member.client_id and b.status <> 'cancelled'
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.get_shift_workspace() from public, anon;
revoke all on function public.clock_shift(bigint, text, numeric, numeric, boolean) from public, anon;
revoke all on function public.review_timesheet(bigint, text, text) from public, anon;
revoke all on function public.get_assignment_candidates(bigint) from public, anon;
revoke all on function public.assign_worker_to_booking(bigint, bigint) from public, anon;
revoke all on function public.verify_worker_document(bigint, text) from public, anon;
revoke all on function public.accept_my_invites() from public, anon;
revoke all on function public.get_client_bookings() from public, anon;

grant execute on function public.get_shift_workspace() to authenticated;
grant execute on function public.clock_shift(bigint, text, numeric, numeric, boolean) to authenticated;
grant execute on function public.review_timesheet(bigint, text, text) to authenticated;
grant execute on function public.get_assignment_candidates(bigint) to authenticated;
grant execute on function public.assign_worker_to_booking(bigint, bigint) to authenticated;
grant execute on function public.verify_worker_document(bigint, text) to authenticated;
grant execute on function public.accept_my_invites() to authenticated;
grant execute on function public.get_client_bookings() to authenticated;

grant usage on schema private to authenticated;
