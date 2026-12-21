import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/202612212310_alerts_and_notifications.sql", "utf8");

describe("round 2 alerts and notifications", () => {
  it("stops missed check-in alerts after the shift ends and keeps own-row updates", () => {
    expect(sql).toContain("b.ends_at > now()");
    expect(sql).toContain("interval '15 minutes'");
    expect(sql).toContain("drop policy if exists notifications_staff_all");
    expect(sql).toContain("notifications_staff_select");
    expect(sql).not.toContain("for all");
    expect(sql).toContain("grant execute on function public.sync_missed_checkin_alerts() to authenticated");
  });
});
