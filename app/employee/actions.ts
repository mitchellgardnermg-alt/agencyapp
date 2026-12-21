"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { shiftInterval } from "@/lib/dates";
import { requireRole } from "@/lib/session";
import { parseAvailabilityKind } from "@/lib/domain/availability-kind";
import { offerResultNotice } from "@/lib/domain/offers";
import { workerProfileSchema } from "@/lib/domain/profile";
import { friendlyError } from "@/lib/errors";

function fail(message: string, path = "/employee/availability"): never {
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

const windowSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  start: z.string().regex(/^\d{2}:\d{2}$/),
  end: z.string().regex(/^\d{2}:\d{2}$/),
  kind: z.enum(["available", "unavailable"]),
  notes: z.string().trim().max(240).optional().default(""),
});

export async function saveAvailability(formData: FormData) {
  const session = await requireRole(["worker"]);
  if (!session.membership.worker_id) fail("This sign-in is not linked to a worker record yet");
  const parsed = windowSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(parsed.error.issues[0]?.message ?? "Check the times");
  const kind = parseAvailabilityKind(parsed.data.kind);
  if (!kind) fail("Choose available or unavailable");
  const interval = shiftInterval(parsed.data.date, parsed.data.start, parsed.data.end);
  if (!interval.ok) fail(interval.error);
  const { error } = await session.supabase.from("availability").insert({
    agency_id: session.membership.agency_id,
    worker_id: session.membership.worker_id,
    starts_at: interval.startsAt.toISOString(),
    ends_at: interval.endsAt.toISOString(),
    kind,
    notes: parsed.data.notes || null,
  });
  if (error) fail(friendlyError(error));
  revalidatePath("/employee/availability");
  redirect("/employee/availability?notice=Availability saved");
}

export async function removeAvailability(formData: FormData) {
  const session = await requireRole(["worker"]);
  const id = Number(formData.get("id"));
  if (!session.membership.worker_id || !id) fail("That window could not be removed");
  const { error } = await session.supabase.from("availability").delete().eq("id", id).eq("worker_id", session.membership.worker_id);
  if (error) fail(friendlyError(error));
  revalidatePath("/employee/availability");
  redirect("/employee/availability?notice=Availability removed");
}

export async function respondToOffer(formData: FormData) {
  const session = await requireRole(["worker"]);
  const offerId = Number(formData.get("offerId"));
  const decision = String(formData.get("decision") ?? "");
  const { data, error } = await session.supabase.rpc("respond_to_shift_offer", { p_offer_id: offerId, p_decision: decision });
  if (error) fail(friendlyError(error), "/employee/offers");
  revalidatePath("/employee/offers");
  revalidatePath("/employee/schedule");
  const notice = offerResultNotice(typeof data === "string" ? data : "", decision);
  redirect(`/employee/offers?notice=${encodeURIComponent(notice)}`);
}

export async function dropShift(formData: FormData) {
  const session = await requireRole(["worker"]);
  const positionId = Number(formData.get("positionId"));
  const reason = String(formData.get("reason") ?? "").trim();
  if (!positionId || reason.length < 2) fail("Give a reason for dropping the shift", "/employee/schedule");
  const { data, error } = await session.supabase.rpc("worker_drop_shift", { p_position_id: positionId, p_reason: reason });
  if (error) fail(friendlyError(error), "/employee/schedule");
  revalidatePath("/employee/schedule");
  revalidatePath("/employee/dashboard");
  const notice = data === "flagged"
    ? "Shift dropped. The agency has been told this was inside the cut-off."
    : "Shift dropped. The agency has been told and the place is open again.";
  redirect(`/employee/schedule?notice=${encodeURIComponent(notice)}`);
}

export async function applyToBooking(formData: FormData) {
  const session = await requireRole(["worker"]);
  const bookingId = Number(formData.get("bookingId"));
  if (!bookingId) fail("Choose an open shift", "/employee/offers");
  const { error } = await session.supabase.rpc("apply_to_booking", { p_booking_id: bookingId });
  if (error) fail(friendlyError(error), "/employee/offers");
  revalidatePath("/employee/offers");
  redirect("/employee/offers?notice=Application sent to the agency");
}

export async function updateWorkerProfile(formData: FormData) {
  const session = await requireRole(["worker"]);
  if (!session.membership.worker_id) fail("This sign-in is not linked to a worker record yet", "/employee/profile");
  const parsed = workerProfileSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(parsed.error.issues[0]?.message ?? "Check your details", "/employee/profile");
  const { error } = await session.supabase.rpc("update_own_worker_profile", {
    p_name: parsed.data.name,
    p_phone: parsed.data.phone || null,
    p_line1: parsed.data.line1 || null,
    p_city: parsed.data.city || null,
    p_postcode: parsed.data.postcode || null,
    p_emergency_name: parsed.data.emergencyName || null,
    p_emergency_phone: parsed.data.emergencyPhone || null,
  });
  if (error) fail(friendlyError(error), "/employee/profile");
  revalidatePath("/employee/profile");
  redirect("/employee/profile?notice=Profile saved");
}

export async function requestErasure(formData: FormData) {
  const session = await requireRole(["worker"]);
  if (!session.membership.worker_id) fail("This sign-in is not linked to a worker record yet", "/employee/profile");
  const note = String(formData.get("note") ?? "").trim().slice(0, 500);
  const { error } = await session.supabase.from("privacy_requests").insert({
    agency_id: session.membership.agency_id,
    worker_id: session.membership.worker_id,
    requested_by: session.user.id,
    kind: "erasure",
    status: "open",
    note: note || null,
  });
  if (error) fail(friendlyError(error), "/employee/profile");
  revalidatePath("/employee/profile");
  redirect("/employee/profile?notice=Deletion request sent to the agency");
}
