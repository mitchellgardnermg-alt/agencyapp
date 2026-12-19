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

  it("drops an unclocked shift after a 30 minute grace and prefers the shift whose clock-in window is open", () => {
    const missed = { id: 1, startsAt: "2026-12-16T00:00:00Z", endsAt: "2026-12-16T01:00:00Z", attendanceStatus: "not_started" };
    const upcoming = { id: 2, startsAt: "2026-12-16T14:00:00Z", endsAt: "2026-12-16T20:00:00Z", attendanceStatus: "not_started" };
    expect(actionableShift([missed, upcoming], now)?.id).toBe(2);
    expect(actionableShift([upcoming, missed], now)?.id).toBe(2);
  });

  it("keeps a just-finished unclocked shift until the next clock-in window opens", () => {
    const justEnded = { id: 1, startsAt: "2026-12-16T06:00:00Z", endsAt: "2026-12-16T11:40:00Z", attendanceStatus: "not_started" };
    const later = { id: 2, startsAt: "2026-12-16T18:00:00Z", endsAt: "2026-12-16T23:00:00Z", attendanceStatus: "not_started" };
    expect(actionableShift([justEnded, later], now)?.id).toBe(1);
  });

  it("lets a just-finished shift give way once the next clock-in window is open", () => {
    const justEnded = { id: 1, startsAt: "2026-12-16T06:00:00Z", endsAt: "2026-12-16T11:40:00Z", attendanceStatus: "not_started" };
    const soon = { id: 2, startsAt: "2026-12-16T15:00:00Z", endsAt: "2026-12-16T20:00:00Z", attendanceStatus: "not_started" };
    expect(actionableShift([justEnded, soon], now)?.id).toBe(2);
  });

  it("drops a clocked-in shift that is more than 12 hours past its end", () => {
    const stuck = { id: 1, startsAt: "2026-12-14T08:00:00Z", endsAt: "2026-12-15T20:00:00Z", attendanceStatus: "clocked_in" };
    const upcoming = { id: 2, startsAt: "2026-12-16T14:00:00Z", endsAt: "2026-12-16T20:00:00Z", attendanceStatus: "not_started" };
    expect(actionableShift([stuck, upcoming], now)?.id).toBe(2);
    expect(actionableShift([stuck], now)).toBeUndefined();
  });
});
