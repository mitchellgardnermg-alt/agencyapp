import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("offer SQL", () => {
  it("accepts an offer without an ambiguous booking_id", () => {
    const sql = readFileSync("supabase/migrations/202612161700_fix_respond_to_shift_offer.sql", "utf8");
    expect(sql).toContain("v_booking_id bigint");
    expect(sql).toContain("shift_positions.booking_id = v_booking_id");
    expect(sql).not.toMatch(/where booking_id = booking_id/);
    expect(sql).toContain("return 'accepted'");
  });

  it("refuses a repeat offer in plain words and caps expiry at the shift start", () => {
    const sql = readFileSync("supabase/migrations/202612161701_offer_shift_reoffer_and_expiry.sql", "utf8");
    expect(sql).toContain("This worker has already had an offer for this shift, or no open position remains. Use Assign now or offer it to someone else.");
    expect(sql).toContain("least(now() + make_interval(hours => p_hours), target_start)");
  });
});
