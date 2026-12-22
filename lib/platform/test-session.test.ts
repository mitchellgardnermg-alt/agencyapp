import { describe, expect, it } from "vitest";
import { parseCreatorTestSession, sealCreatorTestSession, type CreatorTestSession } from "./test-session";

const payload: CreatorTestSession = {
  creatorId: "creator-id",
  creatorEmail: "creator@example.com",
  targetId: "worker-id",
  targetEmail: "creator+worker@example.com",
  expiresAt: 2_000,
};

describe("creator test session marker", () => {
  it("round trips a valid signed marker", () => {
    const value = sealCreatorTestSession(payload, "secret");
    expect(parseCreatorTestSession(value, "secret", 1_000)).toEqual(payload);
  });

  it("rejects tampering, the wrong secret and expired markers", () => {
    const value = sealCreatorTestSession(payload, "secret");
    expect(parseCreatorTestSession(`${value}x`, "secret", 1_000)).toBeNull();
    expect(parseCreatorTestSession(value, "other-secret", 1_000)).toBeNull();
    expect(parseCreatorTestSession(value, "secret", 2_001)).toBeNull();
  });
});
