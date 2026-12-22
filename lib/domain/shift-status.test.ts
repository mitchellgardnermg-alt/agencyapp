import { describe, expect, it } from "vitest";
import { scheduleStatus, splitSchedule } from "./shift-status";

const now = new Date("2026-12-22T12:00:00Z");

describe("worker schedule status", () => {
  it("keeps a future shift as not started", () => {
    expect(scheduleStatus({
      startsAt: "2026-12-22T18:00:00Z",
      endsAt: "2026-12-22T23:00:00Z",
      attendanceStatus: "not_started",
    }, now)).toBe("Not started");
  });

  it("shows a finished clocked shift as completed", () => {
    expect(scheduleStatus({
      startsAt: "2026-12-21T18:00:00Z",
      endsAt: "2026-12-21T23:00:00Z",
      attendanceStatus: "completed",
    }, now)).toBe("Completed");
  });

  it("shows an ended shift with no clock-in as no clock-in", () => {
    expect(scheduleStatus({
      startsAt: "2026-12-21T18:00:00Z",
      endsAt: "2026-12-21T23:00:00Z",
      attendanceStatus: "not_started",
    }, now)).toBe("No clock-in");
  });

  it("shows a recorded no-show on the worker history", () => {
    expect(scheduleStatus({
      startsAt: "2026-12-21T18:00:00Z",
      endsAt: "2026-12-21T23:00:00Z",
      attendanceStatus: "not_started",
      noShowRecordedAt: "2026-12-22T08:00:00Z",
    }, now)).toBe("No show");
  });

  it("splits upcoming and past shifts", () => {
    const split = splitSchedule([
      { startsAt: "2026-12-22T18:00:00Z", endsAt: "2026-12-22T23:00:00Z" },
      { startsAt: "2026-12-21T18:00:00Z", endsAt: "2026-12-21T23:00:00Z" },
      { startsAt: "2026-12-22T08:00:00Z", endsAt: "2026-12-22T16:00:00Z" },
    ], now);
    expect(split.upcoming.map((row) => row.startsAt)).toEqual([
      "2026-12-22T08:00:00Z",
      "2026-12-22T18:00:00Z",
    ]);
    expect(split.past.map((row) => row.startsAt)).toEqual(["2026-12-21T18:00:00Z"]);
  });
});
