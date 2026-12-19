-- Role default rates, copied and repeated bookings, multi-worker offers,
-- client booking requests, and distance ranking. Builds on 202612171000.

alter table public.job_roles
  add column default_pay_rate numeric(10,2),
  add column default_charge_rate numeric(10,2),
  add constraint job_roles_default_pay_nonnegative check (default_pay_rate is null or default_pay_rate >= 0),
  add constraint job_roles_default_charge_nonnegative check (default_charge_rate is null or default_charge_rate >= 0);

alter table public.workers
  add column postcode text,
  add column latitude numeric(9,6),
  add column longitude numeric(9,6),
  add constraint workers_latitude_range check (latitude is null or latitude between -90 and 90),
  add constraint workers_longitude_range check (longitude is null or longitude between -180 and 180);

create table public.booking_requests (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  client_id bigint not null references public.clients(id) on delete cascade,
  venue_id bigint not null references public.venues(id) on delete restrict,
  job_role_id bigint not null references public.job_roles(id) on delete restrict,
  requested_by uuid references public.profiles(id) on delete set null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  break_minutes integer not null default 0 check (break_minutes >= 0),
  workers_required integer not null check (workers_required between 1 and 50),
  notes text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  decline_reason text,
  booking_id bigint references public.bookings(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create index booking_requests_agency_idx on public.booking_requests (agency_id, status, created_at desc);
alter table public.booking_requests enable row level security;

create policy booking_requests_staff_select on public.booking_requests
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])));

create policy booking_requests_client_select on public.booking_requests
  for select to authenticated
  using (client_id = (select private.current_client_id(agency_id)));

grant select on public.booking_requests to authenticated;
grant usage, select on sequence public.booking_requests_id_seq to authenticated;

create or replace function private.notify_offer_withdrawn()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'withdrawn' and old.status = 'pending' and exists (
    select 1 from public.shift_positions sp
    where sp.id = new.shift_position_id and sp.status = 'assigned'
  ) then
    perform private.notify_worker(
      new.agency_id, new.worker_id, 'offer', 'Offer closed',
      'Someone else accepted this shift.', '/employee/offers'
    );
  end if;
  return new;
end;
$$;
revoke all on function private.notify_offer_withdrawn() from public, anon, authenticated;

create trigger shift_offers_withdraw_notify
after update of status on public.shift_offers
for each row execute function private.notify_offer_withdrawn();

drop function public.get_assignment_candidates(bigint);

create function public.get_assignment_candidates(p_booking_id bigint)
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
  eligibility_reason text,
  distance_miles numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  with target as (
    select b.*, v.latitude as venue_lat, v.longitude as venue_lng,
      (b.starts_at at time zone a.timezone)::date as shift_date
    from public.bookings b
    join public.agencies a on a.id = b.agency_id
    join public.venues v on v.id = b.venue_id
    where b.id = p_booking_id
      and (select private.has_agency_role(b.agency_id, array['owner', 'admin', 'scheduler']))
  ), assessed as (
    select
      w.id worker_id,
      w.display_name,
      w.employee_number,
      w.reliability_score,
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
      exists (
        select 1 from public.shift_offers o
        join public.shift_positions sp on sp.id = o.shift_position_id
        where sp.booking_id = t.id and o.worker_id = w.id and o.status = 'declined'
      ) declined_offer,
      case
        when w.latitude is null or w.longitude is null or t.venue_lat is null or t.venue_lng is null then null
        else round((3958.8 * acos(least(1.0, greatest(-1.0,
          cos(radians(t.venue_lat::float8)) * cos(radians(w.latitude::float8)) * cos(radians(w.longitude::float8) - radians(t.venue_lng::float8))
          + sin(radians(t.venue_lat::float8)) * sin(radians(w.latitude::float8))
        ))))::numeric, 1)
      end distance_miles,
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
    case
      when a.declined_offer then 'declined'
      when a.block_reason is null then 'eligible'
      else 'ineligible'
    end eligibility_status,
    case
      when a.declined_offer then 'Declined this shift'
      else coalesce(a.block_reason, 'Qualified, compliant and available')
    end eligibility_reason,
    a.distance_miles
  from assessed a
  order by
    case when a.declined_offer or a.block_reason is not null then 1 else 0 end,
    a.distance_miles nulls last,
    a.reliability_score desc nulls last,
    a.display_name;
$$;

create or replace function public.copy_booking(p_booking_id bigint, p_starts_at timestamptz, p_ends_at timestamptz)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  booking public.bookings%rowtype;
  copy_id bigint;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin', 'scheduler')
  order by m.id limit 1;
  if member.id is null then raise exception 'Scheduler access required'; end if;
  perform private.assert_agency_writable(member.agency_id);
  select * into booking from public.bookings b where b.id = p_booking_id and b.agency_id = member.agency_id;
  if booking.id is null then raise exception 'Booking not found'; end if;
  if p_ends_at <= p_starts_at then raise exception 'The shift must end after it starts'; end if;
  if p_ends_at - p_starts_at > interval '16 hours' then raise exception 'A shift can be at most 16 hours'; end if;
  if p_starts_at <= now() then raise exception 'Choose a shift that starts in the future'; end if;
  insert into public.bookings (
    agency_id, client_id, venue_id, job_role_id, status, starts_at, ends_at, break_minutes,
    workers_required, pay_rate, charge_rate, uniform_requirements, description, recurrence_group
  ) values (
    booking.agency_id, booking.client_id, booking.venue_id, booking.job_role_id, 'unfilled',
    p_starts_at, p_ends_at, booking.break_minutes, booking.workers_required, booking.pay_rate,
    booking.charge_rate, booking.uniform_requirements, 'Copied in ShiftPilot', booking.recurrence_group
  ) returning id into copy_id;
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'booking', copy_id::text, 'copied', jsonb_build_object('source_id', booking.id));
  return copy_id;
end;
$$;

create or replace function public.repeat_booking(p_booking_id bigint, p_weeks integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  booking public.bookings%rowtype;
  group_id uuid;
  n integer;
  made integer := 0;
  copy_id bigint;
begin
  if p_weeks is null or p_weeks < 1 or p_weeks > 12 then
    raise exception 'Repeat for between 1 and 12 weeks';
  end if;
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin', 'scheduler')
  order by m.id limit 1;
  if member.id is null then raise exception 'Scheduler access required'; end if;
  perform private.assert_agency_writable(member.agency_id);
  select * into booking from public.bookings b where b.id = p_booking_id and b.agency_id = member.agency_id;
  if booking.id is null then raise exception 'Booking not found'; end if;
  if booking.status = 'cancelled' then raise exception 'A cancelled booking cannot be repeated'; end if;
  group_id := coalesce(booking.recurrence_group, gen_random_uuid());
  update public.bookings set recurrence_group = group_id, updated_at = now() where id = booking.id and recurrence_group is null;
  for n in 1..p_weeks loop
    if booking.starts_at + make_interval(weeks => n) <= now() then
      continue;
    end if;
    insert into public.bookings (
      agency_id, client_id, venue_id, job_role_id, status, starts_at, ends_at, break_minutes,
      workers_required, pay_rate, charge_rate, uniform_requirements, description, recurrence_group
    ) values (
      booking.agency_id, booking.client_id, booking.venue_id, booking.job_role_id, 'unfilled',
      booking.starts_at + make_interval(weeks => n),
      booking.ends_at + make_interval(weeks => n),
      booking.break_minutes, booking.workers_required, booking.pay_rate, booking.charge_rate,
      booking.uniform_requirements, 'Repeated in ShiftPilot', group_id
    ) returning id into copy_id;
    made := made + 1;
  end loop;
  if made = 0 then raise exception 'Those weeks are already in the past'; end if;
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'booking', booking.id::text, 'repeated', jsonb_build_object('weeks', made, 'group', group_id));
  return made;
end;
$$;

create or replace function public.offer_workers(p_booking_id bigint, p_worker_ids bigint[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  booking public.bookings%rowtype;
  position_id bigint;
  chosen bigint;
  chosen_ids bigint[];
  reason text;
  worker_name text;
  offered integer := 0;
  expires_at timestamptz;
begin
  if p_worker_ids is null or cardinality(p_worker_ids) < 1 then
    raise exception 'Choose at least one worker';
  end if;
  if cardinality(p_worker_ids) > 20 then
    raise exception 'Offer at most 20 workers at once';
  end if;
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin', 'scheduler')
  order by m.id limit 1;
  if member.id is null then raise exception 'Scheduler access required'; end if;
  perform private.assert_agency_writable(member.agency_id);
  select * into booking from public.bookings b where b.id = p_booking_id and b.agency_id = member.agency_id for update;
  if booking.id is null then raise exception 'Booking not found'; end if;
  if booking.status not in ('unfilled', 'partially_filled') then
    raise exception 'This booking has no open place';
  end if;
  select sp.id into position_id from public.shift_positions sp
  where sp.booking_id = booking.id and sp.status in ('open', 'offered') and sp.assigned_worker_id is null
  order by sp.position_number
  limit 1
  for update;
  if position_id is null then raise exception 'No open place remains'; end if;
  expires_at := least(now() + interval '4 hours', booking.starts_at);
  if expires_at <= now() then raise exception 'This shift has already started'; end if;
  select array(select distinct unnest(p_worker_ids)) into chosen_ids;

  foreach chosen in array chosen_ids loop
    select w.display_name into worker_name from public.workers w
    where w.id = chosen and w.agency_id = member.agency_id;
    if worker_name is null then raise exception 'Choose workers from this agency'; end if;
    if exists (
      select 1 from public.shift_offers o where o.shift_position_id = position_id and o.worker_id = chosen
    ) then
      raise exception 'This worker has already had an offer for this shift';
    end if;
    reason := private.worker_shift_block(chosen, booking.id);
    if reason is not null then raise exception '%', worker_name || ': ' || reason; end if;
    insert into public.shift_offers (agency_id, shift_position_id, worker_id, status, expires_at)
    values (member.agency_id, position_id, chosen, 'pending', expires_at);
    offered := offered + 1;
  end loop;

  update public.shift_positions set status = 'offered' where id = position_id and status = 'open';
  update public.bookings set status = 'partially_filled', updated_at = now()
  where id = booking.id and status = 'unfilled' and exists (
    select 1 from public.shift_positions sp where sp.booking_id = booking.id and sp.status = 'assigned'
  );
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'booking', booking.id::text, 'offered',
    jsonb_build_object('position_id', position_id, 'workers', p_worker_ids, 'count', offered));
  return offered;
end;
$$;

create or replace function public.submit_booking_request(
  p_venue_id bigint,
  p_role_id bigint,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_workers integer,
  p_break_minutes integer,
  p_notes text
) returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  request_id bigint;
  tz text;
  stamp text;
  notes text;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'client' and m.client_id is not null
  order by m.id limit 1;
  if member.id is null then raise exception 'Client access required'; end if;
  if p_ends_at <= p_starts_at then raise exception 'The shift must end after it starts'; end if;
  if p_ends_at - p_starts_at > interval '16 hours' then raise exception 'A shift can be at most 16 hours'; end if;
  if p_starts_at <= now() then raise exception 'Choose a shift that starts in the future'; end if;
  if p_workers is null or p_workers < 1 or p_workers > 50 then raise exception 'Headcount must be between 1 and 50'; end if;
  if p_break_minutes is null or p_break_minutes < 0 or p_break_minutes > 180 then raise exception 'Break must be between 0 and 180 minutes'; end if;
  if not exists (
    select 1 from public.venues v where v.id = p_venue_id and v.client_id = member.client_id and v.agency_id = member.agency_id
  ) then raise exception 'Choose a venue for your account'; end if;
  if not exists (
    select 1 from public.job_roles r where r.id = p_role_id and r.agency_id = member.agency_id and r.active
  ) then raise exception 'Choose an active role'; end if;
  notes := nullif(btrim(coalesce(p_notes, '')), '');
  if notes is not null and length(notes) > 500 then raise exception 'The note is too long'; end if;
  insert into public.booking_requests (
    agency_id, client_id, venue_id, job_role_id, requested_by, starts_at, ends_at,
    break_minutes, workers_required, notes
  ) values (
    member.agency_id, member.client_id, p_venue_id, p_role_id, (select auth.uid()),
    p_starts_at, p_ends_at, p_break_minutes, p_workers, notes
  ) returning id into request_id;
  select a.timezone into tz from public.agencies a where a.id = member.agency_id;
  stamp := private.format_shift_stamp(p_starts_at, tz);
  insert into public.notifications (agency_id, user_id, type, title, body, action_url)
  select member.agency_id, m.user_id, 'request', 'Booking request',
    'A client asked for staff on ' || stamp || '.',
    '/agency/bookings'
  from public.agency_memberships m
  where m.agency_id = member.agency_id and m.status = 'active' and m.role in ('owner', 'admin', 'scheduler');
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'booking_request', request_id::text, 'submitted',
    jsonb_build_object('venue_id', p_venue_id, 'role_id', p_role_id, 'workers', p_workers));
  return request_id;
end;
$$;

create or replace function public.approve_booking_request(p_request_id bigint, p_pay numeric, p_charge numeric)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  request public.booking_requests%rowtype;
  created_id bigint;
  tz text;
  stamp text;
begin
  if p_pay is null or p_pay < 0 or p_pay > 500 then raise exception 'Enter a pay rate'; end if;
  if p_charge is null or p_charge < 0 or p_charge > 1000 then raise exception 'Enter a charge rate'; end if;
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin', 'scheduler')
  order by m.id limit 1;
  if member.id is null then raise exception 'Scheduler access required'; end if;
  perform private.assert_agency_writable(member.agency_id);
  select * into request from public.booking_requests r where r.id = p_request_id and r.agency_id = member.agency_id for update;
  if request.id is null then raise exception 'Request not found'; end if;
  if request.status <> 'pending' then raise exception 'This request has already been answered'; end if;
  if request.starts_at <= now() then raise exception 'This request is in the past'; end if;
  insert into public.bookings (
    agency_id, client_id, venue_id, requested_by, job_role_id, status, starts_at, ends_at,
    break_minutes, workers_required, pay_rate, charge_rate, description
  ) values (
    request.agency_id, request.client_id, request.venue_id, request.requested_by, request.job_role_id, 'unfilled',
    request.starts_at, request.ends_at, request.break_minutes, request.workers_required, p_pay, p_charge,
    coalesce(request.notes, 'Approved from a client request')
  ) returning id into created_id;
  update public.booking_requests
  set status = 'approved', booking_id = created_id, updated_at = now()
  where id = request.id;
  select a.timezone into tz from public.agencies a where a.id = member.agency_id;
  stamp := private.format_shift_stamp(request.starts_at, tz);
  insert into public.notifications (agency_id, user_id, type, title, body, action_url)
  select request.agency_id, m.user_id, 'approval', 'Booking request approved',
    'Your request for ' || stamp || ' is now a booking.',
    '/client/bookings'
  from public.agency_memberships m
  where m.agency_id = request.agency_id and m.client_id = request.client_id and m.role = 'client' and m.status = 'active';
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'booking_request', request.id::text, 'approved',
    jsonb_build_object('booking_id', created_id, 'pay', p_pay, 'charge', p_charge));
  return created_id;
end;
$$;

create or replace function public.decline_booking_request(p_request_id bigint, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  request public.booking_requests%rowtype;
  reason text;
begin
  reason := nullif(btrim(p_reason), '');
  if reason is null then raise exception 'Give a reason for declining'; end if;
  if length(reason) > 240 then raise exception 'The reason is too long'; end if;
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin', 'scheduler')
  order by m.id limit 1;
  if member.id is null then raise exception 'Scheduler access required'; end if;
  perform private.assert_agency_writable(member.agency_id);
  select * into request from public.booking_requests r where r.id = p_request_id and r.agency_id = member.agency_id for update;
  if request.id is null then raise exception 'Request not found'; end if;
  if request.status <> 'pending' then raise exception 'This request has already been answered'; end if;
  update public.booking_requests
  set status = 'declined', decline_reason = reason, updated_at = now()
  where id = request.id;
  insert into public.notifications (agency_id, user_id, type, title, body, action_url)
  select request.agency_id, m.user_id, 'request', 'Booking request declined',
    reason, '/client/bookings'
  from public.agency_memberships m
  where m.agency_id = request.agency_id and m.client_id = request.client_id and m.role = 'client' and m.status = 'active';
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'booking_request', request.id::text, 'declined', jsonb_build_object('reason', reason));
  return 'declined';
end;
$$;

revoke all on function public.copy_booking(bigint, timestamptz, timestamptz) from public, anon;
revoke all on function public.repeat_booking(bigint, integer) from public, anon;
revoke all on function public.offer_workers(bigint, bigint[]) from public, anon;
revoke all on function public.submit_booking_request(bigint, bigint, timestamptz, timestamptz, integer, integer, text) from public, anon;
revoke all on function public.approve_booking_request(bigint, numeric, numeric) from public, anon;
revoke all on function public.decline_booking_request(bigint, text) from public, anon;
grant execute on function public.get_assignment_candidates(bigint) to authenticated;
grant execute on function public.copy_booking(bigint, timestamptz, timestamptz) to authenticated;
grant execute on function public.repeat_booking(bigint, integer) to authenticated;
grant execute on function public.offer_workers(bigint, bigint[]) to authenticated;
grant execute on function public.submit_booking_request(bigint, bigint, timestamptz, timestamptz, integer, integer, text) to authenticated;
grant execute on function public.approve_booking_request(bigint, numeric, numeric) to authenticated;
grant execute on function public.decline_booking_request(bigint, text) to authenticated;
