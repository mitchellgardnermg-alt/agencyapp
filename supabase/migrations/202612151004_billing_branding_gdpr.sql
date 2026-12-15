-- Stage D. Scheduled maintenance runs in the Next.js app (Vercel Cron hits
-- /api/cron/operations with Authorization: Bearer CRON_SECRET) because the
-- notices are sent through Resend and Twilio, which are not available to
-- pg_cron. The SQL function below only expires offers and lists the notices.
-- It is granted to service_role, not to signed-in users.
--
-- Stripe price ids, the secret key and the webhook secret stay in env vars.
-- Billing status is written by apply_subscription_state, also service_role only,
-- so a signed-in user cannot mark their own agency as paid.

alter table public.agencies
  add column display_name text,
  add column brand_color text not null default '#2563eb',
  add column logo_path text,
  add column email_from_name text,
  add column billing_status text not null default 'trialing',
  add column billing_plan text,
  add column trial_ends_at timestamptz not null default (now() + interval '14 days'),
  add column stripe_customer_id text,
  add column stripe_subscription_id text,
  add column current_period_end timestamptz,
  add column billing_alert text;

alter table public.agencies
  add constraint agencies_brand_color_hex check (brand_color ~ '^#[0-9A-Fa-f]{6}$'),
  add constraint agencies_billing_status_check check (billing_status in ('trialing', 'active', 'past_due', 'unpaid', 'canceled', 'incomplete')),
  add constraint agencies_billing_plan_check check (billing_plan is null or billing_plan in ('starter', 'growth', 'pro'));

create unique index agencies_stripe_customer_idx on public.agencies (stripe_customer_id) where stripe_customer_id is not null;
create unique index agencies_stripe_subscription_idx on public.agencies (stripe_subscription_id) where stripe_subscription_id is not null;

update public.agencies
set display_name = coalesce(display_name, name),
    email_from_name = coalesce(email_from_name, name);

alter table public.workers add column left_on date;

create table public.privacy_requests (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  worker_id bigint references public.workers(id) on delete set null,
  requested_by uuid,
  kind text not null check (kind in ('export', 'erasure')),
  status text not null default 'open' check (status in ('open', 'completed', 'rejected')),
  note text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index privacy_requests_agency_idx on public.privacy_requests (agency_id, status, created_at);

alter table public.privacy_requests enable row level security;
grant select, insert on public.privacy_requests to authenticated;
grant usage, select on sequence public.privacy_requests_id_seq to authenticated;

create policy privacy_worker_insert on public.privacy_requests
  for insert to authenticated
  with check (
    status = 'open'
    and kind in ('export', 'erasure')
    and requested_by = (select auth.uid())
    and worker_id = (select private.current_worker_id(agency_id))
  );

create policy privacy_admin_select on public.privacy_requests
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin'])));

-- Signed-in users may edit branding only. Billing columns stay with the service role.
revoke update on public.agencies from authenticated;
grant update (name, display_name, brand_color, logo_path, email_from_name, updated_at) on public.agencies to authenticated;
revoke select (stripe_customer_id, stripe_subscription_id) on public.agencies from authenticated;

create policy agencies_admin_update on public.agencies
  for update to authenticated
  using ((select private.has_agency_role(id, array['owner', 'admin'])))
  with check ((select private.has_agency_role(id, array['owner', 'admin'])));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('agency-logos', 'agency-logos', false, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

grant select, insert, update, delete on storage.objects to authenticated;

-- Avatars are readable inside the agency and writable only into the signed-in user's own folder.
create policy storage_avatars_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'avatars'
    and (select private.has_agency_role((storage.foldername(name))[1]::bigint, null))
  );

create policy storage_avatars_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (select private.has_agency_role((storage.foldername(name))[1]::bigint, null))
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

create policy storage_avatars_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatars'
    and (select private.has_agency_role((storage.foldername(name))[1]::bigint, null))
    and (storage.foldername(name))[2] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'avatars'
    and (select private.has_agency_role((storage.foldername(name))[1]::bigint, null))
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

create policy storage_logos_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'agency-logos'
    and (select private.has_agency_role((storage.foldername(name))[1]::bigint, null))
  );

create policy storage_logos_write on storage.objects
  for all to authenticated
  using (
    bucket_id = 'agency-logos'
    and (select private.has_agency_role((storage.foldername(name))[1]::bigint, array['owner', 'admin']))
  )
  with check (
    bucket_id = 'agency-logos'
    and (select private.has_agency_role((storage.foldername(name))[1]::bigint, array['owner', 'admin']))
  );

-- Scheduler, finance and admin do different jobs. Finance can read the books.
-- Schedulers book and hire. Admins invite staff and edit clients.
drop policy if exists workers_staff_all on public.workers;
drop policy if exists worker_roles_staff_all on public.worker_roles;
drop policy if exists bookings_staff_all on public.bookings;
drop policy if exists shift_positions_staff_all on public.shift_positions;
drop policy if exists shift_offers_staff_all on public.shift_offers;
drop policy if exists clients_staff_all on public.clients;
drop policy if exists venues_staff_all on public.venues;
drop policy if exists job_roles_staff_all on public.job_roles;
drop policy if exists invoices_staff_all on public.invoices;
drop policy if exists invoice_items_staff_all on public.invoice_items;
drop policy if exists availability_staff_all on public.availability;

create policy workers_staff_select on public.workers
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])));
create policy workers_scheduler_insert on public.workers
  for insert to authenticated
  with check ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler'])));
create policy workers_scheduler_update on public.workers
  for update to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler'])))
  with check ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler'])));

create policy worker_roles_staff_select on public.worker_roles
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])));
create policy worker_roles_scheduler_write on public.worker_roles
  for insert to authenticated
  with check ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler'])));
create policy worker_roles_scheduler_update on public.worker_roles
  for update to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler'])))
  with check ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler'])));

create policy bookings_staff_select on public.bookings
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])));
create policy bookings_scheduler_insert on public.bookings
  for insert to authenticated
  with check ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler'])));
create policy bookings_scheduler_update on public.bookings
  for update to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler'])))
  with check ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler'])));

create policy shift_positions_staff_select on public.shift_positions
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])));
create policy shift_offers_staff_select on public.shift_offers
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])));
create policy availability_staff_select on public.availability
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])));

create policy clients_staff_select on public.clients
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])));
create policy clients_admin_insert on public.clients
  for insert to authenticated
  with check ((select private.has_agency_role(agency_id, array['owner', 'admin'])));
create policy clients_admin_update on public.clients
  for update to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin'])))
  with check ((select private.has_agency_role(agency_id, array['owner', 'admin'])));

create policy venues_staff_select on public.venues
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])));
create policy venues_admin_insert on public.venues
  for insert to authenticated
  with check ((select private.has_agency_role(agency_id, array['owner', 'admin'])));
create policy venues_scheduler_update on public.venues
  for update to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler'])))
  with check ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler'])));

create policy job_roles_staff_select on public.job_roles
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])));
create policy job_roles_admin_insert on public.job_roles
  for insert to authenticated
  with check ((select private.has_agency_role(agency_id, array['owner', 'admin'])));
create policy job_roles_admin_update on public.job_roles
  for update to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin'])))
  with check ((select private.has_agency_role(agency_id, array['owner', 'admin'])));

create policy invoices_finance_select on public.invoices
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'finance'])));
create policy invoice_items_finance_select on public.invoice_items
  for select to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'finance'])));

drop policy if exists invites_staff_insert on public.invites;
create policy invites_staff_insert on public.invites
  for insert to authenticated
  with check (
    status = 'pending'
    and invited_by = (select auth.uid())
    and (
      (role = 'worker' and (select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler'])))
      or (role in ('admin', 'scheduler', 'finance', 'client') and (select private.has_agency_role(agency_id, array['owner', 'admin'])))
    )
  );

create or replace function private.assert_agency_writable(p_agency bigint)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  status text;
  trial timestamptz;
  plan text;
begin
  select a.billing_status, a.trial_ends_at, a.billing_plan into status, trial, plan
  from public.agencies a where a.id = p_agency;
  if status = 'active' and plan in ('starter', 'growth', 'pro') then
    return;
  end if;
  if status = 'trialing' and trial > now() then
    return;
  end if;
  raise exception 'This agency is read-only until the subscription is active. Clock-in and client approval of hours still work.';
end;
$$;
revoke all on function private.assert_agency_writable(bigint) from public, anon, authenticated;

create or replace function private.worker_cap(p_plan text, p_status text, p_trial timestamptz)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not (
      (p_status = 'active' and p_plan in ('starter', 'growth', 'pro'))
      or (p_status = 'trialing' and p_trial > now())
    ) then 0
    when p_plan = 'starter' then 25
    when p_plan = 'growth' then 100
    when p_plan = 'pro' then 300
    else 100
  end
$$;
revoke all on function private.worker_cap(text, text, timestamptz) from public, anon, authenticated;

create or replace function private.seat_cap(p_plan text, p_status text, p_trial timestamptz)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not (
      (p_status = 'active' and p_plan in ('starter', 'growth', 'pro'))
      or (p_status = 'trialing' and p_trial > now())
    ) then 0
    when p_plan = 'starter' then 2
    when p_plan = 'growth' then 5
    when p_plan = 'pro' then 15
    else 5
  end
$$;
revoke all on function private.seat_cap(text, text, timestamptz) from public, anon, authenticated;

create or replace function private.enforce_worker_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  plan text;
  status text;
  trial timestamptz;
  cap integer;
  used integer;
begin
  if new.status <> 'active' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'active' then
    return new;
  end if;
  perform private.assert_agency_writable(new.agency_id);
  select a.billing_plan, a.billing_status, a.trial_ends_at into plan, status, trial
  from public.agencies a where a.id = new.agency_id;
  cap := private.worker_cap(plan, status, trial);
  select count(*) into used from public.workers w
  where w.agency_id = new.agency_id and w.status = 'active' and w.id is distinct from new.id;
  if used >= cap then
    raise exception 'Active worker limit reached';
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_worker_cap() from public, anon, authenticated;

create trigger workers_enforce_cap
before insert or update on public.workers
for each row execute function private.enforce_worker_cap();

create or replace function private.enforce_recruiter_seats()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  plan text;
  status text;
  trial timestamptz;
  cap integer;
  used integer;
begin
  if new.role not in ('admin', 'scheduler', 'finance') then
    perform private.assert_agency_writable(new.agency_id);
    return new;
  end if;
  perform private.assert_agency_writable(new.agency_id);
  select a.billing_plan, a.billing_status, a.trial_ends_at into plan, status, trial
  from public.agencies a where a.id = new.agency_id;
  cap := private.seat_cap(plan, status, trial);
  select
    (select count(*) from public.agency_memberships m
      where m.agency_id = new.agency_id and m.status = 'active'
        and m.role in ('owner', 'admin', 'scheduler', 'finance'))
    + (select count(*) from public.invites i
      where i.agency_id = new.agency_id and i.status = 'pending'
        and i.role in ('admin', 'scheduler', 'finance'))
  into used;
  if used >= cap then
    raise exception 'Recruiter seat limit reached';
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_recruiter_seats() from public, anon, authenticated;

create trigger invites_enforce_seats
before insert on public.invites
for each row execute function private.enforce_recruiter_seats();

create or replace function private.reject_readonly_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_agency_writable(new.agency_id);
  return new;
end;
$$;
revoke all on function private.reject_readonly_row() from public, anon, authenticated;

create trigger bookings_require_subscription before insert on public.bookings
for each row execute function private.reject_readonly_row();
create trigger clients_require_subscription before insert on public.clients
for each row execute function private.reject_readonly_row();
create trigger venues_require_subscription before insert on public.venues
for each row execute function private.reject_readonly_row();
create trigger job_roles_require_subscription before insert on public.job_roles
for each row execute function private.reject_readonly_row();
create trigger invoices_require_subscription before insert on public.invoices
for each row execute function private.reject_readonly_row();
create trigger invoice_items_require_subscription before insert on public.invoice_items
for each row execute function private.reject_readonly_row();

create or replace function private.reject_readonly_offer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.agency_memberships m
    where m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.role in ('owner', 'admin', 'scheduler', 'finance')
  ) then
    perform private.assert_agency_writable(new.agency_id);
  end if;
  return new;
end;
$$;
revoke all on function private.reject_readonly_offer() from public, anon, authenticated;

create trigger shift_offers_require_subscription
before insert on public.shift_offers
for each row execute function private.reject_readonly_offer();

create or replace function private.reject_readonly_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assigned_worker_id is not null
     and (tg_op = 'INSERT' or old.assigned_worker_id is distinct from new.assigned_worker_id)
     and exists (
       select 1 from public.agency_memberships m
       where m.user_id = (select auth.uid())
         and m.status = 'active'
         and m.role in ('owner', 'admin', 'scheduler', 'finance')
     )
  then
    perform private.assert_agency_writable(new.agency_id);
  end if;
  return new;
end;
$$;
revoke all on function private.reject_readonly_assignment() from public, anon, authenticated;

create trigger shift_positions_require_subscription
before insert or update on public.shift_positions
for each row execute function private.reject_readonly_assignment();

-- Right-to-work evidence stays for the employment and two years after it ends.
create or replace function private.keep_right_to_work()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  left_on date;
begin
  if old.document_type <> 'right_to_work' then
    return old;
  end if;
  select w.left_on into left_on from public.workers w where w.id = old.worker_id;
  if left_on is null or (left_on + interval '2 years') >= (now() at time zone 'Europe/London')::date then
    raise exception 'Right-to-work evidence is kept for employment plus two years';
  end if;
  return old;
end;
$$;
revoke all on function private.keep_right_to_work() from public, anon, authenticated;

create trigger worker_documents_keep_rtw
before delete on public.worker_documents
for each row execute function private.keep_right_to_work();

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
  clean_name text := trim(agency_name);
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  if nullif(clean_name, '') is null then raise exception 'Agency name is required'; end if;
  if exists (select 1 from public.agency_memberships where user_id = current_user_id) then
    raise exception 'User already belongs to an agency';
  end if;

  new_slug := lower(regexp_replace(clean_name, '[^a-zA-Z0-9]+', '-', 'g')) || '-' || substr(gen_random_uuid()::text, 1, 8);
  insert into public.agencies (name, slug, display_name, email_from_name, billing_status, trial_ends_at)
  values (clean_name, new_slug, clean_name, clean_name, 'trialing', now() + interval '14 days')
  returning id into new_agency_id;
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

create or replace function public.accept_my_invites()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  em text;
  inv public.invites%rowtype;
  accepted_count integer := 0;
  skipped_count integer := 0;
begin
  if uid is null then raise exception 'Authentication required'; end if;
  select p.email into em from public.profiles p where p.id = uid;
  if em is null then
    select u.email into em from auth.users u where u.id = uid;
  end if;
  if em is null then raise exception 'Profile not found'; end if;

  for inv in
    select * from public.invites i
    where i.status = 'pending' and lower(i.email) = lower(em)
    order by i.id
  loop
    if exists (
      select 1 from public.agency_memberships m
      where m.user_id = uid and m.agency_id <> inv.agency_id
    ) then
      skipped_count := skipped_count + 1;
      continue;
    end if;
    if exists (
      select 1 from public.agency_memberships m
      where m.user_id = uid and m.agency_id = inv.agency_id
        and m.role in ('owner', 'admin', 'scheduler', 'finance')
    ) then
      update public.invites set status = 'revoked' where id = inv.id;
      skipped_count := skipped_count + 1;
      continue;
    end if;
    if exists (
      select 1 from public.agency_memberships m
      where m.user_id = uid and m.agency_id = inv.agency_id
        and m.role in ('worker', 'client')
        and inv.role in ('admin', 'scheduler', 'finance')
    ) then
      update public.invites set status = 'revoked' where id = inv.id;
      skipped_count := skipped_count + 1;
      continue;
    end if;
    if inv.worker_id is not null and exists (
      select 1 from public.workers w where w.id = inv.worker_id and w.profile_id is not null and w.profile_id <> uid
    ) then
      skipped_count := skipped_count + 1;
      continue;
    end if;

    insert into public.agency_memberships (agency_id, user_id, role, status, worker_id, client_id)
    values (inv.agency_id, uid, inv.role, 'active', inv.worker_id, inv.client_id)
    on conflict (agency_id, user_id) do update
      set role = excluded.role, status = 'active', worker_id = excluded.worker_id, client_id = excluded.client_id;
    if inv.worker_id is not null then
      update public.workers set profile_id = uid, updated_at = now() where id = inv.worker_id;
    end if;
    update public.invites set status = 'accepted', accepted_at = now() where id = inv.id;
    insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
    values (inv.agency_id, uid, 'invite', inv.id::text, 'accepted', jsonb_build_object('role', inv.role));
    accepted_count := accepted_count + 1;
  end loop;

  return jsonb_build_object('accepted', accepted_count, 'skipped', skipped_count);
end;
$$;

create or replace function private.cascade_agency_offers(p_agency bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed integer := 0;
  expired_count integer;
  pos record;
  next_worker bigint;
begin
  update public.shift_offers
  set status = 'expired', responded_at = now()
  where agency_id = p_agency and status = 'pending' and expires_at is not null and expires_at <= now();
  get diagnostics expired_count = row_count;
  changed := expired_count;

  for pos in
    select sp.id, sp.booking_id
    from public.shift_positions sp
    where sp.agency_id = p_agency
      and sp.status = 'offered'
      and sp.assigned_worker_id is null
      and not exists (
        select 1 from public.shift_offers o
        where o.shift_position_id = sp.id and o.status = 'pending'
      )
  loop
    select w.id into next_worker
    from public.workers w
    where w.agency_id = p_agency
      and private.worker_shift_block(w.id, pos.booking_id) is null
      and not exists (
        select 1 from public.shift_offers o
        where o.shift_position_id = pos.id and o.worker_id = w.id
      )
    order by w.reliability_score desc nulls last, w.display_name
    limit 1;

    if next_worker is null then
      update public.shift_positions set status = 'open' where id = pos.id and status = 'offered';
    else
      insert into public.shift_offers (agency_id, shift_position_id, worker_id, status, expires_at)
      values (p_agency, pos.id, next_worker, 'pending', now() + interval '4 hours');
    end if;
    changed := changed + 1;
  end loop;
  return changed;
end;
$$;
revoke all on function private.cascade_agency_offers(bigint) from public, anon, authenticated;

create or replace function public.expire_and_cascade_offers()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
  order by m.id limit 1;
  if member.id is null then raise exception 'Active account required'; end if;
  return private.cascade_agency_offers(member.agency_id);
end;
$$;

create or replace function public.run_scheduled_maintenance()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  ag record;
  changed integer := 0;
  notices jsonb;
begin
  for ag in select a.id from public.agencies a loop
    changed := changed + private.cascade_agency_offers(ag.id);
  end loop;

  select coalesce(jsonb_agg(item), '[]'::jsonb) into notices
  from (
    select item from (
      select jsonb_build_object(
        'agencyId', o.agency_id,
        'fromName', coalesce(a.email_from_name, a.display_name, a.name),
        'dedupeKey', 'offer:' || o.id,
        'email', w.email,
        'phone', w.phone,
        'subject', 'Shift offer',
        'body', w.display_name || ', you have a shift offer. Open ShiftPilot to accept or decline before it expires.'
      ) as item
      from public.shift_offers o
      join public.agencies a on a.id = o.agency_id
      join public.workers w on w.id = o.worker_id
      where o.status = 'pending'
        and (o.expires_at is null or o.expires_at > now())
        and not exists (
          select 1 from public.outbound_notices n
          where n.agency_id = o.agency_id and n.dedupe_key = 'offer:' || o.id
            and n.channel = 'email' and n.status = 'sent'
        )
      union all
      select jsonb_build_object(
        'agencyId', sp.agency_id,
        'fromName', coalesce(a.email_from_name, a.display_name, a.name),
        'dedupeKey', 'late-clock:' || sp.id,
        'email', w.email,
        'phone', w.phone,
        'subject', 'Clock-in is late',
        'body', w.display_name || ' has not clocked in for ' || c.company_name || '.'
      )
      from public.shift_positions sp
      join public.agencies a on a.id = sp.agency_id
      join public.bookings b on b.id = sp.booking_id
      join public.workers w on w.id = sp.assigned_worker_id
      join public.clients c on c.id = b.client_id
      left join public.attendance_records ar on ar.shift_position_id = sp.id
      where sp.status = 'assigned'
        and b.starts_at < now() - interval '15 minutes'
        and b.starts_at > now() - interval '12 hours'
        and ar.clocked_in_at is null
        and not exists (
          select 1 from public.outbound_notices n
          where n.agency_id = sp.agency_id and n.dedupe_key = 'late-clock:' || sp.id
            and n.channel = 'email' and n.status = 'sent'
        )
      union all
      select jsonb_build_object(
        'agencyId', d.agency_id,
        'fromName', coalesce(a.email_from_name, a.display_name, a.name),
        'dedupeKey', 'doc-expiry:' || d.id || ':' || d.expires_on,
        'email', w.email,
        'phone', w.phone,
        'subject', 'Document expiring',
        'body', case d.document_type
          when 'food_hygiene_l2' then 'Level 2 food hygiene'
          else 'Right to work'
        end || ' for ' || w.display_name || ' expires on ' || d.expires_on || '.'
      )
      from public.worker_documents d
      join public.agencies a on a.id = d.agency_id
      join public.workers w on w.id = d.worker_id
      where d.status = 'verified'
        and d.expires_on is not null
        and d.expires_on >= (now() at time zone 'Europe/London')::date
        and d.expires_on <= (now() at time zone 'Europe/London')::date + 14
        and not exists (
          select 1 from public.outbound_notices n
          where n.agency_id = d.agency_id and n.dedupe_key = 'doc-expiry:' || d.id || ':' || d.expires_on
            and n.channel = 'email' and n.status = 'sent'
        )
    ) raw
    limit 80
  ) capped;

  return jsonb_build_object('changed', changed, 'notices', notices);
end;
$$;

create or replace function public.attach_stripe_customer(p_customer text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  agency bigint;
  existing text;
begin
  if nullif(btrim(p_customer), '') is null then raise exception 'Stripe customer is required'; end if;
  select m.agency_id into agency from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.role = 'owner' and m.status = 'active'
  order by m.id limit 1;
  if agency is null then raise exception 'Only the agency owner can manage billing'; end if;
  select a.stripe_customer_id into existing from public.agencies a where a.id = agency;
  if existing is not null and existing <> p_customer then
    raise exception 'This agency already has a billing customer';
  end if;
  update public.agencies set stripe_customer_id = p_customer, updated_at = now() where id = agency;
end;
$$;

create or replace function public.billing_customer_id()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  customer text;
begin
  select a.stripe_customer_id into customer
  from public.agencies a
  join public.agency_memberships m on m.agency_id = a.id
  where m.user_id = (select auth.uid()) and m.role = 'owner' and m.status = 'active'
  order by m.id limit 1;
  if not found then raise exception 'Only the agency owner can manage billing'; end if;
  return customer;
end;
$$;

create or replace function public.apply_subscription_state(
  p_customer text,
  p_subscription text,
  p_status text,
  p_plan text,
  p_period_end timestamptz,
  p_alert text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if nullif(btrim(p_customer), '') is null then raise exception 'Stripe customer is required'; end if;
  if p_status <> '' and p_status not in ('trialing', 'active', 'past_due', 'unpaid', 'canceled', 'incomplete') then
    raise exception 'Unsupported subscription status';
  end if;
  if p_plan <> '' and p_plan not in ('starter', 'growth', 'pro') then
    raise exception 'Unsupported plan';
  end if;
  update public.agencies
  set stripe_customer_id = coalesce(stripe_customer_id, p_customer),
      stripe_subscription_id = case when p_subscription = '' then stripe_subscription_id else nullif(p_subscription, '') end,
      billing_status = case when p_status = '' then billing_status else p_status end,
      billing_plan = case when p_plan = '' then billing_plan else p_plan end,
      current_period_end = coalesce(p_period_end, current_period_end),
      billing_alert = case when p_alert is null then billing_alert else nullif(p_alert, '') end,
      updated_at = now()
  where stripe_customer_id = p_customer
     or (p_subscription <> '' and stripe_subscription_id = p_subscription);
  if not found then
    raise exception 'Agency subscription was not found';
  end if;
end;
$$;

create or replace function public.anonymise_worker(p_worker_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  worker public.workers%rowtype;
  profile uuid;
begin
  select * into worker from public.workers w
  where w.id = p_worker_id
    and (select private.has_agency_role(w.agency_id, array['owner', 'admin']));
  if worker.id is null then raise exception 'Worker not found'; end if;
  profile := worker.profile_id;
  update public.workers
  set display_name = 'Former worker ' || worker.employee_number,
      email = null,
      phone = null,
      profile_id = null,
      status = 'inactive',
      left_on = coalesce(left_on, (now() at time zone 'Europe/London')::date),
      updated_at = now()
  where id = worker.id;
  update public.privacy_requests
  set status = 'completed', completed_at = now()
  where worker_id = worker.id and kind = 'erasure' and status = 'open';
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (worker.agency_id, (select auth.uid()), 'worker', worker.id::text, 'anonymised',
    jsonb_build_object('left_on', (now() at time zone 'Europe/London')::date));
  if profile is not null and not exists (
    select 1 from public.agency_memberships m
    where m.user_id = profile and m.role <> 'worker'
  ) then
    delete from auth.users where id = profile;
  else
    update public.agency_memberships
    set status = 'inactive', worker_id = null
    where user_id = profile and worker_id = worker.id;
  end if;
end;
$$;

do $$ begin
  create role service_role nologin;
exception when duplicate_object then null;
end $$;

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

revoke all on function public.run_scheduled_maintenance() from public, anon, authenticated;
revoke all on function public.apply_subscription_state(text, text, text, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.run_scheduled_maintenance() to service_role;
grant execute on function public.apply_subscription_state(text, text, text, text, timestamptz, text) to service_role;

revoke all on function public.attach_stripe_customer(text) from public, anon;
revoke all on function public.billing_customer_id() from public, anon;
revoke all on function public.anonymise_worker(bigint) from public, anon;
grant execute on function public.attach_stripe_customer(text) to authenticated;
grant execute on function public.billing_customer_id() to authenticated;
grant execute on function public.anonymise_worker(bigint) to authenticated;
