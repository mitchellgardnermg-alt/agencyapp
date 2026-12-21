-- Account profiles.
-- Recommended order: apply this migration, then deploy the app.
-- Either order is safe for the profile saves that are already live. The new
-- worker and client functions keep the old parameter names, and the added
-- parameters default to '__keep__'. A call that omits them leaves the new
-- fields unchanged, so the currently deployed app can still save a profile
-- after this migration. The app in this change falls back to the previous
-- signatures if it is deployed before the migration.
-- get_client_bookings only adds a qualifications field. The live client view
-- ignores fields it does not read. Notice and maintenance functions keep the
-- same return shape.
-- Right-to-work retention is unchanged: private.keep_right_to_work still blocks
-- deletion of right-to-work evidence for employment plus two years.

alter table public.clients
  add column address jsonb not null default '{}'::jsonb;

alter table public.agencies
  add column phone text,
  add column contact_email text;

alter table public.workers
  add column date_of_birth date;

alter table public.worker_documents drop constraint if exists worker_documents_type_check;
alter table public.worker_documents add constraint worker_documents_type_check
  check (document_type in (
    'right_to_work',
    'food_hygiene_l2',
    'personal_licence',
    'allergen_awareness',
    'first_aid',
    'other'
  ));

-- Agency staff can read the profile photo of a worker in their agency.
-- Clients still receive a photo only through get_client_bookings.
create policy profiles_staff_worker_select on public.profiles
  for select to authenticated
  using (
    exists (
      select 1 from public.workers w
      where w.profile_id = profiles.id
        and (select private.has_agency_role(w.agency_id, array['owner', 'admin', 'scheduler', 'finance']))
    )
  );

create policy storage_avatars_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (select private.has_agency_role((storage.foldername(name))[1]::bigint, null))
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

create or replace function private.document_notice_name(p_type text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_type
    when 'food_hygiene_l2' then 'Level 2 food hygiene'
    when 'personal_licence' then 'Personal licence'
    when 'allergen_awareness' then 'Allergen awareness'
    when 'first_aid' then 'First aid'
    when 'right_to_work' then 'Right to work'
    else 'A document'
  end;
$$;
revoke all on function private.document_notice_name(text) from public, anon, authenticated;

create or replace function private.link_worker_profile(p_worker_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.workers
  set profile_id = (select auth.uid()), updated_at = now()
  where id = p_worker_id
    and profile_id is null
    and not exists (
      select 1 from public.workers other where other.profile_id = (select auth.uid())
    );
end;
$$;
revoke all on function private.link_worker_profile(bigint) from public, anon, authenticated;

drop function if exists public.update_own_worker_profile(text, text, text, text, text, text, text);

create function public.update_own_worker_profile(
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
  if next_phone is not null and length(next_phone) > 30 then raise exception 'Phone number is too long'; end if;
  if length(coalesce(p_line1, '')) > 160 or length(coalesce(p_city, '')) > 80 or length(coalesce(p_postcode, '')) > 12 then
    raise exception 'Check the address';
  end if;
  if length(coalesce(p_emergency_name, '')) > 120
     or length(coalesce(p_emergency_phone, '')) > 30
     or (p_emergency_relationship is distinct from '__keep__' and length(coalesce(p_emergency_relationship, '')) > 80) then
    raise exception 'Check the emergency contact';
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

  next_address := jsonb_build_object(
    'line1', nullif(btrim(coalesce(p_line1, '')), ''),
    'city', nullif(btrim(coalesce(p_city, '')), ''),
    'postcode', nullif(upper(btrim(coalesce(p_postcode, ''))), '')
  );
  next_emergency := jsonb_build_object(
    'name', nullif(btrim(coalesce(p_emergency_name, '')), ''),
    'phone', nullif(btrim(coalesce(p_emergency_phone, '')), ''),
    'relationship', case
      when p_emergency_relationship is not distinct from '__keep__' then worker.emergency_contact->>'relationship'
      else nullif(btrim(coalesce(p_emergency_relationship, '')), '')
    end
  );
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

drop function if exists public.update_own_client_profile(text, text, text);

create function public.update_own_client_profile(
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
  if next_phone is not null and length(next_phone) > 30 then raise exception 'Phone number is too long'; end if;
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

  next_address := jsonb_build_object(
    'line1', case when p_line1 is not distinct from '__keep__' then client.address->>'line1' else nullif(btrim(coalesce(p_line1, '')), '') end,
    'city', case when p_city is not distinct from '__keep__' then client.address->>'city' else nullif(btrim(coalesce(p_city, '')), '') end,
    'postcode', case when p_postcode is not distinct from '__keep__' then client.address->>'postcode' else nullif(upper(btrim(coalesce(p_postcode, ''))), '') end
  );
  next_billing := jsonb_build_object(
    'line1', case when p_billing_line1 is not distinct from '__keep__' then client.billing_address->>'line1' else nullif(btrim(coalesce(p_billing_line1, '')), '') end,
    'city', case when p_billing_city is not distinct from '__keep__' then client.billing_address->>'city' else nullif(btrim(coalesce(p_billing_city, '')), '') end,
    'postcode', case when p_billing_postcode is not distinct from '__keep__' then client.billing_address->>'postcode' else nullif(upper(btrim(coalesce(p_billing_postcode, ''))), '') end
  );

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

create function public.update_own_agency_profile(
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
  if next_phone is not null and length(next_phone) > 30 then raise exception 'Phone number is too long'; end if;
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

create function public.set_own_avatar_path(p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  worker public.workers%rowtype;
  old_path text;
  next_path text;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'worker' and m.worker_id is not null
  order by m.id limit 1;
  if member.worker_id is null then raise exception 'Worker access required'; end if;
  perform private.assert_agency_writable(member.agency_id);

  if nullif(btrim(coalesce(p_path, '')), '') is null then
    next_path := null;
  else
    if p_path !~ ('^' || member.agency_id::text || '/' || (select auth.uid())::text || '/avatar\.(png|jpg|webp)$') then
      raise exception 'Photo path is not allowed';
    end if;
    if not exists (
      select 1 from storage.objects o where o.bucket_id = 'avatars' and o.name = p_path
    ) then
      raise exception 'Upload the photo before saving it';
    end if;
    next_path := p_path;
  end if;

  select * into worker from public.workers w where w.id = member.worker_id and w.agency_id = member.agency_id for update;
  if worker.id is null then raise exception 'Worker record not found'; end if;
  select p.avatar_path into old_path from public.profiles p where p.id = (select auth.uid());

  update public.profiles
  set avatar_path = next_path, updated_at = now()
  where id = (select auth.uid());
  perform private.link_worker_profile(worker.id);

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, old_data, new_data)
  values (
    member.agency_id, (select auth.uid()), 'worker', worker.id::text, 'profile_updated',
    jsonb_build_object('avatar_path', old_path),
    jsonb_build_object('avatar_path', next_path)
  );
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
    if doc.document_type in ('personal_licence', 'first_aid') and (doc.storage_path is null or doc.expires_on is null) then
      raise exception 'This certificate needs a file and an expiry date';
    end if;
    if doc.document_type = 'allergen_awareness' and doc.storage_path is null then
      raise exception 'Upload the allergen awareness certificate';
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

create or replace function public.anonymise_worker(p_worker_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  worker public.workers%rowtype;
  profile uuid;
begin
  select * into worker from public.workers w
  where w.id = p_worker_id
    and (select private.has_agency_role(w.agency_id, array['owner', 'admin']));
  if worker.id is null then raise exception 'Worker not found'; end if;
  profile := worker.profile_id;
  update public.workers
  set display_name = 'Former worker ' || worker.employee_number,
      email = null,
      phone = null,
      address = '{}'::jsonb,
      emergency_contact = '{}'::jsonb,
      preferred_locations = '{}',
      max_travel_miles = null,
      postcode = null,
      latitude = null,
      longitude = null,
      date_of_birth = null,
      profile_id = null,
      status = 'inactive',
      left_on = coalesce(left_on, (now() at time zone 'Europe/London')::date),
      updated_at = now()
  where id = worker.id;
  update public.privacy_requests
  set status = 'completed', completed_at = now()
  where worker_id = worker.id and kind = 'erasure' and status = 'open';
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (worker.agency_id, (select auth.uid()), 'worker', worker.id::text, 'anonymised',
    jsonb_build_object('left_on', (now() at time zone 'Europe/London')::date));
  if profile is not null and not exists (
    select 1 from public.agency_memberships m
    where m.user_id = profile and m.role <> 'worker'
  ) then
    delete from auth.users where id = profile;
  else
    update public.agency_memberships
    set status = 'inactive', worker_id = null
    where user_id = profile and worker_id = worker.id;
  end if;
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
          ), '[]'::jsonb)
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

create or replace function public.list_operational_notices()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and m.role in ('owner', 'admin', 'scheduler', 'finance')
  order by m.id limit 1;
  if member.id is null then raise exception 'Agency access required'; end if;

  return coalesce((
    select jsonb_agg(item)
    from (
      select jsonb_build_object(
        'dedupeKey', 'late-clock:' || sp.id,
        'email', w.email,
        'phone', w.phone,
        'subject', 'Clock-in is late',
        'body', w.display_name || ' has not clocked in for ' || c.company_name || '.'
      ) item
      from public.shift_positions sp
      join public.bookings b on b.id = sp.booking_id
      join public.workers w on w.id = sp.assigned_worker_id
      join public.clients c on c.id = b.client_id
      left join public.attendance_records ar on ar.shift_position_id = sp.id
      where sp.agency_id = member.agency_id
        and sp.status = 'assigned'
        and b.starts_at < now() - interval '15 minutes'
        and b.starts_at > now() - interval '12 hours'
        and (ar.clocked_in_at is null)
      union all
      select jsonb_build_object(
        'dedupeKey', 'doc-expiry:' || d.id || ':' || d.expires_on,
        'email', w.email,
        'phone', w.phone,
        'subject', 'Document expiring',
        'body', private.document_notice_name(d.document_type) || ' for ' || w.display_name || ' expires on ' || d.expires_on || '.'
      )
      from public.worker_documents d
      join public.workers w on w.id = d.worker_id
      where d.agency_id = member.agency_id
        and d.status = 'verified'
        and d.expires_on is not null
        and d.expires_on >= (now() at time zone 'Europe/London')::date
        and d.expires_on <= (now() at time zone 'Europe/London')::date + 14
    ) notices
  ), '[]'::jsonb);
end;
$$;

create or replace function public.run_scheduled_maintenance()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  ag record;
  changed integer := 0;
  notices jsonb;
begin
  for ag in select a.id from public.agencies a loop
    changed := changed + private.cascade_agency_offers(ag.id);
  end loop;

  select coalesce(jsonb_agg(item), '[]'::jsonb) into notices
  from (
    select item from (
      select jsonb_build_object(
        'agencyId', o.agency_id,
        'fromName', coalesce(a.email_from_name, a.display_name, a.name),
        'dedupeKey', 'offer:' || o.id,
        'email', w.email,
        'phone', w.phone,
        'subject', 'Shift offer',
        'body', w.display_name || ', you have a shift offer. Open ShiftPilot to accept or decline before it expires.'
      ) as item
      from public.shift_offers o
      join public.agencies a on a.id = o.agency_id
      join public.workers w on w.id = o.worker_id
      where o.status = 'pending'
        and (o.expires_at is null or o.expires_at > now())
        and not exists (
          select 1 from public.outbound_notices n
          where n.agency_id = o.agency_id and n.dedupe_key = 'offer:' || o.id
            and n.channel = 'email' and n.status = 'sent'
        )
      union all
      select jsonb_build_object(
        'agencyId', sp.agency_id,
        'fromName', coalesce(a.email_from_name, a.display_name, a.name),
        'dedupeKey', 'late-clock:' || sp.id,
        'email', w.email,
        'phone', w.phone,
        'subject', 'Clock-in is late',
        'body', w.display_name || ' has not clocked in for ' || c.company_name || '.'
      )
      from public.shift_positions sp
      join public.agencies a on a.id = sp.agency_id
      join public.bookings b on b.id = sp.booking_id
      join public.workers w on w.id = sp.assigned_worker_id
      join public.clients c on c.id = b.client_id
      left join public.attendance_records ar on ar.shift_position_id = sp.id
      where sp.status = 'assigned'
        and b.starts_at < now() - interval '15 minutes'
        and b.starts_at > now() - interval '12 hours'
        and ar.clocked_in_at is null
        and not exists (
          select 1 from public.outbound_notices n
          where n.agency_id = sp.agency_id and n.dedupe_key = 'late-clock:' || sp.id
            and n.channel = 'email' and n.status = 'sent'
        )
      union all
      select jsonb_build_object(
        'agencyId', d.agency_id,
        'fromName', coalesce(a.email_from_name, a.display_name, a.name),
        'dedupeKey', 'doc-expiry:' || d.id || ':' || d.expires_on,
        'email', w.email,
        'phone', w.phone,
        'subject', 'Document expiring',
        'body', private.document_notice_name(d.document_type) || ' for ' || w.display_name || ' expires on ' || d.expires_on || '.'
      )
      from public.worker_documents d
      join public.agencies a on a.id = d.agency_id
      join public.workers w on w.id = d.worker_id
      where d.status = 'verified'
        and d.expires_on is not null
        and d.expires_on >= (now() at time zone 'Europe/London')::date
        and d.expires_on <= (now() at time zone 'Europe/London')::date + 14
        and not exists (
          select 1 from public.outbound_notices n
          where n.agency_id = d.agency_id and n.dedupe_key = 'doc-expiry:' || d.id || ':' || d.expires_on
            and n.channel = 'email' and n.status = 'sent'
        )
    ) raw
    limit 80
  ) capped;

  return jsonb_build_object('changed', changed, 'notices', notices);
end;
$$;

revoke all on function public.update_own_worker_profile(text, text, text, text, text, text, text, text, text, text, text) from public, anon;
revoke all on function public.update_own_client_profile(text, text, text, text, text, text, text, text, text, text) from public, anon;
revoke all on function public.update_own_agency_profile(text, text, text, text, text, text, text, boolean) from public, anon;
revoke all on function public.set_own_avatar_path(text) from public, anon;

grant execute on function public.update_own_worker_profile(text, text, text, text, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.update_own_client_profile(text, text, text, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.update_own_agency_profile(text, text, text, text, text, text, text, boolean) to authenticated;
grant execute on function public.set_own_avatar_path(text) to authenticated;
