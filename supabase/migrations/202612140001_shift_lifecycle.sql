-- Authenticated, atomic shift lifecycle operations. These functions intentionally
-- use SECURITY DEFINER because workers and clients must not receive broad table
-- update grants; each function resolves and validates the caller first.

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
      'shifts', coalesce(jsonb_agg(jsonb_build_object(
        'positionId', sp.id, 'status', sp.status, 'bookingId', b.id,
        'client', c.company_name, 'venue', v.name, 'roleName', jr.name,
        'startsAt', b.starts_at, 'endsAt', b.ends_at,
        'address', v.address, 'uniform', coalesce(b.uniform_requirements, v.uniform_requirements),
        'payRate', b.pay_rate, 'attendanceId', ar.id,
        'attendanceStatus', coalesce(ar.status, 'not_started'),
        'clockedInAt', ar.clocked_in_at, 'clockedOutAt', ar.clocked_out_at,
        'timesheetId', t.id, 'timesheetStatus', t.status
      ) order by b.starts_at) filter (where sp.id is not null), '[]'::jsonb)
    ) into result
    from public.shift_positions sp
    join public.bookings b on b.id = sp.booking_id
    join public.clients c on c.id = b.client_id
    join public.venues v on v.id = b.venue_id
    join public.job_roles jr on jr.id = b.job_role_id
    left join public.attendance_records ar on ar.shift_position_id = sp.id
    left join public.timesheets t on t.attendance_id = ar.id
    where sp.assigned_worker_id = member.worker_id and sp.status in ('assigned','completed');
  elsif member.role = 'client' then
    select jsonb_build_object(
      'role', member.role,
      'timesheets', coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id, 'status', t.status, 'worker', w.display_name,
        'bookingId', b.id, 'venue', v.name, 'startsAt', b.starts_at,
        'workedMinutes', t.worked_minutes, 'payableMinutes', t.payable_minutes,
        'clientTotal', round((t.payable_minutes::numeric / 60) * t.charge_rate, 2)
      ) order by b.starts_at desc) filter (where t.id is not null), '[]'::jsonb)
    ) into result
    from public.timesheets t
    join public.workers w on w.id = t.worker_id
    join public.bookings b on b.id = t.booking_id
    join public.venues v on v.id = b.venue_id
    where t.client_id = member.client_id;
  else
    select jsonb_build_object(
      'role', member.role,
      'timesheets', coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id, 'status', t.status, 'worker', w.display_name,
        'bookingId', b.id, 'client', c.company_name, 'venue', v.name,
        'startsAt', b.starts_at, 'workedMinutes', t.worked_minutes,
        'payableMinutes', t.payable_minutes, 'payRate', t.pay_rate,
        'chargeRate', t.charge_rate,
        'clientTotal', round((t.payable_minutes::numeric / 60) * t.charge_rate, 2)
      ) order by b.starts_at desc) filter (where t.id is not null), '[]'::jsonb)
    ) into result
    from public.timesheets t
    join public.workers w on w.id = t.worker_id
    join public.bookings b on b.id = t.booking_id
    join public.clients c on c.id = t.client_id
    join public.venues v on v.id = b.venue_id
    where t.agency_id = member.agency_id;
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
  payable integer;
  timesheet_id bigint;
begin
  if p_action not in ('clock_in','clock_out') then raise exception 'Unsupported clock action'; end if;

  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.role = 'worker' and m.status = 'active'
  order by m.id limit 1;
  if member.worker_id is null then raise exception 'Active worker account required'; end if;

  select sp.id, sp.agency_id, sp.booking_id, sp.status, sp.assigned_worker_id,
         b.starts_at, b.ends_at, b.break_minutes, b.pay_rate, b.charge_rate, b.client_id
  into shift_row
  from public.shift_positions sp
  join public.bookings b on b.id = sp.booking_id
  where sp.id = p_shift_position_id
  for update of sp;

  if shift_row.id is null or shift_row.assigned_worker_id <> member.worker_id
    or shift_row.agency_id <> member.agency_id then raise exception 'Shift is not assigned to this worker'; end if;
  if shift_row.status not in ('assigned','completed') then raise exception 'Shift cannot be clocked in its current state'; end if;

  if p_action = 'clock_in' then
    if now() < shift_row.starts_at - interval '4 hours' or now() > shift_row.ends_at + interval '12 hours'
      then raise exception 'Clock-in is outside the permitted shift window'; end if;
    insert into public.attendance_records
      (agency_id, shift_position_id, worker_id, clocked_in_at, clock_in_location, location_consent, status)
    values
      (member.agency_id, shift_row.id, member.worker_id, now(),
       case when p_location_consent then jsonb_build_object('latitude',p_latitude,'longitude',p_longitude) else null end,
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
      clock_out_location = case when p_location_consent then jsonb_build_object('latitude',p_latitude,'longitude',p_longitude) else null end,
      location_consent = location_consent or p_location_consent,
      status = 'completed', updated_at = now()
    where id = attendance.id returning * into attendance;

    worked := greatest(0, floor(extract(epoch from (attendance.clocked_out_at - attendance.clocked_in_at)) / 60)::integer);
    payable := greatest(0, worked - coalesce(attendance.break_minutes, shift_row.break_minutes, 0));
    insert into public.timesheets
      (agency_id, attendance_id, booking_id, worker_id, client_id, scheduled_minutes, worked_minutes,
       break_minutes, payable_minutes, pay_rate, charge_rate, status, worker_submitted_at)
    values
      (member.agency_id, attendance.id, shift_row.booking_id, member.worker_id, shift_row.client_id,
       floor(extract(epoch from (shift_row.ends_at - shift_row.starts_at)) / 60)::integer,
       worked, coalesce(attendance.break_minutes, shift_row.break_minutes, 0), payable,
       shift_row.pay_rate, shift_row.charge_rate, 'worker_submitted', now())
    on conflict (attendance_id) do update set
      worked_minutes = excluded.worked_minutes, break_minutes = excluded.break_minutes,
      payable_minutes = excluded.payable_minutes, status = 'worker_submitted',
      worker_submitted_at = now(), updated_at = now()
    returning id into timesheet_id;
    update public.shift_positions set status = 'completed' where id = shift_row.id;
    if not exists (select 1 from public.shift_positions where booking_id = shift_row.booking_id and status not in ('completed','cancelled')) then
      update public.bookings set status = 'completed', updated_at = now() where id = shift_row.booking_id;
    end if;
  end if;

  insert into public.attendance_events (agency_id, attendance_id, actor_id, event_type, payload)
  values (member.agency_id, attendance.id, (select auth.uid()), p_action,
    jsonb_build_object('location_consent',p_location_consent,'recorded_at',now()));
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'attendance', attendance.id::text, p_action,
    jsonb_build_object('shift_position_id',shift_row.id,'timesheet_id',timesheet_id));

  return jsonb_build_object('attendanceId',attendance.id,'status',attendance.status,'timesheetId',timesheet_id,
    'clockedInAt',attendance.clocked_in_at,'clockedOutAt',attendance.clocked_out_at);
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
  if sheet.id is null or sheet.agency_id <> member.agency_id then raise exception 'Timesheet not found'; end if;

  if member.role = 'client' then
    if member.client_id <> sheet.client_id then raise exception 'Timesheet is not for this client'; end if;
    if p_decision = 'approve' then new_status := 'client_approved';
    elsif p_decision = 'dispute' and nullif(btrim(p_reason),'') is not null then new_status := 'client_disputed';
    else raise exception 'Client decision must approve or include a dispute reason'; end if;
    update public.timesheets set status=new_status, client_reviewed_at=now(), dispute_reason=p_reason, updated_at=now() where id=sheet.id;
  elsif member.role in ('owner','admin','finance') then
    if p_decision <> 'approve' then raise exception 'Agency review only supports approval'; end if;
    new_status := 'admin_approved';
    update public.timesheets set status=new_status, admin_reviewed_at=now(), updated_at=now() where id=sheet.id;
  else raise exception 'Approval access required';
  end if;

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, old_data, new_data)
  values (sheet.agency_id,(select auth.uid()),'timesheet',sheet.id::text,'review',jsonb_build_object('status',sheet.status),jsonb_build_object('status',new_status));
  return new_status;
end;
$$;

revoke all on function public.get_shift_workspace() from public, anon;
revoke all on function public.clock_shift(bigint,text,numeric,numeric,boolean) from public, anon;
revoke all on function public.review_timesheet(bigint,text,text) from public, anon;
grant execute on function public.get_shift_workspace() to authenticated;
grant execute on function public.clock_shift(bigint,text,numeric,numeric,boolean) to authenticated;
grant execute on function public.review_timesheet(bigint,text,text) to authenticated;

create index if not exists attendance_position_status_idx on public.attendance_records (shift_position_id, status);
create index if not exists timesheets_booking_status_idx on public.timesheets (booking_id, status);
