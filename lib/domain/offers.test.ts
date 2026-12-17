import { describe, expect, it } from "vitest";
import { OFFER_CLOSED, OFFER_EXPIRED, offerResultNotice, respondToOffer } from "./offers";

const now = new Date("2026-12-15T12:00:00Z");

describe("shift offers", () => {
  it("accepts and declines a pending offer before it expires", () => {
    const expiresAt = new Date("2026-12-15T16:00:00Z");
    expect(respondToOffer({ status: "pending", decision: "accept", now, expiresAt })).toEqual({ status: "accepted" });
    expect(respondToOffer({ status: "pending", decision: "decline", now, expiresAt })).toEqual({ status: "declined" });
  });

  it("rejects an expired or already closed offer", () => {
    const expired = respondToOffer({ status: "pending", decision: "accept", now, expiresAt: now });
    const closed = respondToOffer({ status: "declined", decision: "accept", now, expiresAt: new Date("2026-12-15T16:00:00Z") });
    expect("error" in expired && expired.error).toBe(OFFER_EXPIRED);
    expect("error" in closed && closed.error).toBe(OFFER_CLOSED);
  });

  it("says an expired offer moved on only when another worker was offered it", () => {
    expect(offerResultNotice("expired_reoffered", "accept")).toBe("That offer expired and has moved to the next eligible worker");
    expect(offerResultNotice("expired", "accept")).toBe("That offer has expired");
    expect(offerResultNotice("accepted", "accept")).toBe("Shift accepted");
    expect(offerResultNotice("declined", "decline")).toBe("Offer declined");
  });
});
