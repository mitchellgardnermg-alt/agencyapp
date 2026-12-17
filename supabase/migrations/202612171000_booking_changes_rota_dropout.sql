-- Edit and cancel bookings, worker drop-out, in-app notifications, and
-- invoice lines stamped in the agency's time zone. Does not replace the
-- offer cascade from 202612162300; drop-out calls it.

alter table public.agencies
  add column dropout_cutoff_hours integer not null default 12
  check (dropout_cutoff_hours between 0 and 72);

create or replace function private.format_shift_stamp(p_at timestamptz, p_zone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select to_char(p_at at time zone p_zone, 'FMDD') || ' ' ||
    (array['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'])[extract(month from (p_at at time zone p_zone))::integer] || ' ' ||
    to_char(p_at at time zone p_zone, 'YYYY HH24:MI');
$$;
revoke all on function private.format_shift_stamp(timestamptz, text) from public, anon, authenticated;

create or replace function private.notify_user(
  p_agency bigint,
  p_user uuid,
  p_type text,
  p_title text,
  p_body text,
  p_url text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user is null then
    return;
  end if;
  insert into public.notifications (agency_id, user_id, type, title, body, action_url)
  values (p_agency, p_user, p_type, p_title, p_body, p_url);
end;
$$;
revoke all on function private.notify_user(bigint, uuid, text, text, text, text) from public, anon, authenticated;

create or replace function private.notify_worker(
  p_agency bigint,
  p_worker bigint,
  p_type text,
  p_title text,
  p_body text,
  p_url text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
begin
  select m.user_id into uid
  from public.agency_memberships m
  where m.agency_id = p_agency and m.worker_id = p_worker and m.status = 'active' and m.user_id is not null
  limit 1;
  perform private.notify_user(p_agency, uid, p_type, p_title, p_body, p_url);
end;
$$;
revoke all on function private.notify_worker(bigint, bigint, text, text, text, text) from public, anon, authenticated;

create or replace function private.refresh_booking_staffing(p_booking_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current text;
  open_count integer;
  assigned_count integer;
begin
  select status into current from public.bookings where id = p_booking_id;
  if current in ('cancelled', 'completed') then
    return;
  end if;
  select
    count(*) filter (where status in ('open', 'offered')),
    count(*) filter (where status in ('assigned', 'completed'))
  into open_count, assigned_count
  from public.shift_positions
  where booking_id = p_booking_id and status <> 'cancelled';
  update public.bookings
  set status = case
      when assigned_count > 0 and open_count = 0 then 'fully_staffed'
      when assigned_count > 0 then 'partially_filled'
      else 'unfilled'
    end,
    updated_at = now()
  where id = p_booking_id;
end;
$$;
revoke all on function private.refresh_booking_staffing(bigint) from public, anon, authenticated;

create or replace function private.notify_shift_offer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  start_at timestamptz;
  tz text;
begin
  if new.status <> 'pending' then
    return new;
  end if;
  select b.starts_at, a.timezone into start_at, tz
  from public.shift_positions sp
  join public.bookings b on b.id = sp.booking_id
  join public.agencies a on a.id = b.agency_id
  where sp.id = new.shift_position_id;
  perform private.notify_worker(
    new.agency_id,
    new.worker_id,
    'offer',
    'Shift offer',
    'You have a shift offer for ' || coalesce(private.format_shift_stamp(start_at, tz), 'a new shift') || '.',
    '/employee/offers'
  );
  return new;
end;
$$;
revoke all on function private.notify_shift_offer() from public, anon, authenticated;

create trigger shift_offers_notify
after insert on public.shift_offers
for each row execute function private.notify_shift_offer();

create or replace function private.notify_timesheet_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is not distinct from old.status then
    return new;
  end if;
  if new.status in ('client_approved', 'admin_approved', 'client_disputed') then
    perform private.notify_worker(
      new.agency_id,
      new.worker_id,
      'timesheet',
      case new.status
        when 'client_approved' then 'Hours approved'
        when 'admin_approved' then 'Timesheet locked'
        else 'Hours queried'
      end,
      'Open earnings to see the latest timesheet.',
      '/employee/earnings'
    );
  end if;
  return new;
end;
$$;
revoke all on function private.notify_timesheet_change() from public, anon, authenticated;

create trigger timesheets_notify
after update of status on public.timesheets
for each row execute function private.notify_timesheet_change();

create or replace function private.notify_invoice_issued()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'sent' and old.status is distinct from 'sent' then
    insert into public.notifications (agency_id, user_id, type, title, body, action_url)
    select new.agency_id, m.user_id, 'invoice', 'Invoice issued',
      new.invoice_number || ' is ready to view.',
      '/client/invoices'
    from public.agency_memberships m
    where m.agency_id = new.agency_id and m.client_id = new.client_id and m.role = 'client' and m.status = 'active';
  end if;
  return new;
end;
$$;
revoke all on function private.notify_invoice_issued() from public, anon, authenticated;

create trigger invoices_notify
after update of status on public.invoices
for each row execute function private.notify_invoice_issued();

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
      exists (
        select 1 from public.shift_offers o
        join public.shift_positions sp on sp.id = o.shift_position_id
        where sp.booking_id = t.id and o.worker_id = w.id and o.status = 'declined'
      ) declined_offer,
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
    end eligibility_reason
  from assessed a
  order by case when a.declined_offer or a.block_reason is not null then 1 else 0 end, match_score desc, a.display_name;
$$;

create or replace function public.update_booking(
  p_booking_id bigint,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_job_role_id bigint,
  p_venue_id bigint,
  p_workers_required integer
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  booking public.bookings%rowtype;
  tz text;
  stamp text;
  live_n integer;
  max_n integer;
  extra bigint;
  offer_worker bigint;
  assigned_worker bigint;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin', 'scheduler')
  order by m.id limit 1;
  if member.id is null then raise exception 'Scheduler access required'; end if;
  perform private.assert_agency_writable(member.agency_id);
  select * into booking from public.bookings b where b.id = p_booking_id and b.agency_id = member.agency_id;
  if booking.id is null then raise exception 'Booking not found'; end if;
  if booking.status in ('cancelled', 'completed', 'in_progress') then
    raise exception 'This booking can no longer be changed';
  end if;
  if exists (
    select 1 from public.attendance_records ar
    join public.shift_positions sp on sp.id = ar.shift_position_id
    where sp.booking_id = booking.id and ar.clocked_in_at is not null
  ) then
    raise exception 'This shift has already started';
  end if;
  if p_ends_at <= p_starts_at then raise exception 'The shift must end after it starts'; end if;
  if p_ends_at - p_starts_at > interval '16 hours' then raise exception 'A shift can be at most 16 hours'; end if;
  if p_starts_at <= now() then raise exception 'Choose a shift that starts in the future'; end if;
  if p_workers_required is null or p_workers_required < 1 or p_workers_required > 50 then
    raise exception 'Headcount must be between 1 and 50';
  end if;
  if not exists (
    select 1 from public.venues v
    where v.id = p_venue_id and v.client_id = booking.client_id and v.agency_id = member.agency_id
  ) then
    raise exception 'Choose a venue for this client';
  end if;
  if not exists (
    select 1 from public.job_roles r
    where r.id = p_job_role_id and r.agency_id = member.agency_id and r.active
  ) then
    raise exception 'Choose an active role';
  end if;

  select count(*) into live_n from public.shift_positions sp where sp.booking_id = booking.id and sp.status <> 'cancelled';
  while live_n > p_workers_required loop
    extra := null;
    select sp.id into extra from public.shift_positions sp
    where sp.booking_id = booking.id and sp.status in ('open', 'offered')
    order by sp.position_number desc
    limit 1;
    if extra is null then
      raise exception 'Unassign workers before reducing the headcount';
    end if;
    for offer_worker in
      select o.worker_id from public.shift_offers o where o.shift_position_id = extra and o.status = 'pending'
    loop
      perform private.notify_worker(booking.agency_id, offer_worker, 'cancellation', 'Shift offer withdrawn', 'An offer was withdrawn because the headcount changed.', '/employee/offers');
    end loop;
    update public.shift_offers set status = 'withdrawn', responded_at = now()
    where shift_position_id = extra and status = 'pending';
    update public.shift_positions set status = 'cancelled' where id = extra;
    live_n := live_n - 1;
  end loop;

  if live_n < p_workers_required then
    select coalesce(max(position_number), 0) into max_n from public.shift_positions where booking_id = booking.id;
    insert into public.shift_positions (agency_id, booking_id, position_number)
    select booking.agency_id, booking.id, n
    from generate_series(max_n + 1, max_n + (p_workers_required - live_n)) as n;
  end if;

  update public.bookings
  set starts_at = p_starts_at,
      ends_at = p_ends_at,
      job_role_id = p_job_role_id,
      venue_id = p_venue_id,
      workers_required = p_workers_required,
      updated_at = now()
  where id = booking.id;
  perform private.refresh_booking_staffing(booking.id);

  select a.timezone into tz from public.agencies a where a.id = booking.agency_id;
  stamp := private.format_shift_stamp(p_starts_at, tz);
  if booking.starts_at is distinct from p_starts_at
    or booking.ends_at is distinct from p_ends_at
    or booking.job_role_id is distinct from p_job_role_id
    or booking.venue_id is distinct from p_venue_id
  then
    for assigned_worker in
      select sp.assigned_worker_id from public.shift_positions sp
      where sp.booking_id = booking.id and sp.assigned_worker_id is not null and sp.status = 'assigned'
    loop
      perform private.notify_worker(
        booking.agency_id, assigned_worker, 'booking_change', 'Your shift changed',
        'A shift you are on is now ' || stamp || '.',
        '/employee/schedule'
      );
    end loop;
  end if;

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, old_data, new_data)
  values (
    booking.agency_id, (select auth.uid()), 'booking', booking.id::text, 'updated',
    jsonb_build_object('starts_at', booking.starts_at, 'ends_at', booking.ends_at, 'job_role_id', booking.job_role_id, 'venue_id', booking.venue_id, 'workers_required', booking.workers_required),
    jsonb_build_object('starts_at', p_starts_at, 'ends_at', p_ends_at, 'job_role_id', p_job_role_id, 'venue_id', p_venue_id, 'workers_required', p_workers_required)
  );
  return 'updated';
end;
$$;

create or replace function public.cancel_booking(p_booking_id bigint, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  booking public.bookings%rowtype;
  tz text;
  stamp text;
  reason text;
  affected bigint;
begin
  reason := nullif(btrim(p_reason), '');
  if reason is null then raise exception 'Give a reason for cancelling'; end if;
  if length(reason) > 240 then raise exception 'The reason is too long'; end if;
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin', 'scheduler')
  order by m.id limit 1;
  if member.id is null then raise exception 'Scheduler access required'; end if;
  perform private.assert_agency_writable(member.agency_id);
  select * into booking from public.bookings b where b.id = p_booking_id and b.agency_id = member.agency_id;
  if booking.id is null then raise exception 'Booking not found'; end if;
  if booking.status = 'cancelled' then raise exception 'This booking is already cancelled'; end if;
  if booking.status in ('completed', 'in_progress') then raise exception 'This booking can no longer be cancelled'; end if;
  if exists (
    select 1 from public.attendance_records ar
    join public.shift_positions sp on sp.id = ar.shift_position_id
    where sp.booking_id = booking.id and ar.clocked_in_at is not null
  ) then
    raise exception 'This shift has already started';
  end if;

  select a.timezone into tz from public.agencies a where a.id = booking.agency_id;
  stamp := private.format_shift_stamp(booking.starts_at, tz);
  for affected in
    select sp.assigned_worker_id from public.shift_positions sp
    where sp.booking_id = booking.id and sp.assigned_worker_id is not null
    union
    select o.worker_id from public.shift_offers o
    join public.shift_positions sp on sp.id = o.shift_position_id
    where sp.booking_id = booking.id and o.status = 'pending'
  loop
    perform private.notify_worker(
      booking.agency_id, affected, 'cancellation', 'Shift cancelled',
      'A shift on ' || stamp || ' was cancelled. ' || reason,
      '/employee/schedule'
    );
  end loop;

  update public.shift_offers set status = 'withdrawn', responded_at = now()
  where status = 'pending' and shift_position_id in (select id from public.shift_positions where booking_id = booking.id);
  update public.shift_positions
  set status = 'cancelled', assigned_worker_id = null, assigned_at = null
  where booking_id = booking.id and status <> 'cancelled';
  update public.bookings
  set status = 'cancelled', cancellation_reason = reason, updated_at = now()
  where id = booking.id;
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (booking.agency_id, (select auth.uid()), 'booking', booking.id::text, 'cancelled', jsonb_build_object('reason', reason));
  return 'cancelled';
end;
$$;

create or replace function public.worker_drop_shift(p_position_id bigint, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  position public.shift_positions%rowtype;
  booking public.bookings%rowtype;
  reason text;
  cutoff integer;
  tz text;
  stamp text;
  worker_name text;
  late boolean := false;
  outcome text;
begin
  reason := nullif(btrim(p_reason), '');
  if reason is null then raise exception 'Give a reason for dropping the shift'; end if;
  if length(reason) > 240 then raise exception 'The reason is too long'; end if;
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'worker' and m.worker_id is not null
  order by m.id limit 1;
  if member.id is null then raise exception 'Worker access required'; end if;
  select * into position from public.shift_positions sp
  where sp.id = p_position_id and sp.agency_id = member.agency_id;
  if position.id is null then raise exception 'Shift not found'; end if;
  if position.assigned_worker_id is distinct from member.worker_id or position.status <> 'assigned' then
    raise exception 'This shift is not assigned to you';
  end if;
  select * into booking from public.bookings b where b.id = position.booking_id;
  if booking.status in ('cancelled', 'completed', 'in_progress') or booking.starts_at <= now() then
    raise exception 'This shift has already started';
  end if;
  if exists (
    select 1 from public.attendance_records ar
    where ar.shift_position_id = position.id and ar.clocked_in_at is not null
  ) then
    raise exception 'Clock out before leaving this shift';
  end if;

  select a.dropout_cutoff_hours, a.timezone into cutoff, tz from public.agencies a where a.id = booking.agency_id;
  late := coalesce(cutoff, 0) > 0 and booking.starts_at <= now() + make_interval(hours => cutoff);
  outcome := case when late then 'flagged' else 'dropped' end;
  if late then
    update public.workers
    set reliability_score = greatest(0, reliability_score - 5)
    where id = member.worker_id;
  end if;

  update public.shift_offers
  set status = 'withdrawn', responded_at = now()
  where shift_position_id = position.id and status in ('pending', 'accepted');
  update public.shift_positions
  set status = 'offered', assigned_worker_id = null, assigned_at = null
  where id = position.id;
  perform private.cascade_agency_offers(booking.agency_id);
  perform private.refresh_booking_staffing(booking.id);

  select w.display_name into worker_name from public.workers w where w.id = member.worker_id;
  stamp := private.format_shift_stamp(booking.starts_at, tz);
  insert into public.notifications (agency_id, user_id, type, title, body, action_url)
  select booking.agency_id, m.user_id, 'dropout',
    case when late then 'Late drop-out' else 'Worker dropped a shift' end,
    worker_name || ' left the shift on ' || stamp || '. ' || reason ||
      case when late then ' This was inside the drop-out cut-off.' else '' end,
    '/agency/bookings/' || booking.id::text
  from public.agency_memberships m
  where m.agency_id = booking.agency_id and m.status = 'active' and m.role in ('owner', 'admin', 'scheduler');

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (
    booking.agency_id, (select auth.uid()), 'booking', booking.id::text, 'worker_dropped',
    jsonb_build_object('worker_id', member.worker_id, 'position_id', position.id, 'reason', reason, 'late', late)
  );
  return outcome;
end;
$$;

create or replace function public.set_dropout_cutoff(p_hours integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
begin
  if p_hours is null or p_hours < 0 or p_hours > 72 then
    raise exception 'The cut-off must be between 0 and 72 hours';
  end if;
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin')
  order by m.id limit 1;
  if member.id is null then raise exception 'Admin access required'; end if;
  perform private.assert_agency_writable(member.agency_id);
  update public.agencies set dropout_cutoff_hours = p_hours, updated_at = now() where id = member.agency_id;
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'agency', member.agency_id::text, 'dropout_cutoff', jsonb_build_object('hours', p_hours));
end;
$$;

revoke all on function public.update_booking(bigint, timestamptz, timestamptz, bigint, bigint, integer) from public, anon;
revoke all on function public.cancel_booking(bigint, text) from public, anon;
revoke all on function public.worker_drop_shift(bigint, text) from public, anon;
revoke all on function public.set_dropout_cutoff(integer) from public, anon;
grant execute on function public.update_booking(bigint, timestamptz, timestamptz, bigint, bigint, integer) to authenticated;
grant execute on function public.cancel_booking(bigint, text) to authenticated;
grant execute on function public.worker_drop_shift(bigint, text) to authenticated;
grant execute on function public.set_dropout_cutoff(integer) to authenticated;

create or replace function public.raise_client_invoice(p_client_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  vat_percent numeric;
  tz text;
  invoice_id bigint;
  net_pence bigint := 0;
  line record;
  line_pence bigint;
  tax_pence bigint;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin', 'finance')
  order by m.id limit 1;
  if member.id is null then raise exception 'Finance access required'; end if;
  if not exists (
    select 1 from public.clients c where c.id = p_client_id and c.agency_id = member.agency_id
  ) then raise exception 'Client not found'; end if;
  if not exists (
    select 1 from public.timesheets t
    where t.client_id = p_client_id and t.agency_id = member.agency_id and t.status = 'admin_approved'
      and not exists (select 1 from public.invoice_items ii where ii.timesheet_id = t.id)
  ) then raise exception 'No locked timesheets are waiting to be invoiced'; end if;

  select a.vat_rate, a.timezone into vat_percent, tz from public.agencies a where a.id = member.agency_id;

  insert into public.invoices (agency_id, client_id, invoice_number, status, issue_date, due_date)
  values (
    member.agency_id, p_client_id, 'pending-' || gen_random_uuid()::text, 'draft',
    (now() at time zone tz)::date,
    ((now() at time zone tz)::date + 14)
  )
  returning id into invoice_id;
  update public.invoices set invoice_number = 'INV-' || lpad(invoice_id::text, 5, '0') where id = invoice_id;

  for line in
    select t.id, t.payable_minutes, t.charge_rate, w.display_name, b.starts_at
    from public.timesheets t
    join public.workers w on w.id = t.worker_id
    join public.bookings b on b.id = t.booking_id
    where t.client_id = p_client_id and t.agency_id = member.agency_id and t.status = 'admin_approved'
      and not exists (select 1 from public.invoice_items ii where ii.timesheet_id = t.id)
    order by b.starts_at, t.id
  loop
    line_pence := round((line.payable_minutes::numeric * round(line.charge_rate * 100)) / 60);
    net_pence := net_pence + line_pence;
    insert into public.invoice_items (agency_id, invoice_id, timesheet_id, description, quantity, unit_price, amount)
    values (
      member.agency_id, invoice_id, line.id,
      line.display_name || ' - ' || private.format_shift_stamp(line.starts_at, tz),
      round(line.payable_minutes / 60.0, 2),
      line.charge_rate,
      round(line_pence / 100.0, 2)
    );
  end loop;

  if net_pence <= 0 then
    raise exception 'No billable hours';
  end if;

  tax_pence := round((net_pence::numeric * round(vat_percent * 100)) / 10000);
  update public.invoices
  set subtotal = round(net_pence / 100.0, 2),
      vat_amount = round(tax_pence / 100.0, 2),
      total = round((net_pence + tax_pence) / 100.0, 2),
      updated_at = now()
  where id = invoice_id;

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'invoice', invoice_id::text, 'raised',
    jsonb_build_object('client_id', p_client_id, 'net_pence', net_pence, 'vat_pence', tax_pence));
  return invoice_id;
end;
$$;
