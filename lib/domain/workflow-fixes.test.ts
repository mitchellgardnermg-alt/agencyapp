import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync("supabase/migrations/202612162300_fix_core_workflow_integrity.sql", "utf8");

describe("core workflow migration", () => {
  it("commits expired offer state instead of raising and rolling it back", () => {
    expect(migration).toContain("perform private.cascade_agency_offers(member.agency_id);");
    expect(migration).toContain("return 'expired';");
  });

  it("creates worker and client records through atomic RPCs", () => {
    expect(migration).toContain("function public.create_worker_account");
    expect(migration).toContain("function public.create_client_account");
  });

  it("schedules offer cascading independently of the hosting plan", () => {
    expect(migration).toContain("'shiftpilot-offer-cascade'");
    expect(migration).toContain("'*/10 * * * *'");
    expect(migration).toContain("least(now() + interval '4 hours', pos.starts_at)");
  });
});
