-- Tighten two results from Mitchell's workflow functions without changing
-- how an offer is accepted, declined or cascaded, or how a worker row is written.
-- respond_to_shift_offer returns expired_reoffered only when the cascade left a
-- new pending offer on the same position. create_worker_account applies the same
-- active-worker cap as the app (Starter 25, Growth 100, Pro 300; a trial with no
-- plan uses Growth).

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
    if exists (
      select 1 from public.shift_offers newer
      where newer.shift_position_id = offer.shift_position_id
        and newer.status = 'pending'
        and newer.id <> offer.id
    ) then
      return 'expired_reoffered';
    end if;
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

create or replace function public.create_worker_account(
  p_name text, p_email text, p_phone text, p_role_id bigint, p_pay_rate numeric, p_location text
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  member public.agency_memberships%rowtype;
  worker_id bigint;
  plan text;
  status text;
  trial timestamptz;
  cap integer;
  used integer;
  plan_name text;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin', 'scheduler')
  order by m.id limit 1;
  if member.id is null then raise exception 'Scheduler access required'; end if;
  if not exists (select 1 from public.job_roles r where r.id = p_role_id and r.agency_id = member.agency_id and r.active) then
    raise exception 'Choose a role from this agency';
  end if;
  if nullif(btrim(p_name), '') is null or nullif(btrim(p_email), '') is null then raise exception 'Name and email are required'; end if;
  perform private.assert_agency_writable(member.agency_id);
  select a.billing_plan, a.billing_status, a.trial_ends_at into plan, status, trial
  from public.agencies a where a.id = member.agency_id;
  cap := private.worker_cap(plan, status, trial);
  select count(*) into used from public.workers w
  where w.agency_id = member.agency_id and w.status = 'active';
  if used >= cap then
    plan_name := case when plan = 'starter' then 'Starter' when plan = 'pro' then 'Pro' else 'Growth' end;
    raise exception '% allows % active workers. Upgrade the plan to add more.', plan_name, cap;
  end if;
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

revoke all on function public.respond_to_shift_offer(bigint, text) from public, anon;
revoke all on function public.create_worker_account(text, text, text, bigint, numeric, text) from public, anon;
grant execute on function public.respond_to_shift_offer(bigint, text) to authenticated;
grant execute on function public.create_worker_account(text, text, text, bigint, numeric, text) to authenticated;
