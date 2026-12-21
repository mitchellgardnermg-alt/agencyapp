import { describe, expect, it } from "vitest";
import { isStillToFill } from "./open-cover";

const now = new Date("2026-12-21T12:20:00Z");

describe("isStillToFill", () => {
  it("counts an open place on a shift that has not finished", () => {
    expect(isStillToFill({
      positionStatus: "open",
      bookingStatus: "unfilled",
      endsAt: "2026-12-21T18:00:00Z",
    }, now)).toBe(true);
    expect(isStillToFill({
      positionStatus: "offered",
      bookingStatus: "partially_filled",
      endsAt: "2026-12-21T18:00:00Z",
    }, now)).toBe(true);
  });

  it("ignores finished, cancelled and already filled places", () => {
    expect(isStillToFill({
      positionStatus: "open",
      bookingStatus: "unfilled",
      endsAt: "2026-12-20T18:00:00Z",
    }, now)).toBe(false);
    expect(isStillToFill({
      positionStatus: "open",
      bookingStatus: "cancelled",
      endsAt: "2026-12-21T18:00:00Z",
    }, now)).toBe(false);
    expect(isStillToFill({
      positionStatus: "assigned",
      bookingStatus: "fully_staffed",
      endsAt: "2026-12-21T18:00:00Z",
    }, now)).toBe(false);
  });
});
