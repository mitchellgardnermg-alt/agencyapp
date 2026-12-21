"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { shiftInterval } from "@/lib/dates";
import { friendlyError } from "@/lib/errors";
import { clientProfileSchema } from "@/lib/domain/profile";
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

export async function updateClientProfile(formData: FormData) {
  const session = await requireRole(["client"]);
  const parsed = clientProfileSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    redirect(`/client/profile?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Check your details")}`);
  }
  const { error } = await session.supabase.rpc("update_own_client_profile", {
    p_contact: parsed.data.contact,
    p_phone: parsed.data.phone || null,
    p_email: parsed.data.email,
  });
  if (error) redirect(`/client/profile?error=${encodeURIComponent(friendlyError(error))}`);
  revalidatePath("/client/profile");
  redirect("/client/profile?notice=Profile saved");
}
