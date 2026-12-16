import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("agency timesheets query", () => {
  const source = readFileSync("app/agency/timesheets/page.tsx", "utf8");

  it("embeds the venue through the booking and throws when the query fails", () => {
    expect(source).toContain("bookings(starts_at, venues(name))");
    expect(source).not.toContain("clients(company_name), venues(name)");
    expect(source).toContain("must(");
    expect(source).toContain("one(one(sheet.bookings)?.venues)?.name");
  });
});
