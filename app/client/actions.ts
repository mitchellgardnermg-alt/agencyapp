"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { shiftInterval } from "@/lib/dates";
import { friendlyError, missingDatabaseChange } from "@/lib/errors";
import { clientAddresses, clientProfileSchema, firstFieldErrors, type ProfileActionState } from "@/lib/domain/profile";
import { requireRole } from "@/lib/session";

function fail(message: string): never {
  redirect(`/client/bookings?error=${encodeURIComponent(message)}`);
}

const requestSchema = z.object({
  venueId: z.coerce.number().int().positive(),
  roleId: z.coerce.number().int().positive(),
  needed: z.coerce.number().int().min(1).max(50),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  start: z.string().regex(/^\d{2}:\d{2}$/),
  end: z.string().regex(/^\d{2}:\d{2}$/),
  breakMinutes: z.coerce.number().int().min(0).max(180),
  notes: z.string().trim().max(500).optional().default(""),
});

export async function requestBooking(formData: FormData) {
  const session = await requireRole(["client"]);
  const parsed = requestSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(parsed.error.issues[0]?.message ?? "Check the request");
  const { data: agency } = await session.supabase.from("agencies").select("timezone").eq("id", session.membership.agency_id).maybeSingle();
  const interval = shiftInterval(parsed.data.date, parsed.data.start, parsed.data.end, new Date(), agency?.timezone || "Europe/London");
  if (!interval.ok) fail(interval.error);
  const { error } = await session.supabase.rpc("submit_booking_request", {
    p_venue_id: parsed.data.venueId,
    p_role_id: parsed.data.roleId,
    p_starts_at: interval.startsAt.toISOString(),
    p_ends_at: interval.endsAt.toISOString(),
    p_workers: parsed.data.needed,
    p_break_minutes: parsed.data.breakMinutes,
    p_notes: parsed.data.notes || null,
  });
  if (error) fail(friendlyError(error));
  revalidatePath("/client/bookings");
  redirect("/client/bookings?notice=Request sent to the agency");
}

export async function updateClientProfile(_state: ProfileActionState, formData: FormData): Promise<ProfileActionState> {
  const session = await requireRole(["client"]);
  if (!session.membership.client_id) return { formError: "This sign-in is not linked to a client record yet" };
  const parsed = clientProfileSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { formError: "Check the highlighted fields", fieldErrors: firstFieldErrors(parsed.error) };
  const addresses = clientAddresses(parsed.data);
  const contact = {
    p_contact: parsed.data.contact,
    p_phone: parsed.data.phone || null,
    p_email: parsed.data.email,
  };
  let { error } = await session.supabase.rpc("update_own_client_profile", {
    ...contact,
    p_company: parsed.data.company,
    p_line1: addresses.address.line1 ?? null,
    p_city: addresses.address.city ?? null,
    p_postcode: addresses.address.postcode ?? null,
    p_billing_line1: addresses.billing.line1 ?? null,
    p_billing_city: addresses.billing.city ?? null,
    p_billing_postcode: addresses.billing.postcode ?? null,
  });
  let savedEarlierFields = false;
  if (error && missingDatabaseChange(error)) {
    savedEarlierFields = true;
    ({ error } = await session.supabase.rpc("update_own_client_profile", contact));
  }
  if (error) return { formError: friendlyError(error) };
  revalidatePath("/client/profile");
  revalidatePath("/client", "layout");
  redirect(`/client/profile?notice=${encodeURIComponent(savedEarlierFields ? "Contact details saved. Company name and addresses need the database update." : "Profile saved")}`);
}
