import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/202612151005_function_execute_grants.sql", "utf8");

describe("function execute grants", () => {
  it("keeps billing and offer cascade on the service role", () => {
    expect(sql).toContain("revoke all on function public.expire_and_cascade_offers() from public, anon, authenticated");
    expect(sql).toContain("revoke all on function public.billing_customer_id(bigint) from public, anon, authenticated");
    expect(sql).toContain("revoke all on function public.attach_stripe_customer(bigint, text) from public, anon, authenticated");
    expect(sql).toContain("grant execute on function public.expire_and_cascade_offers() to service_role");
    expect(sql).toContain("grant execute on function public.billing_customer_id(bigint) to service_role");
    expect(sql).toContain("grant execute on function public.attach_stripe_customer(bigint, text) to service_role");
    expect(sql).not.toContain("grant execute on function public.attach_stripe_customer(bigint, text) to authenticated");
    expect(sql).not.toContain("grant execute on function public.billing_customer_id(bigint) to authenticated");
    expect(sql).not.toContain("grant execute on function public.expire_and_cascade_offers() to authenticated");
  });

  it("records the role check for every signed-in security-definer call", () => {
    for (const name of [
      "accept_my_invites",
      "anonymise_worker",
      "assign_worker_to_booking",
      "bootstrap_agency",
      "clock_shift",
      "get_client_bookings",
      "get_my_shift_offers",
      "get_shift_workspace",
      "list_operational_notices",
      "offer_shift",
      "raise_client_invoice",
      "respond_to_shift_offer",
      "review_timesheet",
      "verify_worker_document",
    ]) {
      expect(sql).toContain(name);
    }
    expect(sql).toContain("owner or admin of that worker's agency");
  });
});
