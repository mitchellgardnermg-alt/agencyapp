import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FOOD_HYGIENE_REQUIRED, RTW_REQUIRED } from "./assignment";
import { TIMESHEET_LOCKED, TIMESHEET_NEEDS_CLIENT } from "./timesheet";

const sql = readFileSync(new URL("../../supabase/migrations/202612151001_integrity_compliance.sql", import.meta.url), "utf8");

describe("integrity migration", () => {
  it("uses the same compliance and timesheet messages as the domain rules", () => {
    expect(sql).toContain(RTW_REQUIRED);
    expect(sql).toContain(FOOD_HYGIENE_REQUIRED);
    expect(sql).toContain(TIMESHEET_NEEDS_CLIENT);
    expect(sql).toContain(TIMESHEET_LOCKED);
  });

  it("removes direct edits of attendance, timesheets and audit logs", () => {
    expect(sql).toContain("drop policy if exists worker_attendance_self");
    expect(sql).toContain("drop policy if exists timesheets_staff_all");
    expect(sql).toContain("drop policy if exists audit_logs_staff_all");
    expect(sql).toContain("Demo seeding has been removed");
  });
});
