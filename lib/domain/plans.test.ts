import { describe, expect, it } from "vitest";
import {
  PLANS,
  READONLY_REASON,
  RTW_RETENTION,
  agencyAccess,
  checkoutTrialEnd,
  overSeatLimit,
  overWorkerLimit,
  planFromPriceId,
  rightToWorkDeletionAllowed,
} from "./plans";

describe("agency plans", () => {
  it("prices the three monthly plans in pounds", () => {
    expect(PLANS.starter.pricePence).toBe(9900);
    expect(PLANS.growth.pricePence).toBe(19900);
    expect(PLANS.pro.pricePence).toBe(29900);
    expect(PLANS.starter.activeWorkers).toBe(25);
    expect(PLANS.growth.recruiterSeats).toBe(5);
    expect(PLANS.pro.activeWorkers).toBe(300);
  });

  it("gives a new trial Growth limits and locks an unpaid agency", () => {
    const now = new Date("2026-06-01T12:00:00Z");
    const trial = agencyAccess({ status: "trialing", plan: null, trialEndsAt: "2026-06-10T12:00:00Z", now });
    expect(trial.mode).toBe("full");
    expect(trial.limits).toEqual({ activeWorkers: 100, recruiterSeats: 5 });

    const starter = agencyAccess({ status: "active", plan: "starter", trialEndsAt: null, now });
    expect(starter.mode).toBe("full");
    expect(starter.limits.activeWorkers).toBe(25);

    const expired = agencyAccess({ status: "trialing", plan: null, trialEndsAt: "2026-05-01T12:00:00Z", now });
    expect(expired.mode).toBe("readonly");
    expect(expired.reason).toBe(READONLY_REASON);

    for (const status of ["past_due", "unpaid", "canceled", "incomplete"]) {
      expect(agencyAccess({ status, plan: "growth", trialEndsAt: "2026-07-01T00:00:00Z", now }).mode).toBe("readonly");
    }
    expect(agencyAccess({ status: "active", plan: null, trialEndsAt: null, now }).mode).toBe("readonly");
  });

  it("keeps the remaining local trial and does not start another one inside 48 hours", () => {
    const now = new Date("2026-06-01T12:00:00Z");
    expect(checkoutTrialEnd(new Date("2026-06-10T12:00:00Z"), now)).toBe(Math.floor(new Date("2026-06-10T12:00:00Z").getTime() / 1000));
    expect(checkoutTrialEnd(new Date("2026-06-02T12:00:00Z"), now)).toBeNull();
    expect(checkoutTrialEnd(null, now)).toBeNull();
  });

  it("maps price ids and states the limit copy", () => {
    expect(planFromPriceId("price_g", { starter: "price_s", growth: "price_g", pro: "price_p" })).toBe("growth");
    expect(planFromPriceId("price_other", { starter: "price_s" })).toBeNull();
    expect(overWorkerLimit("Starter", 25)).toContain("25 active workers");
    expect(overSeatLimit("Growth", 5)).toContain("5 recruiter seats");
  });

  it("keeps right-to-work evidence for employment plus two years", () => {
    expect(RTW_RETENTION).toContain("employment plus two years");
    expect(rightToWorkDeletionAllowed(null, "2026-01-02")).toBe(false);
    expect(rightToWorkDeletionAllowed("2024-01-01", "2026-01-01")).toBe(false);
    expect(rightToWorkDeletionAllowed("2024-01-01", "2026-01-02")).toBe(true);
  });
});
