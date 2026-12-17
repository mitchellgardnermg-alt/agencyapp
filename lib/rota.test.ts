import { describe, expect, it } from "vitest";
import { mondayOf } from "./dates";
import { clashIds, staffingLabel } from "./rota";

describe("rota", () => {
  it("starts the week on Monday", () => {
    expect(mondayOf("2026-12-16")).toBe("2026-12-14");
    expect(mondayOf("2026-12-14")).toBe("2026-12-14");
    expect(mondayOf("2026-12-20")).toBe("2026-12-14");
  });

  it("labels filled, unfilled and part-filled shifts", () => {
    expect(staffingLabel({ needed: 2, filled: 0 })).toBe("Unfilled");
    expect(staffingLabel({ needed: 2, filled: 1 })).toBe("Part-filled");
    expect(staffingLabel({ needed: 2, filled: 2 })).toBe("Filled");
  });

  it("warns when the same worker is on overlapping shifts", () => {
    const clashes = clashIds([
      { id: 1, startsAt: "2026-12-16T17:00:00Z", endsAt: "2026-12-16T23:00:00Z", needed: 1, filled: 1, workerIds: [9] },
      { id: 2, startsAt: "2026-12-16T22:00:00Z", endsAt: "2026-12-17T02:00:00Z", needed: 1, filled: 1, workerIds: [9] },
      { id: 3, startsAt: "2026-12-17T10:00:00Z", endsAt: "2026-12-17T14:00:00Z", needed: 1, filled: 1, workerIds: [9] },
    ]);
    expect([...clashes].sort()).toEqual([1, 2]);
  });
});
