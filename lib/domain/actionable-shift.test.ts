import { describe, expect, it } from "vitest";
import { actionableShift } from "./actionable-shift";

const now = new Date("2026-12-16T12:00:00Z");

describe("actionableShift", () => {
  it("skips a stale missed shift and selects the current shift", () => {
    const shifts = [
      { id: 1, startsAt: "2026-12-14T08:00:00Z", endsAt: "2026-12-14T16:00:00Z", attendanceStatus: "not_started" },
      { id: 2, startsAt: "2026-12-16T13:00:00Z", endsAt: "2026-12-16T20:00:00Z", attendanceStatus: "not_started" },
    ];
    expect(actionableShift(shifts, now)?.id).toBe(2);
  });

  it("keeps an active clocked-in shift ahead of later work", () => {
    const shifts = [
      { id: 1, startsAt: "2026-12-16T08:00:00Z", endsAt: "2026-12-16T11:00:00Z", attendanceStatus: "clocked_in" },
      { id: 2, startsAt: "2026-12-16T13:00:00Z", endsAt: "2026-12-16T20:00:00Z", attendanceStatus: "not_started" },
    ];
    expect(actionableShift(shifts, now)?.id).toBe(1);
  });
});
