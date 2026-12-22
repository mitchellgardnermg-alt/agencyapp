import { describe, expect, it } from "vitest";
import { clientShiftProgress } from "./client-progress";

const now = new Date("2026-12-22T12:00:00Z");

describe("client shift progress", () => {
  it("shows who has checked in, who is still due, and who finished", () => {
    expect(clientShiftProgress({
      startsAt: "2026-12-22T08:00:00Z",
      endsAt: "2026-12-22T16:00:00Z",
      attendanceStatus: "clocked_in",
    }, now)).toBe("Checked in");
    expect(clientShiftProgress({
      startsAt: "2026-12-22T18:00:00Z",
      endsAt: "2026-12-22T23:00:00Z",
    }, now)).toBe("Due");
    expect(clientShiftProgress({
      startsAt: "2026-12-21T18:00:00Z",
      endsAt: "2026-12-21T23:00:00Z",
      attendanceStatus: "completed",
    }, now)).toBe("Finished");
    expect(clientShiftProgress({
      startsAt: "2026-12-21T18:00:00Z",
      endsAt: "2026-12-21T23:00:00Z",
    }, now)).toBe("Did not clock in");
    expect(clientShiftProgress({
      startsAt: "2026-12-21T18:00:00Z",
      endsAt: "2026-12-21T23:00:00Z",
      noShow: true,
    }, now)).toBe("No show");
  });
});
