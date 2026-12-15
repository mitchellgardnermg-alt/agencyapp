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
    select b.*
    from public.bookings b
    where b.id = p_booking_id
      and (select private.has_agency_role(b.agency_id, array['owner','admin','scheduler']))
  ), assessed as (
    select
      w.id worker_id,
      w.display_name,
      w.employee_number,
      w.reliability_score,
      w.status worker_status,
      w.right_to_work_status,
      exists (
        select 1 from public.worker_roles wr
        where wr.worker_id = w.id and wr.job_role_id = t.job_role_id
      ) qualified,
      not exists (
        select 1 from public.availability av
        where av.worker_id = w.id and av.kind = 'unavailable'
          and tstzrange(av.starts_at, av.ends_at, '[)') && tstzrange(t.starts_at, t.ends_at, '[)')
      ) and (
        not exists (select 1 from public.availability av where av.worker_id = w.id)
        or exists (
          select 1 from public.availability av
          where av.worker_id = w.id and av.kind = 'available'
            and av.starts_at <= t.starts_at and av.ends_at >= t.ends_at
        )
      ) is_available,
      exists (
        select 1 from public.shift_positions sp
        join public.bookings existing on existing.id = sp.booking_id
        where sp.assigned_worker_id = w.id
          and sp.status in ('assigned','completed')
          and tstzrange(existing.starts_at, existing.ends_at, '[)') && tstzrange(t.starts_at, t.ends_at, '[)')
      ) has_conflict
    from target t
    join public.workers w on w.agency_id = t.agency_id
  )
  select
    a.worker_id,
    a.display_name,
    a.employee_number,
    a.reliability_score,
    greatest(0, least(100, round(
      a.reliability_score * 0.65
      + case when a.qualified then 20 else 0 end
      + case when a.is_available then 10 else 0 end
      + case when a.right_to_work_status = 'verified' then 5 else 0 end
    )))::integer match_score,
    a.is_available,
    a.has_conflict,
    a.right_to_work_status compliance_status,
    case
      when a.worker_status <> 'active' then 'ineligible'
      when a.right_to_work_status <> 'verified' then 'ineligible'
      when not a.qualified then 'ineligible'
      when a.has_conflict then 'ineligible'
      when not a.is_available then 'warning'
      else 'eligible'
    end eligibility_status,
    case
      when a.worker_status <> 'active' then 'Worker account is not active'
      when a.right_to_work_status <> 'verified' then 'Right-to-work verification is required'
      when not a.qualified then 'Worker is not qualified for this job role'
      when a.has_conflict then 'Worker has an overlapping assigned shift'
      when not a.is_available then 'No matching availability has been submitted'
      else 'Qualified, compliant and available'
    end eligibility_reason
  from assessed a
  order by
    case when a.worker_status = 'active' and a.right_to_work_status = 'verified' and a.qualified and not a.has_conflict then 0 else 1 end,
    match_score desc,
    a.display_name;
$$;

create or replace function public.assign_worker_to_booking(p_booking_id bigint, p_worker_id bigint)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_position bigint;
  target_agency bigint;
  target_role bigint;
  booking_start timestamptz;
  booking_end timestamptz;
  open_count integer;
begin
  select b.agency_id, b.job_role_id, b.starts_at, b.ends_at
  into target_agency, target_role, booking_start, booking_end
  from public.bookings b
  where b.id = p_booking_id
    and (select private.has_agency_role(b.agency_id, array['owner','admin','scheduler']))
  for update;

  if target_agency is null then raise exception 'Booking not found or scheduler access required'; end if;
  if not exists (
    select 1 from public.workers w
    where w.id = p_worker_id and w.agency_id = target_agency
      and w.status = 'active' and w.right_to_work_status = 'verified'
  ) then raise exception 'Worker must be active and right-to-work verified'; end if;
  if not exists (
    select 1 from public.worker_roles wr
    where wr.worker_id = p_worker_id and wr.job_role_id = target_role
  ) then raise exception 'Worker is not qualified for this booking role'; end if;
  if exists (
    select 1 from public.shift_positions sp
    join public.bookings b on b.id = sp.booking_id
    where sp.assigned_worker_id = p_worker_id
      and sp.status in ('assigned','completed')
      and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(booking_start, booking_end, '[)')
  ) then raise exception 'Worker already has an overlapping shift'; end if;

  select sp.id into target_position
  from public.shift_positions sp
  where sp.booking_id = p_booking_id and sp.status in ('open','offered')
  order by sp.position_number
  for update skip locked
  limit 1;
  if target_position is null then raise exception 'No open position remains'; end if;

  update public.shift_positions
  set status = 'assigned', assigned_worker_id = p_worker_id, assigned_at = now()
  where id = target_position;

  select count(*) into open_count from public.shift_positions
  where booking_id = p_booking_id and status in ('open','offered');
  update public.bookings
  set status = case when open_count = 0 then 'fully_staffed' else 'partially_filled' end,
      updated_at = now()
  where id = p_booking_id;

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (target_agency, (select auth.uid()), 'shift_position', target_position::text, 'worker_assigned',
    jsonb_build_object('booking_id',p_booking_id,'worker_id',p_worker_id));
  return target_position;
end;
$$;

revoke all on function public.get_assignment_candidates(bigint) from public, anon;
grant execute on function public.get_assignment_candidates(bigint) to authenticated;
revoke all on function public.assign_worker_to_booking(bigint,bigint) from public, anon;
grant execute on function public.assign_worker_to_booking(bigint,bigint) to authenticated;

create index if not exists worker_roles_role_worker_idx on public.worker_roles (job_role_id, worker_id);
create index if not exists availability_worker_kind_time_idx on public.availability (worker_id, kind, starts_at, ends_at);
