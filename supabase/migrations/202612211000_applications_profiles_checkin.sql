-- Worker applications, profile edits, missed check-in alerts, and the
-- client view of assigned workers. Builds on 202612171300.

create table public.shift_applications (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  booking_id bigint not null references public.bookings(id) on delete cascade,
  worker_id bigint not null references public.workers(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references public.profiles(id) on delete set null,
  unique (booking_id, worker_id)
);

create index shift_applications_booking_idx on public.shift_applications (booking_id, status);
create index shift_applications_worker_idx on public.shift_applications (worker_id, status);

alter table public.shift_applications enable row level security;
grant select on public.shift_applications to authenticated;
grant select, insert, update, delete on public.shift_applications to service_role;
grant usage, select on sequence public.shift_applications_id_seq to authenticated, service_role;

create policy shift_applications_staff_select on public.shift_applications
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])));

create policy shift_applications_worker_select on public.shift_applications
  for select to authenticated
  using (worker_id = (select private.current_worker_id(agency_id)));

create or replace function public.list_open_shifts_for_worker()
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
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'worker' and m.worker_id is not null
  order by m.id limit 1;
  if member.worker_id is null then raise exception 'Worker access required'; end if;

  return coalesce((
    select jsonb_agg(item order by item->>'startsAt')
    from (
      select jsonb_build_object(
        'bookingId', b.id,
        'client', c.company_name,
        'venue', v.name,
        'role', jr.name,
        'startsAt', b.starts_at,
        'endsAt', b.ends_at,
        'payRate', coalesce(wr.pay_rate, b.pay_rate),
        'openPlaces', (
          select count(*) from public.shift_positions sp
          where sp.booking_id = b.id and sp.status in ('open', 'offered')
        ),
        'applicationStatus', (
          select a.status from public.shift_applications a
          where a.booking_id = b.id and a.worker_id = member.worker_id
        )
      ) as item
      from public.bookings b
      join public.clients c on c.id = b.client_id
      join public.venues v on v.id = b.venue_id
      join public.job_roles jr on jr.id = b.job_role_id
      left join public.worker_roles wr on wr.worker_id = member.worker_id and wr.job_role_id = b.job_role_id
      where b.agency_id = member.agency_id
        and b.status in ('unfilled', 'partially_filled')
        and b.starts_at > now()
        and exists (
          select 1 from public.shift_positions sp
          where sp.booking_id = b.id and sp.status in ('open', 'offered')
        )
        and not exists (
          select 1 from public.shift_positions sp
          where sp.booking_id = b.id and sp.assigned_worker_id = member.worker_id
        )
        and private.worker_shift_block(member.worker_id, b.id) is null
    ) listed
  ), '[]'::jsonb);
end;
$$;

create or replace function public.apply_to_booking(p_booking_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  booking public.bookings%rowtype;
  reason text;
  application_id bigint;
  worker_name text;
  stamp text;
  tz text;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'worker' and m.worker_id is not null
  order by m.id limit 1;
  if member.worker_id is null then raise exception 'Worker access required'; end if;
  perform private.assert_agency_writable(member.agency_id);

  select * into booking from public.bookings b
  where b.id = p_booking_id and b.agency_id = member.agency_id
  for update;
  if booking.id is null then raise exception 'Booking not found'; end if;
  if booking.status not in ('unfilled', 'partially_filled') or booking.starts_at <= now() then
    raise exception 'This shift is no longer open';
  end if;
  if not exists (
    select 1 from public.shift_positions sp
    where sp.booking_id = booking.id and sp.status in ('open', 'offered')
  ) then
    raise exception 'No open position remains';
  end if;
  if exists (
    select 1 from public.shift_positions sp
    where sp.booking_id = booking.id and sp.assigned_worker_id = member.worker_id
  ) then
    raise exception 'You are already assigned to this shift';
  end if;

  reason := private.worker_shift_block(member.worker_id, booking.id);
  if reason is not null then raise exception '%', reason; end if;

  insert into public.shift_applications (agency_id, booking_id, worker_id, status)
  values (booking.agency_id, booking.id, member.worker_id, 'pending')
  on conflict (booking_id, worker_id) do update
    set status = 'pending', created_at = now(), decided_at = null, decided_by = null
    where public.shift_applications.status in ('declined', 'withdrawn')
  returning id into application_id;

  if application_id is null then
    raise exception 'You have already applied for this shift';
  end if;

  select w.display_name into worker_name from public.workers w where w.id = member.worker_id;
  select a.timezone into tz from public.agencies a where a.id = booking.agency_id;
  stamp := private.format_shift_stamp(booking.starts_at, tz);
  insert into public.notifications (agency_id, user_id, type, title, body, action_url)
  select booking.agency_id, m.user_id, 'application',
    'Worker applied',
    worker_name || ' applied for the shift on ' || stamp || '.',
    '/agency/bookings/' || booking.id::text
  from public.agency_memberships m
  where m.agency_id = booking.agency_id and m.status = 'active' and m.role in ('owner', 'admin', 'scheduler');

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (booking.agency_id, (select auth.uid()), 'shift_application', application_id::text, 'applied',
    jsonb_build_object('booking_id', booking.id, 'worker_id', member.worker_id));
  return application_id;
end;
$$;

create or replace function public.accept_shift_application(p_application_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  application public.shift_applications%rowtype;
  position_id bigint;
  worker_user uuid;
  stamp text;
  tz text;
  leftover record;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin', 'scheduler')
  order by m.id limit 1;
  if member.id is null then raise exception 'Scheduler access required'; end if;
  perform private.assert_agency_writable(member.agency_id);

  select * into application from public.shift_applications a
  where a.id = p_application_id and a.agency_id = member.agency_id
  for update;
  if application.id is null then raise exception 'Application not found'; end if;
  if application.status <> 'pending' then raise exception 'This application is no longer pending'; end if;

  position_id := public.assign_worker_to_booking(application.booking_id, application.worker_id);

  update public.shift_applications
  set status = 'accepted', decided_at = now(), decided_by = (select auth.uid())
  where id = application.id;

  select w.profile_id into worker_user from public.workers w where w.id = application.worker_id;
  select a.timezone into tz from public.agencies a where a.id = application.agency_id;
  select private.format_shift_stamp(b.starts_at, tz) into stamp from public.bookings b where b.id = application.booking_id;
  if worker_user is not null then
    insert into public.notifications (agency_id, user_id, type, title, body, action_url)
    values (application.agency_id, worker_user, 'application', 'Application accepted',
      'Your application for the shift on ' || stamp || ' was accepted.',
      '/employee/schedule');
  end if;

  if not exists (
    select 1 from public.shift_positions sp
    where sp.booking_id = application.booking_id and sp.status in ('open', 'offered')
  ) then
    for leftover in
      select a.id, w.profile_id
      from public.shift_applications a
      join public.workers w on w.id = a.worker_id
      where a.booking_id = application.booking_id and a.status = 'pending'
    loop
      update public.shift_applications
      set status = 'declined', decided_at = now(), decided_by = (select auth.uid())
      where id = leftover.id;
      if leftover.profile_id is not null then
        insert into public.notifications (agency_id, user_id, type, title, body, action_url)
        values (application.agency_id, leftover.profile_id, 'application', 'Application declined',
          'The shift on ' || stamp || ' is now filled.',
          '/employee/offers');
      end if;
    end loop;
  end if;

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (application.agency_id, (select auth.uid()), 'shift_application', application.id::text, 'accepted',
    jsonb_build_object('booking_id', application.booking_id, 'worker_id', application.worker_id, 'position_id', position_id));
  return position_id;
end;
$$;

create or replace function public.decline_shift_application(p_application_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  application public.shift_applications%rowtype;
  worker_user uuid;
  stamp text;
  tz text;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin', 'scheduler')
  order by m.id limit 1;
  if member.id is null then raise exception 'Scheduler access required'; end if;
  perform private.assert_agency_writable(member.agency_id);

  select * into application from public.shift_applications a
  where a.id = p_application_id and a.agency_id = member.agency_id
  for update;
  if application.id is null then raise exception 'Application not found'; end if;
  if application.status <> 'pending' then raise exception 'This application is no longer pending'; end if;

  update public.shift_applications
  set status = 'declined', decided_at = now(), decided_by = (select auth.uid())
  where id = application.id;

  select w.profile_id into worker_user from public.workers w where w.id = application.worker_id;
  select a.timezone into tz from public.agencies a where a.id = application.agency_id;
  select private.format_shift_stamp(b.starts_at, tz) into stamp from public.bookings b where b.id = application.booking_id;
  if worker_user is not null then
    insert into public.notifications (agency_id, user_id, type, title, body, action_url)
    values (application.agency_id, worker_user, 'application', 'Application declined',
      'Your application for the shift on ' || stamp || ' was declined.',
      '/employee/offers');
  end if;

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (application.agency_id, (select auth.uid()), 'shift_application', application.id::text, 'declined',
    jsonb_build_object('booking_id', application.booking_id, 'worker_id', application.worker_id));
end;
$$;

create or replace function private.sync_application_on_assign()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assigned_worker_id is not null and new.status in ('assigned', 'completed') then
    update public.shift_applications
    set status = 'accepted', decided_at = coalesce(decided_at, now())
    where booking_id = new.booking_id
      and worker_id = new.assigned_worker_id
      and status = 'pending';
  end if;
  return new;
end;
$$;

revoke all on function private.sync_application_on_assign() from public, anon, authenticated;
create trigger shift_positions_accept_application
after insert or update of assigned_worker_id, status on public.shift_positions
for each row execute function private.sync_application_on_assign();

create or replace function public.update_own_worker_profile(
  p_name text,
  p_phone text,
  p_line1 text,
  p_city text,
  p_postcode text,
  p_emergency_name text,
  p_emergency_phone text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  worker public.workers%rowtype;
  next_name text;
  next_phone text;
  next_address jsonb;
  next_emergency jsonb;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'worker' and m.worker_id is not null
  order by m.id limit 1;
  if member.worker_id is null then raise exception 'Worker access required'; end if;
  perform private.assert_agency_writable(member.agency_id);

  next_name := nullif(btrim(p_name), '');
  if next_name is null or length(next_name) < 2 or length(next_name) > 120 then
    raise exception 'Enter your name';
  end if;
  next_phone := nullif(btrim(coalesce(p_phone, '')), '');
  if next_phone is not null and length(next_phone) > 30 then raise exception 'Phone number is too long'; end if;
  if length(coalesce(p_line1, '')) > 160 or length(coalesce(p_city, '')) > 80 or length(coalesce(p_postcode, '')) > 12 then
    raise exception 'Check the address';
  end if;
  if length(coalesce(p_emergency_name, '')) > 120 or length(coalesce(p_emergency_phone, '')) > 30 then
    raise exception 'Check the emergency contact';
  end if;

  select * into worker from public.workers w where w.id = member.worker_id and w.agency_id = member.agency_id for update;
  if worker.id is null then raise exception 'Worker record not found'; end if;

  next_address := jsonb_build_object(
    'line1', nullif(btrim(coalesce(p_line1, '')), ''),
    'city', nullif(btrim(coalesce(p_city, '')), ''),
    'postcode', nullif(upper(btrim(coalesce(p_postcode, ''))), '')
  );
  next_emergency := jsonb_build_object(
    'name', nullif(btrim(coalesce(p_emergency_name, '')), ''),
    'phone', nullif(btrim(coalesce(p_emergency_phone, '')), '')
  );

  update public.workers
  set display_name = next_name,
      phone = next_phone,
      address = next_address,
      emergency_contact = next_emergency,
      postcode = coalesce(next_address->>'postcode', postcode),
      updated_at = now()
  where id = worker.id;

  update public.profiles
  set full_name = next_name, phone = next_phone, updated_at = now()
  where id = (select auth.uid());

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, old_data, new_data)
  values (
    member.agency_id, (select auth.uid()), 'worker', worker.id::text, 'profile_updated',
    jsonb_build_object('display_name', worker.display_name, 'phone', worker.phone, 'address', worker.address, 'emergency_contact', worker.emergency_contact),
    jsonb_build_object('display_name', next_name, 'phone', next_phone, 'address', next_address, 'emergency_contact', next_emergency)
  );
end;
$$;

create or replace function public.update_own_client_profile(
  p_contact text,
  p_phone text,
  p_email text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  client public.clients%rowtype;
  next_contact text;
  next_phone text;
  next_email text;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'client' and m.client_id is not null
  order by m.id limit 1;
  if member.client_id is null then raise exception 'Client account required'; end if;
  perform private.assert_agency_writable(member.agency_id);

  next_contact := nullif(btrim(p_contact), '');
  next_email := nullif(lower(btrim(coalesce(p_email, ''))), '');
  next_phone := nullif(btrim(coalesce(p_phone, '')), '');
  if next_contact is null or length(next_contact) < 2 or length(next_contact) > 120 then
    raise exception 'Enter a contact name';
  end if;
  if next_email is null or next_email !~ '^[^@]+@[^@]+\.[^@]+$' then
    raise exception 'Enter a valid email address';
  end if;
  if next_phone is not null and length(next_phone) > 30 then raise exception 'Phone number is too long'; end if;

  select * into client from public.clients c where c.id = member.client_id and c.agency_id = member.agency_id for update;
  if client.id is null then raise exception 'Client record not found'; end if;

  update public.clients
  set main_contact_name = next_contact, phone = next_phone, email = next_email, updated_at = now()
  where id = client.id;

  update public.profiles
  set full_name = next_contact, phone = next_phone, updated_at = now()
  where id = (select auth.uid());

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, old_data, new_data)
  values (
    member.agency_id, (select auth.uid()), 'client', client.id::text, 'profile_updated',
    jsonb_build_object('main_contact_name', client.main_contact_name, 'phone', client.phone, 'email', client.email),
    jsonb_build_object('main_contact_name', next_contact, 'phone', next_phone, 'email', next_email)
  );
end;
$$;

create or replace function public.sync_missed_checkin_alerts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  created integer := 0;
  missed record;
  staff record;
  stamp text;
  tz text;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and m.role in ('owner', 'admin', 'scheduler', 'finance')
  order by m.id limit 1;
  if member.id is null then raise exception 'Agency access required'; end if;

  select a.timezone into tz from public.agencies a where a.id = member.agency_id;

  delete from public.notifications n
  where n.agency_id = member.agency_id
    and n.type = 'missed_checkin'
    and exists (
      select 1
      from public.shift_positions sp
      join public.attendance_records ar on ar.shift_position_id = sp.id
      where sp.agency_id = member.agency_id
        and n.action_url = '/agency/bookings/' || sp.booking_id::text || '#position-' || sp.id::text
        and ar.clocked_in_at is not null
    );

  for missed in
    select sp.id as position_id, sp.booking_id, w.display_name, c.company_name, b.starts_at
    from public.shift_positions sp
    join public.bookings b on b.id = sp.booking_id
    join public.workers w on w.id = sp.assigned_worker_id
    join public.clients c on c.id = b.client_id
    left join public.attendance_records ar on ar.shift_position_id = sp.id
    where sp.agency_id = member.agency_id
      and sp.status = 'assigned'
      and b.status <> 'cancelled'
      and b.starts_at <= now() - interval '15 minutes'
      and ar.clocked_in_at is null
  loop
    stamp := private.format_shift_stamp(missed.starts_at, tz);
    for staff in
      select m.user_id
      from public.agency_memberships m
      where m.agency_id = member.agency_id and m.status = 'active' and m.role in ('owner', 'admin', 'scheduler')
    loop
      if not exists (
        select 1 from public.notifications n
        where n.user_id = staff.user_id
          and n.type = 'missed_checkin'
          and n.action_url = '/agency/bookings/' || missed.booking_id::text || '#position-' || missed.position_id::text
      ) then
        insert into public.notifications (agency_id, user_id, type, title, body, action_url)
        values (
          member.agency_id, staff.user_id, 'missed_checkin', 'Missed check-in',
          missed.display_name || ' has not clocked in for ' || missed.company_name || ' (' || stamp || ').',
          '/agency/bookings/' || missed.booking_id::text || '#position-' || missed.position_id::text
        );
        created := created + 1;
      end if;
    end loop;
  end loop;
  return created;
end;
$$;

create or replace function private.clear_missed_checkin_alert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  booking_id bigint;
begin
  if new.clocked_in_at is null then return new; end if;
  select sp.booking_id into booking_id from public.shift_positions sp where sp.id = new.shift_position_id;
  delete from public.notifications n
  where n.agency_id = new.agency_id
    and n.type = 'missed_checkin'
    and n.action_url = '/agency/bookings/' || booking_id::text || '#position-' || new.shift_position_id::text;
  return new;
end;
$$;

revoke all on function private.clear_missed_checkin_alert() from public, anon, authenticated;
create trigger attendance_clear_missed_checkin
after insert or update of clocked_in_at on public.attendance_records
for each row execute function private.clear_missed_checkin_alert();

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
        select jsonb_agg(jsonb_build_object(
          'name', w.display_name,
          'role', jr.name,
          'phone', w.phone,
          'photoPath', p.avatar_path,
          'rightToWork', w.right_to_work_status,
          'foodHygiene', coalesce((
            select d.status from public.worker_documents d
            where d.worker_id = w.id and d.document_type = 'food_hygiene_l2'
            order by d.created_at desc limit 1
          ), 'pending')
        ) order by w.display_name)
        from public.shift_positions sp
        join public.workers w on w.id = sp.assigned_worker_id
        left join public.profiles p on p.id = w.profile_id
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

revoke all on function public.list_open_shifts_for_worker() from public, anon;
revoke all on function public.apply_to_booking(bigint) from public, anon;
revoke all on function public.accept_shift_application(bigint) from public, anon;
revoke all on function public.decline_shift_application(bigint) from public, anon;
revoke all on function public.update_own_worker_profile(text, text, text, text, text, text, text) from public, anon;
revoke all on function public.update_own_client_profile(text, text, text) from public, anon;
revoke all on function public.sync_missed_checkin_alerts() from public, anon;
revoke all on function public.get_client_bookings() from public, anon;

grant execute on function public.list_open_shifts_for_worker() to authenticated;
grant execute on function public.apply_to_booking(bigint) to authenticated;
grant execute on function public.accept_shift_application(bigint) to authenticated;
grant execute on function public.decline_shift_application(bigint) to authenticated;
grant execute on function public.update_own_worker_profile(text, text, text, text, text, text, text) to authenticated;
grant execute on function public.update_own_client_profile(text, text, text) to authenticated;
grant execute on function public.sync_missed_checkin_alerts() to authenticated;
grant execute on function public.get_client_bookings() to authenticated;
