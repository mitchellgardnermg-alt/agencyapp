import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { overWorkerLimit } from "./plans";

const migration = readFileSync("supabase/migrations/202612162300_fix_core_workflow_integrity.sql", "utf8");
const tightened = readFileSync("supabase/migrations/202612171300_offer_expiry_worker_cap.sql", "utf8");

describe("core workflow migration", () => {
  it("commits expired offer state instead of raising and rolling it back", () => {
    expect(migration).toContain("perform private.cascade_agency_offers(member.agency_id);");
    expect(migration).toContain("return 'expired';");
  });

  it("creates worker and client records through atomic RPCs", () => {
    expect(migration).toContain("function public.create_worker_account");
    expect(migration).toContain("function public.create_client_account");
  });

  it("tells an expired offer apart from one that was passed on, and caps workers in the account function", () => {
    expect(tightened).toContain("return 'expired_reoffered';");
    expect(tightened).toContain("return 'expired';");
    expect(tightened).toContain("perform private.cascade_agency_offers(member.agency_id);");
    expect(tightened).toContain("v_booking_id");
    expect(tightened).toContain("allows % active workers. Upgrade the plan to add more.");
    expect(overWorkerLimit("Starter", 25)).toBe("Starter allows 25 active workers. Upgrade the plan to add more.");
    expect(tightened).toContain("private.worker_cap(plan, status, trial)");
    expect(tightened).toContain("private.assert_agency_writable(member.agency_id)");
  });

  it("schedules offer cascading independently of the hosting plan", () => {
    expect(migration).toContain("'shiftpilot-offer-cascade'");
    expect(migration).toContain("'*/10 * * * *'");
    expect(migration).toContain("least(now() + interval '4 hours', pos.starts_at)");
  });
});
