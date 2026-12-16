-- Accepting a shift offer failed with: column reference "booking_id" is ambiguous.
-- The local variable booking_id clashed with shift_positions.booking_id. Rename it and qualify the count.
CREATE OR REPLACE FUNCTION public.respond_to_shift_offer(p_offer_id bigint, p_decision text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    perform public.expire_and_cascade_offers();
    raise exception 'This offer has expired';
  end if;

  if p_decision = 'decline' then
    update public.shift_offers set status = 'declined', responded_at = now() where id = offer.id;
    perform public.expire_and_cascade_offers();
    return 'declined';
  end if;

  select b.id, b.pay_rate, b.job_role_id into v_booking_id, booking_pay, target_role
  from public.shift_positions sp
  join public.bookings b on b.id = sp.booking_id
  where sp.id = offer.shift_position_id
  for update of sp;
  reason := private.worker_shift_block(member.worker_id, v_booking_id);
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
  where shift_positions.booking_id = v_booking_id and shift_positions.status in ('open', 'offered');
  update public.bookings
  set status = case when open_count = 0 then 'fully_staffed' else 'partially_filled' end, updated_at = now()
  where id = v_booking_id;

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'shift_offer', offer.id::text, 'accepted',
    jsonb_build_object('shift_position_id', offer.shift_position_id, 'pay_rate', coalesce(worker_pay, booking_pay)));
  return 'accepted';
end;
$function$;

revoke all on function public.respond_to_shift_offer(bigint, text) from public, anon;
grant execute on function public.respond_to_shift_offer(bigint, text) to authenticated;
