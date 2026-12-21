import { describe, expect, it } from "vitest";
import { isMissedCheckIn } from "./missed-checkin";

const now = new Date("2026-12-21T12:20:00Z");

describe("isMissedCheckIn", () => {
  it("flags an assigned shift 15 minutes after start with no clock-in", () => {
    expect(isMissedCheckIn({
      startsAt: "2026-12-21T12:00:00Z",
      endsAt: "2026-12-21T18:00:00Z",
      positionStatus: "assigned",
      clockedInAt: null,
    }, now)).toBe(true);
  });

  it("waits through the grace period and clears after clock-in", () => {
    expect(isMissedCheckIn({
      startsAt: "2026-12-21T12:10:00Z",
      endsAt: "2026-12-21T18:00:00Z",
      positionStatus: "assigned",
    }, now)).toBe(false);
    expect(isMissedCheckIn({
      startsAt: "2026-12-21T12:00:00Z",
      endsAt: "2026-12-21T18:00:00Z",
      positionStatus: "assigned",
      clockedInAt: "2026-12-21T12:05:00Z",
    }, now)).toBe(false);
    expect(isMissedCheckIn({
      startsAt: "2026-12-21T12:00:00Z",
      endsAt: "2026-12-21T18:00:00Z",
      positionStatus: "completed",
    }, now)).toBe(false);
  });

  it("stops once the shift has ended", () => {
    expect(isMissedCheckIn({
      startsAt: "2026-12-20T18:00:00Z",
      endsAt: "2026-12-20T23:00:00Z",
      positionStatus: "assigned",
      clockedInAt: null,
    }, now)).toBe(false);
    expect(isMissedCheckIn({
      startsAt: "2026-12-21T12:00:00Z",
      endsAt: "2026-12-21T12:20:00Z",
      positionStatus: "assigned",
    }, now)).toBe(false);
  });
});
