-- Optional clock-in photos. The printable register and extra payroll files
-- do not need schema changes beyond this toggle and storage policy.

alter table public.agencies
  add column require_clock_photo boolean not null default false;

alter table public.attendance_records
  add column clock_photo_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('clock-photos', 'clock-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy storage_clock_photos_worker_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'clock-photos'
    and (storage.foldername(name))[1] = (
      select m.agency_id::text from public.agency_memberships m
      where m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'worker'
      limit 1
    )
    and exists (
      select 1 from public.shift_positions sp
      join public.agency_memberships m on m.worker_id = sp.assigned_worker_id and m.status = 'active'
      where m.user_id = (select auth.uid())
        and sp.id::text = (storage.foldername(name))[2]
    )
  );

create policy storage_clock_photos_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'clock-photos'
    and (
      (select private.has_agency_role((storage.foldername(name))[1]::bigint, array['owner', 'admin', 'scheduler', 'finance']))
      or (
        (storage.foldername(name))[1] = (
          select m.agency_id::text from public.agency_memberships m
          where m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'worker'
          limit 1
        )
        and exists (
          select 1 from public.shift_positions sp
          join public.agency_memberships m on m.worker_id = sp.assigned_worker_id and m.status = 'active'
          where m.user_id = (select auth.uid())
            and sp.id::text = (storage.foldername(name))[2]
        )
      )
    )
  );

create or replace function public.set_clock_photo_required(p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
begin
  if p_enabled is null then raise exception 'Choose whether a clock-in photo is required'; end if;
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin')
  order by m.id limit 1;
  if member.id is null then raise exception 'Admin access required'; end if;
  perform private.assert_agency_writable(member.agency_id);
  update public.agencies set require_clock_photo = p_enabled, updated_at = now() where id = member.agency_id;
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'agency', member.agency_id::text, 'clock_photo', jsonb_build_object('required', p_enabled));
end;
$$;

create or replace function public.attach_clock_photo(p_position_id bigint, p_path text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  updated integer;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'worker' and m.worker_id is not null
  order by m.id limit 1;
  if member.id is null then raise exception 'Worker access required'; end if;
  if p_path is null or p_path !~ '^[0-9]+/[0-9]+/[A-Za-z0-9-]+\.(jpg|jpeg|png|webp)$' then
    raise exception 'That photo could not be saved';
  end if;
  if split_part(p_path, '/', 1) <> member.agency_id::text or split_part(p_path, '/', 2) <> p_position_id::text then
    raise exception 'That photo could not be saved';
  end if;
  if not exists (
    select 1 from storage.objects o where o.bucket_id = 'clock-photos' and o.name = p_path
  ) then
    raise exception 'Upload the photo before clocking in';
  end if;
  update public.attendance_records
  set clock_photo_path = p_path
  where shift_position_id = p_position_id
    and worker_id = member.worker_id
    and agency_id = member.agency_id
    and clocked_in_at is not null;
  get diagnostics updated = row_count;
  if updated = 0 then raise exception 'Clock in before attaching a photo'; end if;
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'attendance', p_position_id::text, 'clock_photo', jsonb_build_object('path', p_path));
  return 'saved';
end;
$$;

revoke all on function public.set_clock_photo_required(boolean) from public, anon;
revoke all on function public.attach_clock_photo(bigint, text) from public, anon;
grant execute on function public.set_clock_photo_required(boolean) to authenticated;
grant execute on function public.attach_clock_photo(bigint, text) to authenticated;
