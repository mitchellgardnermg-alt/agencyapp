"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { shiftInterval } from "@/lib/dates";
import { requireRole } from "@/lib/session";
import { parseAvailabilityKind } from "@/lib/domain/availability-kind";
import { offerResultNotice } from "@/lib/domain/offers";
import { avatarExtension, firstFieldErrors, preferredAreas, workerProfileSchema, type ProfileActionState } from "@/lib/domain/profile";
import { friendlyError, missingDatabaseChange } from "@/lib/errors";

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
  const { data: agency } = await session.supabase.from("agencies").select("timezone").eq("id", session.membership.agency_id).maybeSingle();
  const interval = shiftInterval(parsed.data.date, parsed.data.start, parsed.data.end, new Date(), agency?.timezone || "Europe/London");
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

export async function updateWorkerProfile(_state: ProfileActionState, formData: FormData): Promise<ProfileActionState> {
  const session = await requireRole(["worker"]);
  if (!session.membership.worker_id) return { formError: "This sign-in is not linked to a worker record yet" };
  const parsed = workerProfileSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { formError: "Check the highlighted fields", fieldErrors: firstFieldErrors(parsed.error) };
  const details = {
    p_name: parsed.data.name,
    p_phone: parsed.data.phone || null,
    p_line1: parsed.data.line1 || null,
    p_city: parsed.data.city || null,
    p_postcode: parsed.data.postcode || null,
    p_emergency_name: parsed.data.emergencyName || null,
    p_emergency_phone: parsed.data.emergencyPhone || null,
  };
  let { error } = await session.supabase.rpc("update_own_worker_profile", {
    ...details,
    p_emergency_relationship: parsed.data.emergencyRelationship || null,
    p_areas: preferredAreas(parsed.data).join(", "),
    p_max_travel: parsed.data.maxTravel || null,
    p_date_of_birth: parsed.data.dateOfBirth || null,
  });
  let savedEarlierFields = false;
  if (error && missingDatabaseChange(error)) {
    savedEarlierFields = true;
    ({ error } = await session.supabase.rpc("update_own_worker_profile", details));
  }
  if (error) return { formError: friendlyError(error) };
  revalidatePath("/employee/profile");
  revalidatePath("/employee", "layout");
  redirect(`/employee/profile?notice=${encodeURIComponent(savedEarlierFields ? "Profile saved. Date of birth, areas, travel and emergency relationship need the database update." : "Profile saved")}`);
}

export async function updateWorkerPhoto(formData: FormData) {
  const session = await requireRole(["worker"]);
  if (!session.membership.worker_id) fail("This sign-in is not linked to a worker record yet", "/employee/profile");
  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0) fail("Choose a photo", "/employee/profile");
  const extension = avatarExtension(file.type, file.size);
  if (!extension) fail("Upload a PNG, JPEG or WebP photo, up to 2 MB", "/employee/profile");
  const folder = `${session.membership.agency_id}/${session.user.id}`;
  const removed = await clearAvatarFolder(session.supabase, folder);
  if (removed) fail(removed, "/employee/profile");
  const path = `${folder}/avatar.${extension}`;
  const { error: uploadError } = await session.supabase.storage.from("avatars").upload(path, file, {
    contentType: file.type,
    upsert: true,
  });
  if (uploadError) fail(friendlyError(uploadError), "/employee/profile");
  const { error } = await session.supabase.rpc("set_own_avatar_path", { p_path: path });
  if (error && missingDatabaseChange(error)) fail("Profile photos need the database update before they can be saved", "/employee/profile");
  if (error) fail(friendlyError(error), "/employee/profile");
  revalidatePath("/employee/profile");
  revalidatePath("/employee", "layout");
  redirect("/employee/profile?notice=Photo saved");
}

export async function removeWorkerPhoto() {
  const session = await requireRole(["worker"]);
  if (!session.membership.worker_id) fail("This sign-in is not linked to a worker record yet", "/employee/profile");
  const folder = `${session.membership.agency_id}/${session.user.id}`;
  const removed = await clearAvatarFolder(session.supabase, folder);
  if (removed) fail(removed, "/employee/profile");
  const { error } = await session.supabase.rpc("set_own_avatar_path", { p_path: null });
  if (error && missingDatabaseChange(error)) fail("Profile photos need the database update before they can be saved", "/employee/profile");
  if (error) fail(friendlyError(error), "/employee/profile");
  revalidatePath("/employee/profile");
  revalidatePath("/employee", "layout");
  redirect("/employee/profile?notice=Photo removed");
}

async function clearAvatarFolder(supabase: Awaited<ReturnType<typeof requireRole>>["supabase"], folder: string) {
  const { data, error } = await supabase.storage.from("avatars").list(folder);
  if (error) return friendlyError(error);
  const paths = (data ?? []).filter((item) => item.name).map((item) => `${folder}/${item.name}`);
  if (paths.length === 0) return null;
  const { error: removeError } = await supabase.storage.from("avatars").remove(paths);
  return removeError ? friendlyError(removeError) : null;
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
