alter table public.workers add column display_name text;

update public.workers
set display_name = case employee_number
  when 'SP-1001' then 'Maya Okafor'
  when 'SP-1002' then 'Lucas Scott'
  else coalesce(employee_number, 'Worker')
end
where display_name is null;

alter table public.workers alter column display_name set not null;

create or replace function public.set_worker_display_name()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.display_name is null or btrim(new.display_name) = '' then
    new.display_name := case new.employee_number
      when 'SP-1001' then 'Maya Okafor'
      when 'SP-1002' then 'Lucas Scott'
      else coalesce(new.employee_number, 'New worker')
    end;
  end if;
  return new;
end;
$$;

revoke all on function public.set_worker_display_name() from public, anon, authenticated;
create trigger workers_set_display_name before insert or update on public.workers
for each row execute function public.set_worker_display_name();

create or replace function public.assign_worker_to_booking(p_booking_id bigint, p_worker_id bigint)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_position bigint;
  target_agency bigint;
  booking_start timestamptz;
  booking_end timestamptz;
  open_count integer;
begin
  select b.agency_id, b.starts_at, b.ends_at
  into target_agency, booking_start, booking_end
  from public.bookings b
  where b.id = p_booking_id
  for update;

  if target_agency is null then raise exception 'Booking not found'; end if;

  if not exists (
    select 1 from public.workers w
    where w.id = p_worker_id and w.agency_id = target_agency and w.status = 'active'
  ) then raise exception 'Active worker not found'; end if;

  if exists (
    select 1
    from public.shift_positions sp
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

  return target_position;
end;
$$;

revoke all on function public.assign_worker_to_booking(bigint,bigint) from public, anon;
grant execute on function public.assign_worker_to_booking(bigint,bigint) to authenticated;

create index shift_positions_worker_booking_idx
on public.shift_positions (assigned_worker_id, booking_id)
where assigned_worker_id is not null and status in ('assigned','completed');

update public.workers set display_name = 'Maya Okafor' where employee_number = 'SP-1001';
update public.workers set display_name = 'Lucas Scott' where employee_number = 'SP-1002';
