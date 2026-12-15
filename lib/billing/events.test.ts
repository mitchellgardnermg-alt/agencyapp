import { describe, expect, it } from "vitest";
import { patchForStripeEvent } from "./events";

const prices = { starter: "price_s", growth: "price_g", pro: "price_p" };

describe("Stripe subscription sync", () => {
  it("maps a subscription to the agency plan and status", () => {
    const patch = patchForStripeEvent("customer.subscription.updated", {
      id: "sub_1",
      customer: "cus_1",
      status: "active",
      items: { data: [{ price: { id: "price_g" }, current_period_end: 1_800_000_000 }] },
    }, prices);
    expect(patch).toMatchObject({
      customerId: "cus_1",
      subscriptionId: "sub_1",
      status: "active",
      plan: "growth",
      periodEnd: new Date(1_800_000_000 * 1000).toISOString(),
    });
  });

  it("locks the agency when a payment fails or a dispute is opened", () => {
    expect(patchForStripeEvent("invoice.payment_failed", { customer: "cus_1", subscription: "sub_1" }, prices)?.status).toBe("past_due");
    expect(patchForStripeEvent("invoice.paid", { customer: "cus_1", amount_paid: 0 }, prices)).toBeNull();
    expect(patchForStripeEvent("invoice.paid", { customer: "cus_1", amount_paid: 9900 }, prices)).toMatchObject({ status: "active", alert: "" });
    expect(patchForStripeEvent("charge.dispute.created", { customer: "cus_1" }, prices)?.alert).toContain("dispute");
    expect(patchForStripeEvent("charge.refunded", { customer: "cus_1" }, prices)?.status).toBe("");
    expect(patchForStripeEvent("customer.created", { customer: "cus_1" }, prices)).toBeNull();
  });
});
