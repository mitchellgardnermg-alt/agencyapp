-- Dispatch new bookings immediately to role-matched workers, while preserving a
-- manual assignment mode and allowing schedulers to maintain multiple worker roles.

alter table public.bookings
  add column if not exists offer_mode text not null default 'automatic'
  check (offer_mode in ('automatic', 'manual'));

create or replace function public.set_worker_roles(p_worker_id bigint, p_roles jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  worker_agency bigint;
  item jsonb;
  role_id bigint;
  role_pay numeric;
  saved integer := 0;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin', 'scheduler')
  order by m.id limit 1;
  if member.id is null then raise exception 'Scheduler access required'; end if;

  select w.agency_id into worker_agency from public.workers w where w.id = p_worker_id for update;
  if worker_agency is null or worker_agency <> member.agency_id then raise exception 'Worker not found'; end if;
  if jsonb_typeof(p_roles) <> 'array' or jsonb_array_length(p_roles) = 0 then
    raise exception 'Select at least one role for this worker';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_roles) role_items
    group by (role_items->>'role_id') having count(*) > 1
  ) then raise exception 'Each role can only be selected once'; end if;

  for item in select value from jsonb_array_elements(p_roles) loop
    role_id := nullif(item->>'role_id', '')::bigint;
    role_pay := nullif(item->>'pay_rate', '')::numeric;
    if role_id is null or role_pay is null or role_pay < 0 or role_pay > 500 then
      raise exception 'Every selected role needs a valid pay rate';
    end if;
    if not exists (
      select 1 from public.job_roles jr
      where jr.id = role_id and jr.agency_id = member.agency_id and jr.active
    ) then raise exception 'Choose an active role from this agency'; end if;
  end loop;

  delete from public.worker_roles wr
  where wr.worker_id = p_worker_id
    and not exists (
      select 1 from jsonb_array_elements(p_roles) role_items
      where (role_items->>'role_id')::bigint = wr.job_role_id
    );

  for item in select value from jsonb_array_elements(p_roles) loop
    role_id := (item->>'role_id')::bigint;
    role_pay := (item->>'pay_rate')::numeric;
    insert into public.worker_roles (agency_id, worker_id, job_role_id, pay_rate)
    values (member.agency_id, p_worker_id, role_id, role_pay)
    on conflict (worker_id, job_role_id) do update set pay_rate = excluded.pay_rate;
    saved := saved + 1;
  end loop;

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'worker', p_worker_id::text, 'roles_updated', jsonb_build_object('roles', p_roles));
  return saved;
end;
$$;

create or replace function private.dispatch_booking_offers(p_booking_id bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  booking public.bookings%rowtype;
  position record;
  next_worker bigint;
  offered integer := 0;
begin
  select * into booking from public.bookings b where b.id = p_booking_id for update;
  if booking.id is null or booking.offer_mode <> 'automatic' or booking.starts_at <= now() then return 0; end if;

  for position in
    select sp.id from public.shift_positions sp
    where sp.booking_id = booking.id and sp.status = 'open' and sp.assigned_worker_id is null
    order by sp.position_number for update skip locked
  loop
    select w.id into next_worker
    from public.workers w
    join public.worker_roles wr on wr.worker_id = w.id and wr.job_role_id = booking.job_role_id
    where w.agency_id = booking.agency_id
      and private.worker_shift_block(w.id, booking.id) is null
      and not exists (
        select 1 from public.shift_offers existing_offer
        join public.shift_positions existing_position on existing_position.id = existing_offer.shift_position_id
        where existing_position.booking_id = booking.id and existing_offer.worker_id = w.id
      )
    order by w.reliability_score desc nulls last, w.display_name, w.id
    limit 1;

    if next_worker is not null then
      insert into public.shift_offers (agency_id, shift_position_id, worker_id, status, expires_at)
      values (booking.agency_id, position.id, next_worker, 'pending', least(now() + interval '4 hours', booking.starts_at));
      update public.shift_positions set status = 'offered' where id = position.id;
      offered := offered + 1;
    end if;
  end loop;
  return offered;
end;
$$;

create or replace function public.create_shift_positions()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.shift_positions (agency_id, booking_id, position_number)
  select new.agency_id, new.id, n from generate_series(1, new.workers_required) as n;
  if new.offer_mode = 'automatic' then perform private.dispatch_booking_offers(new.id); end if;
  return new;
end;
$$;

revoke all on function public.set_worker_roles(bigint, jsonb) from public, anon;
revoke all on function private.dispatch_booking_offers(bigint) from public, anon, authenticated;
revoke all on function public.create_shift_positions() from public, anon, authenticated;
grant execute on function public.set_worker_roles(bigint, jsonb) to authenticated;

-- Postgres Changes is intentionally used for this small, RLS-filtered worker feed.
-- Workers already have SELECT permission only for their own shift_offers rows.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'shift_offers'
     ) then
    alter publication supabase_realtime add table public.shift_offers;
  end if;
end;
$$;

create index if not exists shift_offers_worker_status_offered_idx
  on public.shift_offers (worker_id, status, offered_at desc);
