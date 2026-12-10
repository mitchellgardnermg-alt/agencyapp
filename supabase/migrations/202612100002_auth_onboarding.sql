create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)),
    new.email
  )
  on conflict (id) do update set email = excluded.email, updated_at = now();
  return new;
end;
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
after insert or update of email on auth.users
for each row execute function private.handle_new_user();

create or replace function public.bootstrap_agency(agency_name text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  new_agency_id bigint;
  new_slug text;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  if nullif(trim(agency_name), '') is null then raise exception 'Agency name is required'; end if;
  if exists (select 1 from public.agency_memberships where user_id = current_user_id) then
    raise exception 'User already belongs to an agency';
  end if;

  new_slug := lower(regexp_replace(trim(agency_name), '[^a-zA-Z0-9]+', '-', 'g')) || '-' || substr(gen_random_uuid()::text, 1, 8);
  insert into public.agencies (name, slug) values (trim(agency_name), new_slug) returning id into new_agency_id;
  insert into public.agency_memberships (agency_id, user_id, role, status)
  values (new_agency_id, current_user_id, 'owner', 'active');
  insert into public.job_roles (agency_id, name, description)
  values
    (new_agency_id, 'Kitchen Porter', 'Kitchen cleaning, washing-up and back-of-house support'),
    (new_agency_id, 'Chef', 'Temporary chef cover'),
    (new_agency_id, 'Waiting Staff', 'Front-of-house table and event service'),
    (new_agency_id, 'Bartender', 'Bar and beverage service');
  return new_agency_id;
end;
$$;
revoke all on function public.bootstrap_agency(text) from public, anon;
grant execute on function public.bootstrap_agency(text) to authenticated;

grant insert on public.agencies, public.agency_memberships, public.job_roles to authenticated;
