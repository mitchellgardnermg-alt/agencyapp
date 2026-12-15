import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { patchForStripeEvent } from "@/lib/billing/events";
import { priceEnv } from "@/lib/domain/plans";
import { stripeClient } from "@/lib/billing/stripe";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function eventObject(stripe: Stripe, event: Stripe.Event): Promise<{ type: string; object: Record<string, unknown> } | null> {
  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    const subscription = session.subscription;
    const subscriptionId = typeof subscription === "string" ? subscription : subscription?.id;
    if (session.mode !== "subscription" || !subscriptionId) return null;
    const loaded = await stripe.subscriptions.retrieve(subscriptionId);
    return { type: "customer.subscription.updated", object: loaded as unknown as Record<string, unknown> };
  }
  if (event.type === "charge.dispute.created") {
    const charge = event.data.object.charge;
    const chargeId = typeof charge === "string" ? charge : charge?.id;
    if (!chargeId) return null;
    const loaded = await stripe.charges.retrieve(chargeId);
    return { type: event.type, object: { customer: loaded.customer } };
  }
  if (event.type === "radar.early_fraud_warning.created") {
    const charge = event.data.object.charge;
    const chargeId = typeof charge === "string" ? charge : charge?.id;
    if (!chargeId) return null;
    const loaded = await stripe.charges.retrieve(chargeId);
    return { type: event.type, object: { customer: loaded.customer } };
  }
  return { type: event.type, object: event.data.object as unknown as Record<string, unknown> };
}

export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !process.env.STRIPE_SECRET_KEY) {
    return NextResponse.json({ error: "Stripe webhook is not configured" }, { status: 500 });
  }
  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Missing signature" }, { status: 400 });
  const stripe = stripeClient();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(await request.text(), signature, secret);
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  const shaped = await eventObject(stripe, event);
  if (!shaped) return NextResponse.json({ received: true });
  const patch = patchForStripeEvent(shaped.type, shaped.object, priceEnv());
  if (!patch) return NextResponse.json({ received: true });

  let admin;
  try {
    admin = createServiceClient();
  } catch {
    return NextResponse.json({ error: "Service role is not configured" }, { status: 500 });
  }
  const { error } = await admin.rpc("apply_subscription_state", {
    p_customer: patch.customerId,
    p_subscription: patch.subscriptionId,
    p_status: patch.status,
    p_plan: patch.plan,
    p_period_end: patch.periodEnd,
    p_alert: patch.alert,
  });
  if (error) return NextResponse.json({ error: "Subscription was not saved" }, { status: 500 });
  return NextResponse.json({ received: true });
}
