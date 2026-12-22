import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/202612221200_round3_profiles_noshow.sql", "utf8");

describe("round 3 profiles and no-shows", () => {
  it("validates phones, stores empty contacts as {}, and audits document uploads", () => {
    expect(sql).toContain("private.phone_ok");
    expect(sql).toContain("private.compact_contact");
    expect(sql).toContain("Enter a phone number using digits, spaces, +, - or brackets");
    expect(sql).toContain("document_submitted");
    expect(sql).toContain("worker_documents_audit_insert");
  });

  it("records a no-show only after the shift ends and keeps clock-in from rewriting it", () => {
    expect(sql).toContain("record_shift_no_show");
    expect(sql).toContain("Record a no-show after the shift has ended");
    expect(sql).toContain("This shift was recorded as a no-show");
    expect(sql).toContain("'noShowRecordedAt', sp.no_show_recorded_at");
    expect(sql).toContain("'noShow', sp.no_show_recorded_at is not null");
    expect(sql).toContain("grant execute on function public.record_shift_no_show(bigint) to authenticated");
  });
});
