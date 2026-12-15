alter table public.venues
  add column geofence_radius_metres integer not null default 200
  check (geofence_radius_metres between 50 and 2000);

create or replace function private.distance_metres(lat1 numeric, lng1 numeric, lat2 numeric, lng2 numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select 2 * 6371000 * asin(least(1, sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  )));
$$;

create or replace function private.worker_shift_block(p_worker_id bigint, p_booking_id bigint)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  booking public.bookings%rowtype;
  shift_date date;
  worker_status text;
begin
  select b.* into booking from public.bookings b where b.id = p_booking_id;
  if booking.id is null then return 'Booking not found or scheduler access required'; end if;
  select (booking.starts_at at time zone a.timezone)::date into shift_date
  from public.agencies a where a.id = booking.agency_id;

  select w.status into worker_status
  from public.workers w
  where w.id = p_worker_id and w.agency_id = booking.agency_id;
  if worker_status is null or worker_status <> 'active' then return 'Worker account is not active'; end if;

  if not exists (
    select 1 from public.worker_documents d
    where d.worker_id = p_worker_id and d.document_type = 'right_to_work' and d.status = 'verified'
      and d.checked_on is not null and d.checked_on <= shift_date
      and (d.storage_path is not null or nullif(btrim(d.share_code), '') is not null)
      and (d.expires_on is null or d.expires_on >= shift_date)
  ) then return 'Right-to-work evidence with a check date is required'; end if;

  if not exists (
    select 1 from public.worker_documents d
    where d.worker_id = p_worker_id and d.document_type = 'food_hygiene_l2' and d.status = 'verified'
      and d.storage_path is not null and d.expires_on is not null and d.expires_on >= shift_date
  ) then return 'Level 2 food hygiene certificate must be verified and in date'; end if;

  if not exists (
    select 1 from public.worker_roles wr
    where wr.worker_id = p_worker_id and wr.job_role_id = booking.job_role_id
  ) then return 'Worker is not qualified for this job role'; end if;

  if exists (
    select 1 from public.shift_positions sp
    join public.bookings existing on existing.id = sp.booking_id
    where sp.assigned_worker_id = p_worker_id
      and sp.status in ('assigned', 'completed')
      and tstzrange(existing.starts_at, existing.ends_at, '[)') && tstzrange(booking.starts_at, booking.ends_at, '[)')
  ) then return 'Worker has an overlapping assigned shift'; end if;

  if exists (
    select 1 from public.availability av
    where av.worker_id = p_worker_id and av.kind = 'unavailable'
      and tstzrange(av.starts_at, av.ends_at, '[)') && tstzrange(booking.starts_at, booking.ends_at, '[)')
  ) then return 'Worker is unavailable for this shift'; end if;

  if not exists (
    select 1 from public.availability av
    where av.worker_id = p_worker_id and av.kind = 'available'
      and av.starts_at <= booking.starts_at and av.ends_at >= booking.ends_at
  ) then return 'No matching availability has been submitted'; end if;

  return null;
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
      exists (
        select 1 from public.availability av
        where av.worker_id = w.id and av.kind = 'available'
          and av.starts_at <= t.starts_at and av.ends_at >= t.ends_at
      ) and not exists (
        select 1 from public.availability av
        where av.worker_id = w.id and av.kind = 'unavailable'
          and tstzrange(av.starts_at, av.ends_at, '[)') && tstzrange(t.starts_at, t.ends_at, '[)')
      ) is_available,
      exists (
        select 1 from public.shift_positions sp
        join public.bookings existing on existing.id = sp.booking_id
        where sp.assigned_worker_id = w.id
          and sp.status in ('assigned', 'completed')
          and tstzrange(existing.starts_at, existing.ends_at, '[)') && tstzrange(t.starts_at, t.ends_at, '[)')
      ) has_conflict,
      private.worker_shift_block(w.id, t.id) block_reason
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
    case when a.block_reason is null then 'eligible' else 'ineligible' end eligibility_status,
    coalesce(a.block_reason, 'Qualified, compliant and available') eligibility_reason
  from assessed a
  order by case when a.block_reason is null then 0 else 1 end, match_score desc, a.display_name;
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
  open_count integer;
  worker_pay numeric;
  booking_pay numeric;
  reason text;
begin
  select b.agency_id, b.job_role_id, b.pay_rate
  into target_agency, target_role, booking_pay
  from public.bookings b
  where b.id = p_booking_id
    and (select private.has_agency_role(b.agency_id, array['owner', 'admin', 'scheduler']))
  for update of b;

  if target_agency is null then raise exception 'Booking not found or scheduler access required'; end if;
  reason := private.worker_shift_block(p_worker_id, p_booking_id);
  if reason is not null then raise exception '%', reason; end if;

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

  update public.shift_offers
  set status = 'withdrawn', responded_at = now()
  where shift_position_id = target_position and status = 'pending';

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
  metres numeric;
begin
  if p_action not in ('clock_in', 'clock_out') then raise exception 'Unsupported clock action'; end if;

  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.role = 'worker' and m.status = 'active'
  order by m.id limit 1;
  if member.worker_id is null then raise exception 'Active worker account required'; end if;

  select sp.id, sp.agency_id, sp.booking_id, sp.status, sp.assigned_worker_id, sp.pay_rate,
         b.starts_at, b.ends_at, b.break_minutes, b.pay_rate as booking_pay, b.charge_rate, b.client_id,
         v.latitude, v.longitude, v.geofence_radius_metres
  into shift_row
  from public.shift_positions sp
  join public.bookings b on b.id = sp.booking_id
  join public.venues v on v.id = b.venue_id
  where sp.id = p_shift_position_id
  for update of sp;

  if shift_row.id is null or shift_row.assigned_worker_id <> member.worker_id
    or shift_row.agency_id <> member.agency_id then raise exception 'Shift is not assigned to this worker'; end if;
  if shift_row.status not in ('assigned', 'completed') then raise exception 'Shift cannot be clocked in its current state'; end if;

  if p_action = 'clock_in' then
    if now() < shift_row.starts_at - interval '4 hours' or now() > shift_row.ends_at + interval '12 hours'
      then raise exception 'Clock-in is outside the permitted shift window'; end if;
    if shift_row.latitude is null or shift_row.longitude is null then
      raise exception 'This venue needs a map pin before anyone can clock in.';
    end if;
    if not p_location_consent or p_latitude is null or p_longitude is null then
      raise exception 'Share your location to clock in.';
    end if;
    metres := private.distance_metres(shift_row.latitude, shift_row.longitude, p_latitude, p_longitude);
    if metres > shift_row.geofence_radius_metres then
      raise exception 'Clock in from the venue. You are outside the allowed area.';
    end if;

    insert into public.attendance_records
      (agency_id, shift_position_id, worker_id, clocked_in_at, clock_in_location, location_consent, status)
    values
      (member.agency_id, shift_row.id, member.worker_id, now(),
       jsonb_build_object('latitude', p_latitude, 'longitude', p_longitude, 'distanceMetres', round(metres)),
       true, 'clocked_in')
    on conflict (shift_position_id) do update
      set clocked_in_at = coalesce(public.attendance_records.clocked_in_at, excluded.clocked_in_at),
          clock_in_location = coalesce(public.attendance_records.clock_in_location, excluded.clock_in_location),
          location_consent = true,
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
      clock_out_location = case when p_location_consent and p_latitude is not null then jsonb_build_object('latitude', p_latitude, 'longitude', p_longitude) else clock_out_location end,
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

create or replace function public.expire_and_cascade_offers()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  changed integer := 0;
  expired_count integer;
  pos record;
  next_worker bigint;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
  order by m.id limit 1;
  if member.id is null then raise exception 'Active account required'; end if;

  update public.shift_offers
  set status = 'expired', responded_at = now()
  where agency_id = member.agency_id and status = 'pending' and expires_at is not null and expires_at <= now();
  get diagnostics expired_count = row_count;
  changed := expired_count;

  for pos in
    select sp.id, sp.booking_id
    from public.shift_positions sp
    where sp.agency_id = member.agency_id
      and sp.status = 'offered'
      and sp.assigned_worker_id is null
      and not exists (
        select 1 from public.shift_offers o
        where o.shift_position_id = sp.id and o.status = 'pending'
      )
  loop
    select w.id into next_worker
    from public.workers w
    where w.agency_id = member.agency_id
      and private.worker_shift_block(w.id, pos.booking_id) is null
      and not exists (
        select 1 from public.shift_offers o
        where o.shift_position_id = pos.id and o.worker_id = w.id
      )
    order by w.reliability_score desc nulls last, w.display_name
    limit 1;

    if next_worker is null then
      update public.shift_positions set status = 'open' where id = pos.id and status = 'offered';
    else
      insert into public.shift_offers (agency_id, shift_position_id, worker_id, status, expires_at)
      values (member.agency_id, pos.id, next_worker, 'pending', now() + interval '4 hours');
    end if;
    changed := changed + 1;
  end loop;
  return changed;
end;
$$;

create or replace function public.offer_shift(p_booking_id bigint, p_worker_id bigint, p_hours integer default 4)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_position bigint;
  target_agency bigint;
  reason text;
  offer_id bigint;
begin
  if p_hours < 1 or p_hours > 72 then raise exception 'Offer expiry must be between 1 and 72 hours'; end if;
  select b.agency_id into target_agency
  from public.bookings b
  where b.id = p_booking_id
    and (select private.has_agency_role(b.agency_id, array['owner', 'admin', 'scheduler']))
  for update of b;
  if target_agency is null then raise exception 'Booking not found or scheduler access required'; end if;

  perform public.expire_and_cascade_offers();
  reason := private.worker_shift_block(p_worker_id, p_booking_id);
  if reason is not null then raise exception '%', reason; end if;

  select sp.id into target_position
  from public.shift_positions sp
  where sp.booking_id = p_booking_id
    and sp.status in ('open', 'offered')
    and sp.assigned_worker_id is null
    and not exists (
      select 1 from public.shift_offers o
      where o.shift_position_id = sp.id and o.status = 'pending'
    )
  order by sp.position_number
  for update of sp skip locked
  limit 1;
  if target_position is null then raise exception 'No open position remains'; end if;

  insert into public.shift_offers (agency_id, shift_position_id, worker_id, status, expires_at)
  values (target_agency, target_position, p_worker_id, 'pending', now() + make_interval(hours => p_hours))
  returning id into offer_id;

  update public.shift_positions set status = 'offered' where id = target_position and status = 'open';
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (target_agency, (select auth.uid()), 'shift_offer', offer_id::text, 'offered',
    jsonb_build_object('booking_id', p_booking_id, 'worker_id', p_worker_id, 'hours', p_hours));
  return offer_id;
end;
$$;

create or replace function public.respond_to_shift_offer(p_offer_id bigint, p_decision text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  offer public.shift_offers%rowtype;
  booking_id bigint;
  booking_pay numeric;
  target_role bigint;
  worker_pay numeric;
  open_count integer;
  reason text;
begin
  if p_decision not in ('accept', 'decline') then raise exception 'Unsupported offer decision'; end if;
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.role = 'worker' and m.status = 'active'
  order by m.id limit 1;
  select * into offer from public.shift_offers o where o.id = p_offer_id for update;
  if member.worker_id is null or offer.id is null or offer.worker_id <> member.worker_id or offer.agency_id <> member.agency_id then
    raise exception 'This offer is no longer open';
  end if;
  if offer.status <> 'pending' then raise exception 'This offer is no longer open'; end if;
  if offer.expires_at is not null and offer.expires_at <= now() then
    update public.shift_offers set status = 'expired', responded_at = now() where id = offer.id;
    perform public.expire_and_cascade_offers();
    raise exception 'This offer has expired';
  end if;

  if p_decision = 'decline' then
    update public.shift_offers set status = 'declined', responded_at = now() where id = offer.id;
    perform public.expire_and_cascade_offers();
    return 'declined';
  end if;

  select b.id, b.pay_rate, b.job_role_id into booking_id, booking_pay, target_role
  from public.shift_positions sp
  join public.bookings b on b.id = sp.booking_id
  where sp.id = offer.shift_position_id
  for update of sp;
  reason := private.worker_shift_block(member.worker_id, booking_id);
  if reason is not null then raise exception '%', reason; end if;

  select wr.pay_rate into worker_pay
  from public.worker_roles wr
  where wr.worker_id = member.worker_id and wr.job_role_id = target_role;

  update public.shift_positions
  set status = 'assigned', assigned_worker_id = member.worker_id, assigned_at = now(),
      pay_rate = coalesce(worker_pay, booking_pay)
  where id = offer.shift_position_id and status in ('open', 'offered') and assigned_worker_id is null;
  if not found then raise exception 'No open position remains'; end if;

  update public.shift_offers set status = 'accepted', responded_at = now() where id = offer.id;
  update public.shift_offers
  set status = 'withdrawn', responded_at = now()
  where shift_position_id = offer.shift_position_id and status = 'pending' and id <> offer.id;

  select count(*) into open_count from public.shift_positions
  where booking_id = booking_id and status in ('open', 'offered');
  update public.bookings
  set status = case when open_count = 0 then 'fully_staffed' else 'partially_filled' end, updated_at = now()
  where id = booking_id;

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'shift_offer', offer.id::text, 'accepted',
    jsonb_build_object('shift_position_id', offer.shift_position_id, 'pay_rate', coalesce(worker_pay, booking_pay)));
  return 'accepted';
end;
$$;

create or replace function public.get_my_shift_offers()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.role = 'worker' and m.status = 'active'
  order by m.id limit 1;
  if member.worker_id is null then raise exception 'Active worker account required'; end if;
  perform public.expire_and_cascade_offers();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', o.id,
      'status', o.status,
      'expiresAt', o.expires_at,
      'client', c.company_name,
      'venue', v.name,
      'role', jr.name,
      'startsAt', b.starts_at,
      'endsAt', b.ends_at,
      'payRate', coalesce(sp.pay_rate, wr.pay_rate, b.pay_rate)
    ) order by o.expires_at nulls last)
    from public.shift_offers o
    join public.shift_positions sp on sp.id = o.shift_position_id
    join public.bookings b on b.id = sp.booking_id
    join public.clients c on c.id = b.client_id
    join public.venues v on v.id = b.venue_id
    join public.job_roles jr on jr.id = b.job_role_id
    left join public.worker_roles wr on wr.worker_id = o.worker_id and wr.job_role_id = b.job_role_id
    where o.worker_id = member.worker_id
      and o.status in ('pending', 'accepted', 'declined', 'expired')
      and o.offered_at > now() - interval '14 days'
  ), '[]'::jsonb);
end;
$$;

revoke all on function private.distance_metres(numeric, numeric, numeric, numeric) from public, anon, authenticated;
revoke all on function private.worker_shift_block(bigint, bigint) from public, anon, authenticated;
grant execute on function private.worker_shift_block(bigint, bigint) to authenticated;

revoke all on function public.expire_and_cascade_offers() from public, anon;
revoke all on function public.offer_shift(bigint, bigint, integer) from public, anon;
revoke all on function public.respond_to_shift_offer(bigint, text) from public, anon;
revoke all on function public.get_my_shift_offers() from public, anon;
grant execute on function public.expire_and_cascade_offers() to authenticated;
grant execute on function public.offer_shift(bigint, bigint, integer) to authenticated;
grant execute on function public.respond_to_shift_offer(bigint, text) to authenticated;
grant execute on function public.get_my_shift_offers() to authenticated;
