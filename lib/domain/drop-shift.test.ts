import { describe, expect, it } from "vitest";
import { canDropShift } from "./drop-shift";

const now = new Date("2026-12-21T12:00:00Z");

describe("canDropShift", () => {
  it("allows a future shift that has not started attendance", () => {
    expect(canDropShift({ startsAt: "2026-12-21T18:00:00Z", attendanceStatus: "not_started" }, now)).toBe(true);
  });

  it("hides drop once the worker has clocked in, clocked out or completed", () => {
    expect(canDropShift({ startsAt: "2026-12-21T18:00:00Z", attendanceStatus: "clocked_in" }, now)).toBe(false);
    expect(canDropShift({ startsAt: "2026-12-21T18:00:00Z", attendanceStatus: "completed" }, now)).toBe(false);
    expect(canDropShift({ startsAt: "2026-12-21T10:00:00Z", attendanceStatus: "not_started" }, now)).toBe(false);
  });
});
