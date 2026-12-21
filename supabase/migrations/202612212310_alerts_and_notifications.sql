-- Bound missed check-in alerts to the shift itself, and stop agency staff
-- from rewriting someone else's notifications.
--
-- Safe in either order with the app that calls sync_missed_checkin_alerts()
-- and updates public.notifications.read_at for the signed-in user:
-- the replacement function keeps the same signature, and each person can
-- still update their own notification rows.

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
    and not exists (
      select 1
      from public.shift_positions sp
      join public.bookings b on b.id = sp.booking_id
      left join public.attendance_records ar on ar.shift_position_id = sp.id
      where sp.agency_id = member.agency_id
        and n.action_url = '/agency/bookings/' || sp.booking_id::text || '#position-' || sp.id::text
        and sp.status = 'assigned'
        and b.status <> 'cancelled'
        and b.starts_at <= now() - interval '15 minutes'
        and b.ends_at > now()
        and ar.clocked_in_at is null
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
      and b.ends_at > now()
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

revoke all on function public.sync_missed_checkin_alerts() from public, anon;
grant execute on function public.sync_missed_checkin_alerts() to authenticated;

drop policy if exists notifications_staff_all on public.notifications;

create policy notifications_staff_select on public.notifications
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])));
