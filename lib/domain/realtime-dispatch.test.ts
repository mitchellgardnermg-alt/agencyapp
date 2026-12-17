import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync("supabase/migrations/202612170001_realtime_role_targeted_booking_dispatch.sql", "utf8");

describe("realtime role-targeted booking dispatch", () => {
  it("offers automatic bookings only to workers with the booking role", () => {
    expect(migration).toContain("private.dispatch_booking_offers");
    expect(migration).toContain("wr.job_role_id = booking.job_role_id");
    expect(migration).toContain("private.worker_shift_block(w.id, booking.id) is null");
  });

  it("keeps manual assignment as an explicit booking mode", () => {
    expect(migration).toContain("offer_mode in ('automatic', 'manual')");
    expect(migration).toContain("booking.offer_mode <> 'automatic'");
  });

  it("publishes worker offers for instant dashboard refresh", () => {
    expect(migration).toContain("alter publication supabase_realtime add table public.shift_offers");
    expect(migration).toContain("function public.set_worker_roles");
  });
});
