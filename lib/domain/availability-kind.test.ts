import { describe, expect, it } from "vitest";
import { parseAvailabilityKind } from "./availability-kind";

describe("availability kind", () => {
  it("keeps unavailable windows as unavailable", () => {
    expect(parseAvailabilityKind("unavailable")).toBe("unavailable");
    expect(parseAvailabilityKind("available")).toBe("available");
    expect(parseAvailabilityKind("busy")).toBeNull();
  });
});
