-- Re-offering a shift to a worker who declined it raised a raw unique-constraint error
-- (shift_offers_shift_position_id_worker_id_key). Skip positions this worker already had an offer for,
-- and say so in plain words. Also cap the offer expiry at the shift start.
CREATE OR REPLACE FUNCTION public.offer_shift(p_booking_id bigint, p_worker_id bigint, p_hours integer DEFAULT 4)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  target_position bigint;
  target_agency bigint;
  target_start timestamptz;
  reason text;
  offer_id bigint;
begin
  if p_hours < 1 or p_hours > 72 then raise exception 'Offer expiry must be between 1 and 72 hours'; end if;
  select b.agency_id, b.starts_at into target_agency, target_start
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
    and not exists (
      select 1 from public.shift_offers o2
      where o2.shift_position_id = sp.id and o2.worker_id = p_worker_id
    )
  order by sp.position_number
  for update of sp skip locked
  limit 1;
  if target_position is null then
    raise exception 'This worker has already had an offer for this shift, or no open position remains. Use Assign now or offer it to someone else.';
  end if;

  insert into public.shift_offers (agency_id, shift_position_id, worker_id, status, expires_at)
  values (target_agency, target_position, p_worker_id, 'pending', least(now() + make_interval(hours => p_hours), target_start))
  returning id into offer_id;

  update public.shift_positions set status = 'offered' where id = target_position and status = 'open';
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (target_agency, (select auth.uid()), 'shift_offer', offer_id::text, 'offered',
    jsonb_build_object('booking_id', p_booking_id, 'worker_id', p_worker_id, 'hours', p_hours));
  return offer_id;
end;
$function$;
revoke all on function public.offer_shift(bigint, bigint, integer) from public, anon;
grant execute on function public.offer_shift(bigint, bigint, integer) to authenticated;
