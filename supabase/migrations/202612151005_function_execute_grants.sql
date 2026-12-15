-- Security-definer RPCs stay callable by signed-in users only when the body
-- checks that caller's role and agency. These three write or read billing and
-- offer state for the service role (checkout, the portal, and maintenance).
-- Signed-in users must not execute them directly.
--
-- Audit of the functions the advisor listed. Each one below still runs as
-- security definer and is still granted to authenticated, because the app
-- calls it with the signed-in session. The body limits the caller:
--   accept_my_invites          auth.uid(), invites for that email only
--   anonymise_worker           owner or admin of that worker's agency
--   assign_worker_to_booking   owner, admin or scheduler of the booking's agency
--   bootstrap_agency           auth.uid(), and only when they have no agency
--   clock_shift                the assigned worker in that shift's agency
--   get_client_bookings        the client membership for those bookings
--   get_my_shift_offers        the worker membership, that worker's offers
--   get_shift_workspace        active membership; worker, client or staff branch
--   list_operational_notices   owner, admin, scheduler or finance of that agency
--   offer_shift                owner, admin or scheduler of the booking's agency
--   raise_client_invoice       owner, admin or finance, client in that agency
--   respond_to_shift_offer     the worker the offer was sent to, same agency
--   review_timesheet           that client, or owner, admin or finance of the agency
--   verify_worker_document     owner, admin or scheduler of the document's agency

drop function if exists public.attach_stripe_customer(text);
drop function if exists public.billing_customer_id();

create or replace function public.billing_customer_id(p_agency_id bigint)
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
  where a.id = p_agency_id;
  if not found then
    raise exception 'Agency was not found';
  end if;
  return customer;
end;
$$;

create or replace function public.attach_stripe_customer(p_agency_id bigint, p_customer text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing text;
begin
  if nullif(btrim(p_customer), '') is null then
    raise exception 'Stripe customer is required';
  end if;
  select a.stripe_customer_id into existing
  from public.agencies a
  where a.id = p_agency_id
  for update;
  if not found then
    raise exception 'Agency was not found';
  end if;
  if existing is not null and existing <> p_customer then
    raise exception 'This agency already has a billing customer';
  end if;
  update public.agencies
  set stripe_customer_id = p_customer, updated_at = now()
  where id = p_agency_id;
end;
$$;

revoke all on function public.expire_and_cascade_offers() from public, anon, authenticated;
revoke all on function public.billing_customer_id(bigint) from public, anon, authenticated;
revoke all on function public.attach_stripe_customer(bigint, text) from public, anon, authenticated;

grant execute on function public.expire_and_cascade_offers() to service_role;
grant execute on function public.billing_customer_id(bigint) to service_role;
grant execute on function public.attach_stripe_customer(bigint, text) to service_role;
