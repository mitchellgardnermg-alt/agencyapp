create unique index invoice_items_timesheet_idx on public.invoice_items (timesheet_id) where timesheet_id is not null;

create table public.outbound_notices (
  id bigint generated always as identity primary key,
  agency_id bigint not null references public.agencies(id) on delete cascade,
  dedupe_key text not null,
  channel text not null check (channel in ('email', 'sms')),
  status text not null check (status in ('sent', 'failed')),
  detail text,
  created_at timestamptz not null default now(),
  unique (agency_id, dedupe_key, channel)
);

alter table public.outbound_notices enable row level security;

create policy outbound_notices_staff on public.outbound_notices
  for all to authenticated
  using ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])))
  with check ((select private.has_agency_role(agency_id, array['owner', 'admin', 'scheduler', 'finance'])));

create policy client_invoice_items_select on public.invoice_items
  for select to authenticated
  using (
    exists (
      select 1 from public.invoices i
      where i.id = invoice_id
        and i.client_id = (select private.current_client_id(i.agency_id))
    )
  );

grant select, insert on public.outbound_notices to authenticated;
grant usage, select on sequence public.outbound_notices_id_seq to authenticated;

create or replace function public.raise_client_invoice(p_client_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
  vat_percent numeric;
  invoice_id bigint;
  net_pence bigint := 0;
  line record;
  line_pence bigint;
  tax_pence bigint;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin', 'finance')
  order by m.id limit 1;
  if member.id is null then raise exception 'Finance access required'; end if;
  if not exists (
    select 1 from public.clients c where c.id = p_client_id and c.agency_id = member.agency_id
  ) then raise exception 'Client not found'; end if;
  if not exists (
    select 1 from public.timesheets t
    where t.client_id = p_client_id and t.agency_id = member.agency_id and t.status = 'admin_approved'
      and not exists (select 1 from public.invoice_items ii where ii.timesheet_id = t.id)
  ) then raise exception 'No locked timesheets are waiting to be invoiced'; end if;

  select a.vat_rate into vat_percent from public.agencies a where a.id = member.agency_id;

  insert into public.invoices (agency_id, client_id, invoice_number, status, issue_date, due_date)
  values (
    member.agency_id, p_client_id, 'pending-' || gen_random_uuid()::text, 'draft',
    (now() at time zone 'Europe/London')::date,
    ((now() at time zone 'Europe/London')::date + 14)
  )
  returning id into invoice_id;
  update public.invoices set invoice_number = 'INV-' || lpad(invoice_id::text, 5, '0') where id = invoice_id;

  for line in
    select t.id, t.payable_minutes, t.charge_rate, w.display_name, b.starts_at
    from public.timesheets t
    join public.workers w on w.id = t.worker_id
    join public.bookings b on b.id = t.booking_id
    where t.client_id = p_client_id and t.agency_id = member.agency_id and t.status = 'admin_approved'
      and not exists (select 1 from public.invoice_items ii where ii.timesheet_id = t.id)
    order by b.starts_at, t.id
  loop
    line_pence := round((line.payable_minutes::numeric * round(line.charge_rate * 100)) / 60);
    net_pence := net_pence + line_pence;
    insert into public.invoice_items (agency_id, invoice_id, timesheet_id, description, quantity, unit_price, amount)
    values (
      member.agency_id, invoice_id, line.id,
      line.display_name || ' · ' || to_char(line.starts_at at time zone 'Europe/London', 'YYYY-MM-DD HH24:MI'),
      round(line.payable_minutes / 60.0, 2),
      line.charge_rate,
      round(line_pence / 100.0, 2)
    );
  end loop;

  tax_pence := round((net_pence::numeric * round(vat_percent * 100)) / 10000);
  update public.invoices
  set subtotal = round(net_pence / 100.0, 2),
      vat_amount = round(tax_pence / 100.0, 2),
      total = round((net_pence + tax_pence) / 100.0, 2),
      updated_at = now()
  where id = invoice_id;

  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'invoice', invoice_id::text, 'raised',
    jsonb_build_object('client_id', p_client_id, 'net_pence', net_pence, 'vat_pence', tax_pence));
  return invoice_id;
end;
$$;

create or replace function public.list_operational_notices()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.agency_memberships%rowtype;
begin
  select * into member from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and m.role in ('owner', 'admin', 'scheduler', 'finance')
  order by m.id limit 1;
  if member.id is null then raise exception 'Agency access required'; end if;

  return coalesce((
    select jsonb_agg(item)
    from (
      select jsonb_build_object(
        'dedupeKey', 'late-clock:' || sp.id,
        'email', w.email,
        'phone', w.phone,
        'subject', 'Clock-in is late',
        'body', w.display_name || ' has not clocked in for ' || c.company_name || '.'
      ) item
      from public.shift_positions sp
      join public.bookings b on b.id = sp.booking_id
      join public.workers w on w.id = sp.assigned_worker_id
      join public.clients c on c.id = b.client_id
      left join public.attendance_records ar on ar.shift_position_id = sp.id
      where sp.agency_id = member.agency_id
        and sp.status = 'assigned'
        and b.starts_at < now() - interval '15 minutes'
        and b.starts_at > now() - interval '12 hours'
        and (ar.clocked_in_at is null)
      union all
      select jsonb_build_object(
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
      join public.workers w on w.id = d.worker_id
      where d.agency_id = member.agency_id
        and d.status = 'verified'
        and d.expires_on is not null
        and d.expires_on >= (now() at time zone 'Europe/London')::date
        and d.expires_on <= (now() at time zone 'Europe/London')::date + 14
    ) notices
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.raise_client_invoice(bigint) from public, anon;
revoke all on function public.list_operational_notices() from public, anon;
grant execute on function public.raise_client_invoice(bigint) to authenticated;
grant execute on function public.list_operational_notices() to authenticated;
