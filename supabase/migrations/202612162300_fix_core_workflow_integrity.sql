-- Keep expired offers, automatic cascading and account creation consistent.

create or replace function public.respond_to_shift_offer(p_offer_id bigint, p_decision text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  member public.agency_memberships%rowtype;
  offer public.shift_offers%rowtype;
  v_booking_id bigint;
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
    perform private.cascade_agency_offers(member.agency_id);
    return 'expired';
  end if;
  if p_decision = 'decline' then
    update public.shift_offers set status = 'declined', responded_at = now() where id = offer.id;
    perform private.cascade_agency_offers(member.agency_id);
    return 'declined';
  end if;
  select b.id, b.pay_rate, b.job_role_id into v_booking_id, booking_pay, target_role
  from public.shift_positions sp join public.bookings b on b.id = sp.booking_id
  where sp.id = offer.shift_position_id for update of sp;
  reason := private.worker_shift_block(member.worker_id, v_booking_id);
  if reason is not null then raise exception '%', reason; end if;
  select wr.pay_rate into worker_pay from public.worker_roles wr
  where wr.worker_id = member.worker_id and wr.job_role_id = target_role;
  update public.shift_positions
  set status = 'assigned', assigned_worker_id = member.worker_id, assigned_at = now(), pay_rate = coalesce(worker_pay, booking_pay)
  where id = offer.shift_position_id and status in ('open', 'offered') and assigned_worker_id is null;
  if not found then raise exception 'No open position remains'; end if;
  update public.shift_offers set status = 'accepted', responded_at = now() where id = offer.id;
  update public.shift_offers set status = 'withdrawn', responded_at = now()
  where shift_position_id = offer.shift_position_id and status = 'pending' and id <> offer.id;
  select count(*) into open_count from public.shift_positions
  where shift_positions.booking_id = v_booking_id and shift_positions.status in ('open', 'offered');
  update public.bookings set status = case when open_count = 0 then 'fully_staffed' else 'partially_filled' end, updated_at = now()
  where id = v_booking_id;
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'shift_offer', offer.id::text, 'accepted',
    jsonb_build_object('shift_position_id', offer.shift_position_id, 'pay_rate', coalesce(worker_pay, booking_pay)));
  return 'accepted';
end;
$$;

create or replace function private.cascade_agency_offers(p_agency bigint)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  changed integer := 0;
  expired_count integer;
  pos record;
  next_worker bigint;
begin
  update public.shift_offers set status = 'expired', responded_at = now()
  where agency_id = p_agency and status = 'pending' and expires_at is not null and expires_at <= now();
  get diagnostics expired_count = row_count;
  changed := expired_count;
  for pos in
    select sp.id, sp.booking_id, b.starts_at
    from public.shift_positions sp join public.bookings b on b.id = sp.booking_id
    where sp.agency_id = p_agency and sp.status = 'offered' and sp.assigned_worker_id is null
      and not exists (select 1 from public.shift_offers o where o.shift_position_id = sp.id and o.status = 'pending')
  loop
    next_worker := null;
    if pos.starts_at > now() then
      select w.id into next_worker from public.workers w
      where w.agency_id = p_agency and private.worker_shift_block(w.id, pos.booking_id) is null
        and not exists (select 1 from public.shift_offers o where o.shift_position_id = pos.id and o.worker_id = w.id)
      order by w.reliability_score desc nulls last, w.display_name limit 1;
    end if;
    if next_worker is null then
      update public.shift_positions set status = 'open' where id = pos.id and status = 'offered';
    else
      insert into public.shift_offers (agency_id, shift_position_id, worker_id, status, expires_at)
      values (p_agency, pos.id, next_worker, 'pending', least(now() + interval '4 hours', pos.starts_at));
    end if;
    changed := changed + 1;
  end loop;
  return changed;
end;
$$;

create or replace function private.run_offer_cascade()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  agency record;
  changed integer := 0;
begin
  for agency in select a.id from public.agencies a loop
    changed := changed + private.cascade_agency_offers(agency.id);
  end loop;
  return changed;
end;
$$;

create or replace function public.create_worker_account(
  p_name text, p_email text, p_phone text, p_role_id bigint, p_pay_rate numeric, p_location text
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  member public.agency_memberships%rowtype;
  worker_id bigint;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin', 'scheduler')
  order by m.id limit 1;
  if member.id is null then raise exception 'Scheduler access required'; end if;
  if not exists (select 1 from public.job_roles r where r.id = p_role_id and r.agency_id = member.agency_id and r.active) then
    raise exception 'Choose a role from this agency';
  end if;
  if nullif(btrim(p_name), '') is null or nullif(btrim(p_email), '') is null then raise exception 'Name and email are required'; end if;
  insert into public.workers (agency_id, display_name, email, phone, status, preferred_locations, right_to_work_status)
  values (member.agency_id, btrim(p_name), lower(btrim(p_email)), nullif(btrim(p_phone), ''), 'active',
    case when nullif(btrim(p_location), '') is null then '{}'::text[] else array[btrim(p_location)] end, 'pending')
  returning id into worker_id;
  update public.workers set employee_number = 'SP-' || lpad(worker_id::text, 6, '0') where id = worker_id;
  insert into public.worker_roles (agency_id, worker_id, job_role_id, pay_rate)
  values (member.agency_id, worker_id, p_role_id, p_pay_rate);
  insert into public.invites (agency_id, email, role, worker_id, invited_by, status)
  values (member.agency_id, lower(btrim(p_email)), 'worker', worker_id, (select auth.uid()), 'pending');
  return worker_id;
end;
$$;

create or replace function public.create_client_account(
  p_company text, p_contact text, p_email text, p_phone text, p_venue text,
  p_line1 text, p_city text, p_postcode text, p_latitude numeric, p_longitude numeric
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  member public.agency_memberships%rowtype;
  client_id bigint;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin')
  order by m.id limit 1;
  if member.id is null then raise exception 'Administrator access required'; end if;
  if (p_latitude is null) <> (p_longitude is null) or abs(coalesce(p_latitude, 0)) > 90 or abs(coalesce(p_longitude, 0)) > 180 then
    raise exception 'Enter a valid latitude and longitude for the venue';
  end if;
  insert into public.clients (agency_id, company_name, main_contact_name, email, phone, status)
  values (member.agency_id, btrim(p_company), nullif(btrim(p_contact), ''), lower(btrim(p_email)), nullif(btrim(p_phone), ''), 'active')
  returning id into client_id;
  insert into public.venues (agency_id, client_id, name, address, latitude, longitude)
  values (member.agency_id, client_id, btrim(p_venue),
    jsonb_build_object('line1', btrim(p_line1), 'city', btrim(p_city), 'postcode', btrim(p_postcode)), p_latitude, p_longitude);
  insert into public.invites (agency_id, email, role, client_id, invited_by, status)
  values (member.agency_id, lower(btrim(p_email)), 'client', client_id, (select auth.uid()), 'pending');
  return client_id;
end;
$$;

revoke all on function public.respond_to_shift_offer(bigint, text) from public, anon;
revoke all on function private.cascade_agency_offers(bigint) from public, anon, authenticated;
revoke all on function private.run_offer_cascade() from public, anon, authenticated;
revoke all on function public.create_worker_account(text, text, text, bigint, numeric, text) from public, anon;
revoke all on function public.create_client_account(text, text, text, text, text, text, text, text, numeric, numeric) from public, anon;
grant execute on function public.respond_to_shift_offer(bigint, text) to authenticated;
grant execute on function public.create_worker_account(text, text, text, bigint, numeric, text) to authenticated;
grant execute on function public.create_client_account(text, text, text, text, text, text, text, text, numeric, numeric) to authenticated;

-- Supabase Cron handles the four-hour assignment lifecycle even on a Vercel
-- Hobby deployment, where application cron jobs may only run once per day.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_cron with schema pg_catalog';
    execute $cron$select cron.schedule(
      'shiftpilot-offer-cascade',
      '*/10 * * * *',
      'select private.run_offer_cascade()'
    )$cron$;
  end if;
end;
$$;
