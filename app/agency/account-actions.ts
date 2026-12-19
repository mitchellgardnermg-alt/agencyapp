"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { checkoutTrialEnd, priceIdForPlan } from "@/lib/domain/plans";
import { integrationIdentifier, stripeClient } from "@/lib/billing/stripe";
import { requireSeatCapacity } from "@/lib/billing/guard";
import { ADMIN_ROLES, requireRole } from "@/lib/session";
import { sendMagicLink, siteUrl } from "@/lib/site";
import { createServiceClient } from "@/lib/supabase/service";
import { friendlyError } from "@/lib/errors";

function fail(message: string, path = "/agency/settings"): never {
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

const brandingSchema = z.object({
  displayName: z.string().trim().min(2).max(80),
  emailFromName: z.string().trim().min(2).max(80),
  brandColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Choose a colour as a hex value such as #2563eb"),
  address: z.string().trim().max(240).optional().default(""),
  vatNumber: z.string().trim().max(40).optional().default(""),
});

const inviteSchema = z.object({
  email: z.string().trim().email(),
  role: z.enum(["admin", "scheduler", "finance"]),
});

function billingClient() {
  try {
    return createServiceClient();
  } catch {
    fail("Billing not set up yet");
  }
}

export async function updateBranding(formData: FormData) {
  const session = await requireRole(ADMIN_ROLES);
  const parsed = brandingSchema.safeParse({
    displayName: formData.get("displayName"),
    emailFromName: formData.get("emailFromName"),
    brandColor: formData.get("brandColor"),
    address: formData.get("address") ?? "",
    vatNumber: formData.get("vatNumber") ?? "",
  });
  if (!parsed.success) fail(parsed.error.issues[0]?.message ?? "Check the branding");
  const file = formData.get("logo");
  let logoPath: string | undefined;
  if (file instanceof File && file.size > 0) {
    if (file.size > 2 * 1024 * 1024) fail("Logo must be 2 MB or smaller");
    const extension = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }[file.type];
    if (!extension) fail("Upload a PNG, JPEG or WebP logo");
    logoPath = `${session.membership.agency_id}/logo.${extension}`;
    const { error: uploadError } = await session.supabase.storage.from("agency-logos").upload(logoPath, file, {
      contentType: file.type,
      upsert: true,
    });
    if (uploadError) fail(friendlyError(uploadError));
  }
  const { error } = await session.supabase.from("agencies").update({
    display_name: parsed.data.displayName,
    email_from_name: parsed.data.emailFromName,
    brand_color: parsed.data.brandColor.toLowerCase(),
    address: parsed.data.address || null,
    vat_number: parsed.data.vatNumber || null,
    ...(logoPath ? { logo_path: logoPath } : {}),
  }).eq("id", session.membership.agency_id);
  if (error) fail(friendlyError(error));
  revalidatePath("/agency", "layout");
  redirect("/agency/settings?notice=Branding saved");
}

export async function inviteStaff(formData: FormData) {
  const session = await requireRole(ADMIN_ROLES);
  const parsed = inviteSchema.safeParse({ email: formData.get("email"), role: formData.get("role") });
  if (!parsed.success) fail("Enter a work email and choose admin, scheduler or finance");
  await requireSeatCapacity(session, "/agency/settings");
  const { error } = await session.supabase.from("invites").insert({
    agency_id: session.membership.agency_id,
    email: parsed.data.email,
    role: parsed.data.role,
    invited_by: session.user.id,
    status: "pending",
  });
  if (error) fail(error.code === "23505" ? "That person already has a pending invite" : friendlyError(error));
  const linkError = await sendMagicLink(parsed.data.email, "/agency/dashboard");
  if (linkError) fail(linkError);
  revalidatePath("/agency/settings");
  redirect("/agency/settings?notice=Staff invite sent");
}

export async function startCheckout(formData: FormData) {
  const session = await requireRole(["owner"]);
  const plan = String(formData.get("plan") ?? "");
  const price = priceIdForPlan(plan);
  if (!price) fail("Billing not set up yet");
  const { data: agency, error: agencyError } = await session.supabase
    .from("agencies")
    .select("display_name, name, trial_ends_at")
    .eq("id", session.membership.agency_id)
    .single();
  if (agencyError || !agency) fail("Agency billing could not be read");
  const { data: profile } = await session.supabase.from("profiles").select("email").eq("id", session.user.id).single();
  let stripe;
  try {
    stripe = stripeClient();
  } catch {
    fail("Billing not set up yet");
  }
  const billing = billingClient();
  const agencyId = session.membership.agency_id;
  const { data: existingCustomer, error: customerError } = await billing.rpc("billing_customer_id", { p_agency_id: agencyId });
  if (customerError) fail(friendlyError(customerError));
  let customerId = typeof existingCustomer === "string" ? existingCustomer : "";
  if (!customerId) {
    const customer = await stripe.customers.create({
      email: profile?.email ?? undefined,
      name: agency.display_name || agency.name,
      metadata: { agency_id: String(agencyId) },
    });
    const { error: attachError } = await billing.rpc("attach_stripe_customer", {
      p_agency_id: agencyId,
      p_customer: customer.id,
    });
    if (attachError) {
      const { data: retry } = await billing.rpc("billing_customer_id", { p_agency_id: agencyId });
      customerId = typeof retry === "string" ? retry : "";
      if (!customerId) fail(friendlyError(attachError));
    } else {
      customerId = customer.id;
    }
  }
  const trialEnd = checkoutTrialEnd(agency.trial_ends_at ? new Date(agency.trial_ends_at) : null, new Date());
  const checkout = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: String(session.membership.agency_id),
    line_items: [{ price, quantity: 1 }],
    subscription_data: {
      ...(trialEnd ? { trial_end: trialEnd } : {}),
      metadata: { agency_id: String(session.membership.agency_id) },
    },
    success_url: `${siteUrl()}/agency/settings?notice=Subscription%20updated`,
    cancel_url: `${siteUrl()}/agency/settings?notice=Checkout%20cancelled`,
    locale: "en-GB",
    integration_identifier: integrationIdentifier(),
  });
  if (!checkout.url) fail("Stripe did not return a checkout page");
  redirect(checkout.url);
}

export async function openBillingPortal() {
  const session = await requireRole(["owner"]);
  const { data: customerId, error } = await billingClient().rpc("billing_customer_id", {
    p_agency_id: session.membership.agency_id,
  });
  if (error) fail(friendlyError(error));
  if (typeof customerId !== "string" || !customerId) fail("Subscribe before opening the billing portal");
  let stripe;
  try {
    stripe = stripeClient();
  } catch {
    fail("Billing not set up yet");
  }
  const portal = await stripe.billingPortal.sessions.create({
    customer: customerId,
    return_url: `${siteUrl()}/agency/settings`,
    locale: "en-GB",
  });
  redirect(portal.url);
}

export async function setClockPhoto(formData: FormData) {
  const session = await requireRole(ADMIN_ROLES);
  const enabled = formData.get("required") === "yes";
  const { error } = await session.supabase.rpc("set_clock_photo_required", { p_enabled: enabled });
  if (error) fail(friendlyError(error));
  revalidatePath("/agency/settings");
  revalidatePath("/employee/dashboard");
  redirect("/agency/settings?notice=Clock-in photo setting saved");
}

export async function setDropoutCutoff(formData: FormData) {
  const session = await requireRole(ADMIN_ROLES);
  const hours = Number(formData.get("hours"));
  if (!Number.isInteger(hours) || hours < 0 || hours > 72) fail("The cut-off must be between 0 and 72 hours");
  const { error } = await session.supabase.rpc("set_dropout_cutoff", { p_hours: hours });
  if (error) fail(friendlyError(error));
  revalidatePath("/agency/settings");
  redirect("/agency/settings?notice=Drop-out cut-off saved");
}

export async function anonymiseWorker(formData: FormData) {
  const session = await requireRole(ADMIN_ROLES);
  const workerId = Number(formData.get("workerId"));
  if (!workerId) fail("Choose a worker", "/agency/privacy");
  const { error } = await session.supabase.rpc("anonymise_worker", { p_worker_id: workerId });
  if (error) fail(friendlyError(error), "/agency/privacy");
  revalidatePath("/agency/privacy");
  revalidatePath("/agency/people");
  redirect("/agency/privacy?notice=Worker record anonymised. Right-to-work evidence is kept for two years after they leave.");
}
