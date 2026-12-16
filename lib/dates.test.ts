import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { shiftInterval, zonedWallTimeToUtc } from "./dates";

describe("Europe/London shift times", () => {
  it("stores winter wall-clock times as GMT", () => {
    expect(zonedWallTimeToUtc("2026-01-15", "17:00").toISOString()).toBe("2026-01-15T17:00:00.000Z");
  });

  it("stores summer wall-clock times as BST", () => {
    expect(zonedWallTimeToUtc("2026-07-01", "17:00").toISOString()).toBe("2026-07-01T16:00:00.000Z");
  });

  it("rolls an earlier end time into the next morning", () => {
    const result = shiftInterval("2026-07-01", "18:00", "00:30", new Date("2026-06-01T00:00:00Z"));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.endsAt.toISOString()).toBe("2026-07-01T23:30:00.000Z");
  });

  it("rejects a shift that has already started", () => {
    const result = shiftInterval("2026-01-15", "17:00", "23:00", new Date("2026-01-15T17:30:00Z"));
    expect(result).toEqual({ ok: false, error: "Choose a shift that starts in the future" });
  });

  it("rejects equal start and end times instead of a 24-hour shift", () => {
    const result = shiftInterval("2026-12-17", "17:00", "17:00", new Date("2026-12-01T00:00:00Z"));
    expect(result).toEqual({ ok: false, error: "The start and end times are the same" });
  });

  it("uses the same equal-time rule for availability windows", () => {
    const source = readFileSync("app/employee/actions.ts", "utf8");
    expect(source).toContain("const interval = shiftInterval(parsed.data.date, parsed.data.start, parsed.data.end)");
    expect(source).toContain("if (!interval.ok) fail(interval.error)");
  });

  it("allows an overnight shift of 16 hours and rejects a longer one", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const allowed = shiftInterval("2026-01-15", "08:00", "00:00", now);
    expect(allowed.ok).toBe(true);
    const tooLong = shiftInterval("2026-01-15", "07:00", "00:00", now);
    expect(tooLong).toEqual({ ok: false, error: "A shift can be at most 16 hours" });
  });
});
