import { billingStatusFromStripe, planFromPriceId, type PlanId } from "@/lib/domain/plans";

export type BillingPatch = {
  customerId: string;
  subscriptionId: string;
  status: string;
  plan: string;
  periodEnd: string | null;
  alert: string | null;
};

function idOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "id" in value && typeof value.id === "string") return value.id;
  return "";
}

function planOf(object: Record<string, unknown>, prices: { starter?: string; growth?: string; pro?: string }): PlanId | null {
  const items = object.items;
  if (!items || typeof items !== "object" || !("data" in items) || !Array.isArray(items.data)) return null;
  const first = items.data[0];
  if (!first || typeof first !== "object" || !("price" in first)) return null;
  const price = first.price;
  const priceId = idOf(price) || (price && typeof price === "object" && "id" in price && typeof price.id === "string" ? price.id : "");
  return priceId ? planFromPriceId(priceId, prices) : null;
}

function periodEndOf(object: Record<string, unknown>): string | null {
  const direct = object.current_period_end;
  if (typeof direct === "number") return new Date(direct * 1000).toISOString();
  const items = object.items;
  if (!items || typeof items !== "object" || !("data" in items) || !Array.isArray(items.data)) return null;
  const first = items.data[0];
  if (!first || typeof first !== "object" || !("current_period_end" in first) || typeof first.current_period_end !== "number") return null;
  return new Date(first.current_period_end * 1000).toISOString();
}

export function patchForStripeEvent(
  type: string,
  object: Record<string, unknown>,
  prices: { starter?: string; growth?: string; pro?: string },
): BillingPatch | null {
  if (type === "customer.subscription.created" || type === "customer.subscription.updated" || type === "customer.subscription.deleted") {
    const customerId = idOf(object.customer);
    if (!customerId) return null;
    const stripeStatus = type === "customer.subscription.deleted" ? "canceled" : String(object.status ?? "");
    const status = billingStatusFromStripe(stripeStatus);
    if (!status) return null;
    return {
      customerId,
      subscriptionId: idOf(object.id),
      status,
      plan: planOf(object, prices) ?? "",
      periodEnd: periodEndOf(object),
      alert: null,
    };
  }

  if (type === "invoice.payment_failed" || type === "invoice.paid") {
    const customerId = idOf(object.customer);
    if (!customerId) return null;
    const paid = type === "invoice.paid" && typeof object.amount_paid === "number" && object.amount_paid > 0;
    if (type === "invoice.paid" && !paid) return null;
    return {
      customerId,
      subscriptionId: idOf(object.subscription),
      status: type === "invoice.payment_failed" ? "past_due" : "active",
      plan: "",
      periodEnd: null,
      alert: type === "invoice.payment_failed" ? "The latest invoice was not paid." : "",
    };
  }

  if (type === "charge.dispute.created" || type === "radar.early_fraud_warning.created") {
    const customerId = idOf(object.customer);
    if (!customerId) return null;
    return {
      customerId,
      subscriptionId: "",
      status: "past_due",
      plan: "",
      periodEnd: null,
      alert: type === "charge.dispute.created"
        ? "A card payment is in dispute. Review it in Stripe."
        : "Stripe Radar raised an early fraud warning. Review it in Stripe.",
    };
  }

  if (type === "charge.refunded") {
    const customerId = idOf(object.customer);
    if (!customerId) return null;
    return {
      customerId,
      subscriptionId: "",
      status: "",
      plan: "",
      periodEnd: null,
      alert: "A charge was refunded. Review it in Stripe.",
    };
  }

  return null;
}
