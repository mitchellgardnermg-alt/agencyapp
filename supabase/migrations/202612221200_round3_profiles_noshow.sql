-- Round 3: phone checks, empty profile JSON, document upload audit, no-shows,
-- and client shift progress.
-- Recommended order: apply this migration, then deploy the app.
-- Either order is safe. The profile functions keep the same signatures, so the
-- live app can still save a profile after this migration. Extra JSON fields on
-- get_shift_workspace and get_client_bookings are ignored by the live app.
-- The new no-show column is unused until the new app records one. If the app
-- is deployed first, profile saves still work, no-show recording asks for the
-- database update, and client progress falls back to the booking status.

create or replace function private.phone_ok(p_phone text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_phone is null
    or (
      length(p_phone) <= 30
      and p_phone ~ '^[0-9 +()\-]+$'
      and length(regexp_replace(p_phone, '[^0-9]', '', 'g')) between 7 and 15
    );
$$;
revoke all on function private.phone_ok(text) from public, anon, authenticated;

create or replace function private.compact_contact(p_value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when p_value is null then '{}'::jsonb
    when not exists (
      select 1 from jsonb_each(p_value) as field(key, value)
      where value is not null and value <> 'null'::jsonb and value <> '""'::jsonb
    ) then '{}'::jsonb
    else p_value
  end;
$$;
revoke all on function private.compact_contact(jsonb) from public, anon, authenticated;

update public.workers
set address = private.compact_contact(address),
    emergency_contact = private.compact_contact(emergency_contact)
where address is distinct from private.compact_contact(address)
   or emergency_contact is distinct from private.compact_contact(emergency_contact);

update public.clients
set address = private.compact_contact(address),
    billing_address = private.compact_contact(billing_address)
where address is distinct from private.compact_contact(address)
   or billing_address is distinct from private.compact_contact(billing_address);

alter table public.shift_positions
  add column if not exists no_show_recorded_at timestamptz,
  add column if not exists no_show_recorded_by uuid references public.profiles(id) on delete set null;

create or replace function public.update_own_worker_profile(
  p_name text,
  p_phone text,
  p_line1 text,
  p_city text,
  p_postcode text,
  p_emergency_name text,
  p_emergency_phone text,
  p_emergency_relationship text default '__keep__',
  p_areas text default '__keep__',
  p_max_travel text default '__keep__',
  p_date_of_birth text default '__keep__'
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
  next_areas text[];
  next_miles numeric;
  next_dob date;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'worker' and m.worker_id is not null
  order by m.id limit 1;
  if member.worker_id is null then raise exception 'Worker access required'; end if;
  perform private.assert_agency_writable(member.agency_id);

  next_name := nullif(btrim(p_name), '');
  if next_name is null or length(next_name) < 2 or length(next_name) > 120 then
    raise exception 'Enter your full name';
  end if;
  next_phone := nullif(btrim(coalesce(p_phone, '')), '');
  if not private.phone_ok(next_phone) then
    raise exception 'Enter a phone number using digits, spaces, +, - or brackets';
  end if;
  if length(coalesce(p_line1, '')) > 160 or length(coalesce(p_city, '')) > 80 or length(coalesce(p_postcode, '')) > 12 then
    raise exception 'Check the address';
  end if;
  if length(coalesce(p_emergency_name, '')) > 120
     or length(coalesce(p_emergency_phone, '')) > 30
     or (p_emergency_relationship is distinct from '__keep__' and length(coalesce(p_emergency_relationship, '')) > 80) then
    raise exception 'Check the emergency contact';
  end if;
  if not private.phone_ok(nullif(btrim(coalesce(p_emergency_phone, '')), '')) then
    raise exception 'Enter a phone number using digits, spaces, +, - or brackets';
  end if;
  if p_areas is distinct from '__keep__' and exists (
    select 1 from regexp_split_to_table(coalesce(p_areas, ''), ',') as part
    where length(btrim(part)) > 40
  ) then
    raise exception 'An area name is too long';
  end if;
  if p_max_travel is not distinct from '__keep__' then
    next_miles := null;
  elsif nullif(btrim(coalesce(p_max_travel, '')), '') is null then
    next_miles := null;
  elsif btrim(p_max_travel) !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$' or btrim(p_max_travel)::numeric > 200 then
    raise exception 'Enter travel distance in miles';
  else
    next_miles := btrim(p_max_travel)::numeric;
  end if;
  if p_date_of_birth is not distinct from '__keep__' or nullif(btrim(coalesce(p_date_of_birth, '')), '') is null then
    next_dob := null;
  elsif btrim(p_date_of_birth) !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Enter a date of birth';
  else
    next_dob := btrim(p_date_of_birth)::date;
    if next_dob > (((now() at time zone 'Europe/London')::date - interval '16 years')::date)
       or next_dob < (((now() at time zone 'Europe/London')::date - interval '100 years')::date) then
      raise exception 'Enter a date of birth, at least 16 years ago';
    end if;
  end if;

  select * into worker from public.workers w where w.id = member.worker_id and w.agency_id = member.agency_id for update;
  if worker.id is null then raise exception 'Worker record not found'; end if;
  if p_max_travel is not distinct from '__keep__' then next_miles := worker.max_travel_miles; end if;
  if p_date_of_birth is not distinct from '__keep__' then next_dob := worker.date_of_birth; end if;

  next_address := private.compact_contact(jsonb_build_object(
    'line1', nullif(btrim(coalesce(p_line1, '')), ''),
    'city', nullif(btrim(coalesce(p_city, '')), ''),
    'postcode', nullif(upper(btrim(coalesce(p_postcode, ''))), '')
  ));
  next_emergency := private.compact_contact(jsonb_build_object(
    'name', nullif(btrim(coalesce(p_emergency_name, '')), ''),
    'phone', nullif(btrim(coalesce(p_emergency_phone, '')), ''),
    'relationship', case
      when p_emergency_relationship is not distinct from '__keep__' then worker.emergency_contact->>'relationship'
      else nullif(btrim(coalesce(p_emergency_relationship, '')), '')
    end
  ));
  if p_areas is not distinct from '__keep__' then
    next_areas := worker.preferred_locations;
  else
  next_areas := coalesce((
    select array_agg(item order by ord)
    from (
      select item, ord
      from (
        select btrim(part) as item, ordinality as ord,
               row_number() over (partition by lower(btrim(part)) order by ordinality) as n
        from regexp_split_to_table(coalesce(p_areas, ''), ',') with ordinality as parts(part, ordinality)
        where btrim(part) <> ''
      ) numbered
      where n = 1
      order by ord
      limit 8
    ) picked
  ), '{}'::text[]);
  end if;

  update public.workers
  set display_name = next_name,
      phone = next_phone,
      address = next_address,
      emergency_contact = next_emergency,
      preferred_locations = next_areas,
      max_travel_miles = next_miles,
      date_of_birth = next_dob,
      postcode = next_address->>'postcode',
      updated_at = now()
  where id = worker.id;
  perform private.link_worker_profile(worker.id);

  update public.profiles
  set full_name = next_name, phone = next_phone, updated_at = now()
  where id = (select auth.uid());

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, old_data, new_data)
  values (
    member.agency_id, (select auth.uid()), 'worker', worker.id::text, 'profile_updated',
    jsonb_build_object(
      'display_name', worker.display_name, 'phone', worker.phone, 'address', worker.address,
      'emergency_contact', worker.emergency_contact, 'preferred_locations', worker.preferred_locations,
      'max_travel_miles', worker.max_travel_miles, 'date_of_birth', worker.date_of_birth
    ),
    jsonb_build_object(
      'display_name', next_name, 'phone', next_phone, 'address', next_address,
      'emergency_contact', next_emergency, 'preferred_locations', to_jsonb(next_areas),
      'max_travel_miles', next_miles, 'date_of_birth', next_dob
    )
  );
end;
$$;

create or replace function public.update_own_client_profile(
  p_contact text,
  p_phone text,
  p_email text,
  p_company text default '__keep__',
  p_line1 text default '__keep__',
  p_city text default '__keep__',
  p_postcode text default '__keep__',
  p_billing_line1 text default '__keep__',
  p_billing_city text default '__keep__',
  p_billing_postcode text default '__keep__'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  client public.clients%rowtype;
  next_company text;
  next_contact text;
  next_phone text;
  next_email text;
  next_address jsonb;
  next_billing jsonb;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'client' and m.client_id is not null
  order by m.id limit 1;
  if member.client_id is null then raise exception 'Client account required'; end if;
  perform private.assert_agency_writable(member.agency_id);

  next_company := nullif(btrim(coalesce(p_company, '')), '');
  next_contact := nullif(btrim(p_contact), '');
  next_email := nullif(lower(btrim(coalesce(p_email, ''))), '');
  next_phone := nullif(btrim(coalesce(p_phone, '')), '');
  if p_company is distinct from '__keep__' and (next_company is null or length(next_company) < 2 or length(next_company) > 160) then
    raise exception 'Enter the company name';
  end if;
  if next_contact is null or length(next_contact) < 2 or length(next_contact) > 120 then
    raise exception 'Enter a contact name';
  end if;
  if next_email is null or next_email !~ '^[^@]+@[^@]+\.[^@]+$' then
    raise exception 'Enter a valid email address';
  end if;
  if not private.phone_ok(next_phone) then
    raise exception 'Enter a phone number using digits, spaces, +, - or brackets';
  end if;
  if (p_line1 is distinct from '__keep__' and length(coalesce(p_line1, '')) > 160)
     or (p_city is distinct from '__keep__' and length(coalesce(p_city, '')) > 80)
     or (p_postcode is distinct from '__keep__' and length(coalesce(p_postcode, '')) > 12)
     or (p_billing_line1 is distinct from '__keep__' and length(coalesce(p_billing_line1, '')) > 160)
     or (p_billing_city is distinct from '__keep__' and length(coalesce(p_billing_city, '')) > 80)
     or (p_billing_postcode is distinct from '__keep__' and length(coalesce(p_billing_postcode, '')) > 12) then
    raise exception 'Check the address';
  end if;

  select * into client from public.clients c where c.id = member.client_id and c.agency_id = member.agency_id for update;
  if client.id is null then raise exception 'Client record not found'; end if;
  if p_company is not distinct from '__keep__' then next_company := client.company_name; end if;

  next_address := private.compact_contact(jsonb_build_object(
    'line1', case when p_line1 is not distinct from '__keep__' then client.address->>'line1' else nullif(btrim(coalesce(p_line1, '')), '') end,
    'city', case when p_city is not distinct from '__keep__' then client.address->>'city' else nullif(btrim(coalesce(p_city, '')), '') end,
    'postcode', case when p_postcode is not distinct from '__keep__' then client.address->>'postcode' else nullif(upper(btrim(coalesce(p_postcode, ''))), '') end
  ));
  next_billing := private.compact_contact(jsonb_build_object(
    'line1', case when p_billing_line1 is not distinct from '__keep__' then client.billing_address->>'line1' else nullif(btrim(coalesce(p_billing_line1, '')), '') end,
    'city', case when p_billing_city is not distinct from '__keep__' then client.billing_address->>'city' else nullif(btrim(coalesce(p_billing_city, '')), '') end,
    'postcode', case when p_billing_postcode is not distinct from '__keep__' then client.billing_address->>'postcode' else nullif(upper(btrim(coalesce(p_billing_postcode, ''))), '') end
  ));

  update public.clients
  set company_name = next_company,
      main_contact_name = next_contact,
      phone = next_phone,
      email = next_email,
      address = next_address,
      billing_address = next_billing,
      updated_at = now()
  where id = client.id;

  update public.profiles
  set full_name = next_contact, phone = next_phone, updated_at = now()
  where id = (select auth.uid());

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, old_data, new_data)
  values (
    member.agency_id, (select auth.uid()), 'client', client.id::text, 'profile_updated',
    jsonb_build_object(
      'company_name', client.company_name, 'main_contact_name', client.main_contact_name,
      'phone', client.phone, 'email', client.email, 'address', client.address, 'billing_address', client.billing_address
    ),
    jsonb_build_object(
      'company_name', next_company, 'main_contact_name', next_contact,
      'phone', next_phone, 'email', next_email, 'address', next_address, 'billing_address', next_billing
    )
  );
exception
  when unique_violation then
    raise exception 'A client with that company name already exists';
end;
$$;

create or replace function public.update_own_agency_profile(
  p_name text,
  p_display_name text,
  p_phone text,
  p_email text,
  p_address text,
  p_vat_number text,
  p_logo_path text,
  p_clear_logo boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  agency public.agencies%rowtype;
  next_name text;
  next_display text;
  next_phone text;
  next_email text;
  next_address text;
  next_vat text;
  next_logo text;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin')
  order by m.id limit 1;
  if member.id is null then raise exception 'Agency access required'; end if;
  perform private.assert_agency_writable(member.agency_id);

  next_name := nullif(btrim(p_name), '');
  next_display := nullif(btrim(p_display_name), '');
  next_phone := nullif(btrim(coalesce(p_phone, '')), '');
  next_email := nullif(lower(btrim(coalesce(p_email, ''))), '');
  next_address := nullif(btrim(coalesce(p_address, '')), '');
  next_vat := nullif(btrim(coalesce(p_vat_number, '')), '');
  if next_name is null or length(next_name) < 2 or length(next_name) > 120 then
    raise exception 'Enter the legal name';
  end if;
  if next_display is null or length(next_display) < 2 or length(next_display) > 80 then
    raise exception 'Enter the name workers and clients see';
  end if;
  if not private.phone_ok(next_phone) then
    raise exception 'Enter a phone number using digits, spaces, +, - or brackets';
  end if;
  if next_email is not null and next_email !~ '^[^@]+@[^@]+\.[^@]+$' then
    raise exception 'Enter a valid email address';
  end if;
  if length(coalesce(next_address, '')) > 240 or length(coalesce(next_vat, '')) > 40 then
    raise exception 'Check the agency details';
  end if;

  select * into agency from public.agencies a where a.id = member.agency_id for update;
  if agency.id is null then raise exception 'Agency not found'; end if;

  if p_clear_logo then
    next_logo := null;
  elsif nullif(btrim(coalesce(p_logo_path, '')), '') is not null then
    if p_logo_path !~ ('^' || member.agency_id::text || '/logo\.(png|jpg|webp)$') then
      raise exception 'Logo path is not allowed';
    end if;
    if not exists (
      select 1 from storage.objects o where o.bucket_id = 'agency-logos' and o.name = p_logo_path
    ) then
      raise exception 'Upload the logo before saving it';
    end if;
    next_logo := p_logo_path;
  else
    next_logo := agency.logo_path;
  end if;

  update public.agencies
  set name = next_name,
      display_name = next_display,
      phone = next_phone,
      contact_email = next_email,
      address = next_address,
      vat_number = next_vat,
      logo_path = next_logo,
      updated_at = now()
  where id = agency.id;

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, old_data, new_data)
  values (
    agency.id, (select auth.uid()), 'agency', agency.id::text, 'profile_updated',
    jsonb_build_object(
      'name', agency.name, 'display_name', agency.display_name, 'phone', agency.phone,
      'contact_email', agency.contact_email, 'address', agency.address, 'vat_number', agency.vat_number,
      'logo_path', agency.logo_path
    ),
    jsonb_build_object(
      'name', next_name, 'display_name', next_display, 'phone', next_phone,
      'contact_email', next_email, 'address', next_address, 'vat_number', next_vat,
      'logo_path', next_logo
    )
  );
end;
$$;

create or replace function private.audit_worker_document_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (
    new.agency_id,
    (select auth.uid()),
    'worker_document',
    new.id::text,
    'document_submitted',
    jsonb_build_object(
      'worker_id', new.worker_id,
      'document_type', new.document_type,
      'status', new.status,
      'expires_on', new.expires_on,
      'checked_on', new.checked_on
    )
  );
  return new;
end;
$$;
revoke all on function private.audit_worker_document_insert() from public, anon, authenticated;

drop trigger if exists worker_documents_audit_insert on public.worker_documents;
create trigger worker_documents_audit_insert
after insert on public.worker_documents
for each row execute function private.audit_worker_document_insert();

create or replace function public.record_shift_no_show(p_position_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  position public.shift_positions%rowtype;
  booking public.bookings%rowtype;
  clocked_in timestamptz;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and m.role in ('owner', 'admin', 'scheduler')
  order by m.id limit 1;
  if member.id is null then raise exception 'Scheduler access required'; end if;
  perform private.assert_agency_writable(member.agency_id);

  select * into position from public.shift_positions sp
  where sp.id = p_position_id and sp.agency_id = member.agency_id
  for update;
  if position.id is null then raise exception 'Shift not found'; end if;
  if position.status <> 'assigned' or position.assigned_worker_id is null then
    raise exception 'Only an assigned shift can be recorded as a no-show';
  end if;
  if position.no_show_recorded_at is not null then
    raise exception 'This shift is already recorded as a no-show';
  end if;

  select * into booking from public.bookings b where b.id = position.booking_id;
  if booking.status = 'cancelled' then raise exception 'This booking was cancelled'; end if;
  if booking.ends_at > now() then raise exception 'Record a no-show after the shift has ended'; end if;

  select ar.clocked_in_at into clocked_in
  from public.attendance_records ar
  where ar.shift_position_id = position.id;
  if clocked_in is not null then raise exception 'This worker already clocked in'; end if;

  update public.shift_positions
  set no_show_recorded_at = now(),
      no_show_recorded_by = (select auth.uid())
  where id = position.id;

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (
    member.agency_id, (select auth.uid()), 'shift_position', position.id::text, 'no_show_recorded',
    jsonb_build_object(
      'booking_id', position.booking_id,
      'worker_id', position.assigned_worker_id
    )
  );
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
         sp.no_show_recorded_at,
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
  if p_action = 'clock_in' and shift_row.no_show_recorded_at is not null then
    raise exception 'This shift was recorded as a no-show';
  end if;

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
          'noShowRecordedAt', sp.no_show_recorded_at,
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
          ), 'pending'),
          'qualifications', coalesce((
            select jsonb_agg(jsonb_build_object(
              'type', latest.document_type,
              'status', latest.status,
              'expiresOn', latest.expires_on
            ) order by latest.document_type)
            from (
              select distinct on (d.document_type) d.document_type, d.status, d.expires_on
              from public.worker_documents d
              where d.worker_id = w.id
                and d.document_type in ('food_hygiene_l2', 'personal_licence', 'allergen_awareness', 'first_aid')
              order by d.document_type, d.created_at desc
            ) latest
          ), '[]'::jsonb),
          'attendanceStatus', ar.status,
          'clockedInAt', ar.clocked_in_at,
          'clockedOutAt', ar.clocked_out_at,
          'noShow', sp.no_show_recorded_at is not null
        ) order by w.display_name)
        from public.shift_positions sp
        join public.workers w on w.id = sp.assigned_worker_id
        left join public.profiles p on p.id = w.profile_id
        left join public.attendance_records ar on ar.shift_position_id = sp.id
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

revoke all on function public.record_shift_no_show(bigint) from public, anon;
grant execute on function public.record_shift_no_show(bigint) to authenticated;
revoke all on function public.update_own_worker_profile(text, text, text, text, text, text, text, text, text, text, text) from public, anon;
revoke all on function public.update_own_client_profile(text, text, text, text, text, text, text, text, text, text) from public, anon;
revoke all on function public.update_own_agency_profile(text, text, text, text, text, text, text, boolean) from public, anon;
grant execute on function public.update_own_worker_profile(text, text, text, text, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.update_own_client_profile(text, text, text, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.update_own_agency_profile(text, text, text, text, text, text, text, boolean) to authenticated;
revoke all on function public.clock_shift(bigint, text, numeric, numeric, boolean) from public, anon;
grant execute on function public.clock_shift(bigint, text, numeric, numeric, boolean) to authenticated;
revoke all on function public.get_shift_workspace() from public, anon;
grant execute on function public.get_shift_workspace() to authenticated;
revoke all on function public.get_client_bookings() from public, anon;
grant execute on function public.get_client_bookings() to authenticated;
