import { describe, expect, it } from "vitest";
import { canRecordNoShow } from "./no-show";

const now = new Date("2026-12-22T12:00:00Z");

describe("no-show recording", () => {
  it("lets the agency record a no-show after the shift ends with no clock-in", () => {
    expect(canRecordNoShow({
      startsAt: "2026-12-21T18:00:00Z",
      endsAt: "2026-12-21T23:00:00Z",
      positionStatus: "assigned",
      clockedInAt: null,
      bookingStatus: "unfilled",
    }, now)).toBe(true);
  });

  it("does not record a no-show while the shift is still running or after clock-in", () => {
    expect(canRecordNoShow({
      startsAt: "2026-12-22T08:00:00Z",
      endsAt: "2026-12-22T16:00:00Z",
      positionStatus: "assigned",
      clockedInAt: null,
    }, now)).toBe(false);
    expect(canRecordNoShow({
      startsAt: "2026-12-21T18:00:00Z",
      endsAt: "2026-12-21T23:00:00Z",
      positionStatus: "assigned",
      clockedInAt: "2026-12-21T18:05:00Z",
    }, now)).toBe(false);
    expect(canRecordNoShow({
      startsAt: "2026-12-21T18:00:00Z",
      endsAt: "2026-12-21T23:00:00Z",
      positionStatus: "assigned",
      noShowRecordedAt: "2026-12-22T08:00:00Z",
    }, now)).toBe(false);
  });
});
