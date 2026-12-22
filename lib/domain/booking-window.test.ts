import { describe, expect, it } from "vitest";
import { bookingWindow, overlapsDay, pageOffset } from "./booking-window";

describe("booking windows", () => {
  const now = new Date("2026-12-22T12:00:00Z");

  it("classifies upcoming, in progress and past bookings", () => {
    expect(bookingWindow({ startsAt: "2026-12-22T18:00:00Z", endsAt: "2026-12-22T23:00:00Z", status: "unfilled" }, now)).toBe("upcoming");
    expect(bookingWindow({ startsAt: "2026-12-22T08:00:00Z", endsAt: "2026-12-22T16:00:00Z", status: "in_progress" }, now)).toBe("in_progress");
    expect(bookingWindow({ startsAt: "2026-12-21T18:00:00Z", endsAt: "2026-12-21T23:00:00Z", status: "unfilled" }, now)).toBe("past");
  });

  it("counts an overnight shift that started yesterday and is still running as overlapping today", () => {
    expect(overlapsDay(
      "2026-12-21T22:00:00Z",
      "2026-12-22T06:00:00Z",
      "2026-12-22T00:00:00Z",
      "2026-12-23T00:00:00Z",
    )).toBe(true);
    expect(overlapsDay(
      "2026-12-21T10:00:00Z",
      "2026-12-21T18:00:00Z",
      "2026-12-22T00:00:00Z",
      "2026-12-23T00:00:00Z",
    )).toBe(false);
  });

  it("pages past the first 50 bookings", () => {
    expect(pageOffset("2", 50)).toEqual({ page: 2, from: 50, to: 99 });
    expect(pageOffset("nope", 50)).toEqual({ page: 1, from: 0, to: 49 });
  });
});
