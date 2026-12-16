import { describe, expect, it } from "vitest";
import { formatDate } from "./format";

describe("formatDate", () => {
  it("prints a date-only value in UK form without shifting the calendar day", () => {
    expect(formatDate("2028-12-31")).toBe("31 Dec 2028");
    expect(formatDate("2026-12-16")).toBe("16 Dec 2026");
  });
});
