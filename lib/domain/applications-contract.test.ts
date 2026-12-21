import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/202612211000_applications_profiles_checkin.sql", "utf8");

describe("applications, profiles and missed check-in migration", () => {
  it("keeps applications off the client role and enforces eligibility in the database", () => {
    expect(sql).toContain("create table public.shift_applications");
    expect(sql).toContain("shift_applications_worker_select");
    expect(sql).toContain("shift_applications_staff_select");
    expect(sql).not.toContain("shift_applications_client");
    expect(sql).toContain("private.worker_shift_block(member.worker_id, booking.id)");
    expect(sql).toContain("No open position remains");
    expect(sql).toContain("public.assign_worker_to_booking(application.booking_id, application.worker_id)");
  });

  it("audits profile edits and clears missed check-in alerts after clock-in", () => {
    expect(sql).toContain("update_own_worker_profile");
    expect(sql).toContain("update_own_client_profile");
    expect(sql).toContain("'profile_updated'");
    expect(sql).toContain("interval '15 minutes'");
    expect(sql).toContain("attendance_clear_missed_checkin");
    expect(sql).toContain("'photoPath', p.avatar_path");
    const clientView = sql.slice(sql.indexOf("create or replace function public.get_client_bookings()"));
    expect(clientView).not.toContain("pay_rate");
    expect(clientView).not.toContain("w.address");
    expect(clientView).not.toContain("storage_path");
  });
});
