-- Invoice address and VAT number are printed on the PDF. vat_rate stays the percent.
-- Authenticated updates are column-granted, so the new columns need their own grant.
alter table public.agencies
  add column if not exists address text,
  add column if not exists vat_number text;

grant update (address, vat_number) on public.agencies to authenticated;

-- Workers record an export from a POST. They need to see their own rows so a repeat
-- within a day does not insert another request. Admins already have a select policy.
create policy privacy_worker_select on public.privacy_requests
  for select to authenticated
  using (
    worker_id = (select private.current_worker_id(agency_id))
    and requested_by = (select auth.uid())
  );

-- A zero total used to raise a draft. Refuse it. The line description uses an ASCII
-- hyphen because the PDF font cannot draw a middle dot. Drafts stay drafts until issued.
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
      line.display_name || ' - ' || to_char(line.starts_at at time zone 'Europe/London', 'YYYY-MM-DD HH24:MI'),
      round(line.payable_minutes / 60.0, 2),
      line.charge_rate,
      round(line_pence / 100.0, 2)
    );
  end loop;

  if net_pence <= 0 then
    raise exception 'No billable hours';
  end if;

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

create or replace function public.issue_client_invoice(p_invoice_id bigint)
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
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner', 'admin', 'finance')
  order by m.id limit 1;
  if member.id is null then raise exception 'Finance access required'; end if;
  update public.invoices
  set status = 'sent', sent_at = now(), updated_at = now()
  where id = p_invoice_id and agency_id = member.agency_id and status = 'draft';
  get diagnostics updated = row_count;
  if updated = 0 then raise exception 'That invoice is not a draft'; end if;
  insert into public.audit_logs (agency_id, actor_id, entity_type, entity_id, action, new_data)
  values (member.agency_id, (select auth.uid()), 'invoice', p_invoice_id::text, 'issued', jsonb_build_object('status', 'sent'));
  return 'sent';
end;
$$;

revoke all on function public.raise_client_invoice(bigint) from public, anon;
revoke all on function public.issue_client_invoice(bigint) from public, anon;
grant execute on function public.raise_client_invoice(bigint) to authenticated;
grant execute on function public.issue_client_invoice(bigint) to authenticated;
