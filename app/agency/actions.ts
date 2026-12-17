"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { shiftInterval } from "@/lib/dates";
import { requireWorkerCapacity, requireWritable } from "@/lib/billing/guard";
import { ADMIN_ROLES, requireRole, SCHEDULER_ROLES } from "@/lib/session";
import { sendOnce } from "@/lib/notify/dispatch";
import { sendMagicLink } from "@/lib/site";
import { friendlyError } from "@/lib/errors";

function fail(path: string, message: string): never {
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

const workerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  phone: z.string().trim().max(30).optional().default("").refine((value) => !value || /^[0-9 +()\-]+$/.test(value) && value.replace(/\D/g, "").length >= 7 && value.replace(/\D/g, "").length <= 15, "Enter a phone number using digits, spaces, +, - or brackets"),
  roleId: z.coerce.number().int().positive(),
  payRate: z.coerce.number().min(0).max(500),
  location: z.string().trim().max(80).optional().default(""),
});

const clientSchema = z.object({
  company: z.string().trim().min(2).max(160),
  contact: z.string().trim().max(120).optional().default(""),
  email: z.string().trim().email(),
  phone: z.string().trim().max(30).optional().default("").refine((value) => !value || /^[0-9 +()\-]+$/.test(value) && value.replace(/\D/g, "").length >= 7 && value.replace(/\D/g, "").length <= 15, "Enter a phone number using digits, spaces, +, - or brackets"),
  venue: z.string().trim().min(2).max(160),
  line1: z.string().trim().min(2).max(160),
  city: z.string().trim().min(2).max(80),
  postcode: z.string().trim().min(3).max(12),
  latitude: z.string().trim().optional().default(""),
  longitude: z.string().trim().optional().default(""),
});

const bookingSchema = z.object({
  clientId: z.coerce.number().int().positive(),
  venueId: z.coerce.number().int().positive(),
  roleId: z.coerce.number().int().positive(),
  needed: z.coerce.number().int().min(1).max(50),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  start: z.string().regex(/^\d{2}:\d{2}$/),
  end: z.string().regex(/^\d{2}:\d{2}$/),
  breakMinutes: z.coerce.number().int().min(0).max(180),
  payRate: z.coerce.number().min(0).max(500),
  chargeRate: z.coerce.number().min(0).max(1000),
  instructions: z.string().trim().max(1000).optional().default(""),
  dispatchMode: z.enum(["automatic", "manual"]).default("automatic"),
});

const shareCode = z.string().trim().transform((value) => value.replace(/\s+/g, "").toUpperCase()).refine((value) => value === "" || /^[A-Z0-9]{6,12}$/.test(value), "Enter a share code of 6 to 12 letters and numbers");

export async function createWorker(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  await requireWorkerCapacity(session, "/agency/people");
  const parsed = workerSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail("/agency/people", parsed.error.issues[0]?.message ?? "Check the worker details");
  const input = parsed.data;
  const { data: role } = await session.supabase.from("job_roles").select("id").eq("id", input.roleId).eq("agency_id", session.membership.agency_id).maybeSingle();
  if (!role) fail("/agency/people", "Choose a role from this agency");
  const { data: workerId, error } = await session.supabase.rpc("create_worker_account", {
    p_name: input.name,
    p_email: input.email,
    p_phone: input.phone || null,
    p_role_id: input.roleId,
    p_pay_rate: input.payRate,
    p_location: input.location || null,
  });
  if (error || !workerId) fail("/agency/people", error ? friendlyError(error) : "Worker could not be saved");
  const mailError = await sendMagicLink(input.email, "/employee/dashboard");
  revalidatePath("/agency/people");
  if (mailError) fail(`/agency/people/${workerId}`, `Worker saved. The sign-in email was not sent: ${mailError}`);
  redirect(`/agency/people/${workerId}?notice=Worker added and a sign-in link was emailed`);
}

export async function resendWorkerLink(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  await requireWritable(session, "/agency/people");
  const workerId = Number(formData.get("workerId"));
  const { data: worker } = await session.supabase.from("workers").select("id, email").eq("id", workerId).eq("agency_id", session.membership.agency_id).maybeSingle();
  if (!worker?.email) fail("/agency/people", "This worker has no email address");
  const { error: inviteError } = await session.supabase.from("invites").insert({
    agency_id: session.membership.agency_id,
    email: worker.email,
    role: "worker",
    worker_id: worker.id,
    invited_by: session.user.id,
    status: "pending",
  });
  if (inviteError && inviteError.code !== "23505") fail(`/agency/people/${worker.id}`, friendlyError(inviteError));
  const mailError = await sendMagicLink(worker.email, "/employee/dashboard");
  if (mailError) fail(`/agency/people/${worker.id}`, mailError);
  redirect(`/agency/people/${worker.id}?notice=Sign-in link sent`);
}

export async function createClientAccount(formData: FormData) {
  const session = await requireRole(ADMIN_ROLES);
  await requireWritable(session, "/agency/clients");
  const parsed = clientSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail("/agency/clients", parsed.error.issues[0]?.message ?? "Check the client details");
  const input = parsed.data;
  const latitude = input.latitude ? Number(input.latitude) : null;
  const longitude = input.longitude ? Number(input.longitude) : null;
  if ((latitude == null) !== (longitude == null)) fail("/agency/clients", "Enter both a latitude and a longitude for the venue pin");
  if (latitude != null && longitude != null && (Number.isNaN(latitude) || Number.isNaN(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180)) {
    fail("/agency/clients", "Enter both a latitude and a longitude for the venue pin");
  }
  const { error } = await session.supabase.rpc("create_client_account", {
    p_company: input.company,
    p_contact: input.contact || null,
    p_email: input.email,
    p_phone: input.phone || null,
    p_venue: input.venue,
    p_line1: input.line1,
    p_city: input.city,
    p_postcode: input.postcode,
    p_latitude: latitude,
    p_longitude: longitude,
  });
  if (error) fail("/agency/clients", friendlyError(error));
  const mailError = await sendMagicLink(input.email, "/client/dashboard");
  revalidatePath("/agency/clients");
  if (mailError) redirect(`/agency/clients?error=${encodeURIComponent(`Client saved. The sign-in email was not sent: ${mailError}`)}`);
  redirect("/agency/clients?notice=Client, venue and sign-in link saved");
}

export async function createRole(formData: FormData) {
  const session = await requireRole(ADMIN_ROLES);
  await requireWritable(session, "/agency/settings");
  const name = String(formData.get("name") ?? "").trim();
  if (name.length < 2) fail("/agency/settings", "Enter a role name");
  const { error } = await session.supabase.from("job_roles").insert({
    agency_id: session.membership.agency_id,
    name,
    description: String(formData.get("description") ?? "").trim() || null,
  });
  if (error) fail("/agency/settings", friendlyError(error));
  revalidatePath("/agency/settings");
  redirect("/agency/settings?notice=Role added");
}

export async function createBooking(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  await requireWritable(session, "/agency/bookings");
  const parsed = bookingSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail("/agency/bookings", parsed.error.issues[0]?.message ?? "Check the booking");
  const input = parsed.data;
  const { data: agencyClock } = await session.supabase.from("agencies").select("timezone").eq("id", session.membership.agency_id).maybeSingle();
  const interval = shiftInterval(input.date, input.start, input.end, new Date(), agencyClock?.timezone || "Europe/London");
  if (!interval.ok) fail("/agency/bookings", interval.error);
  const [{ data: client }, { data: venue }, { data: role }] = await Promise.all([
    session.supabase.from("clients").select("id").eq("id", input.clientId).eq("agency_id", session.membership.agency_id).maybeSingle(),
    session.supabase.from("venues").select("id, client_id").eq("id", input.venueId).eq("agency_id", session.membership.agency_id).maybeSingle(),
    session.supabase.from("job_roles").select("id").eq("id", input.roleId).eq("agency_id", session.membership.agency_id).maybeSingle(),
  ]);
  if (!client || !venue || venue.client_id !== client.id || !role) fail("/agency/bookings", "Client, venue and role must belong to this agency");
  const { data, error } = await session.supabase.from("bookings").insert({
    agency_id: session.membership.agency_id,
    client_id: client.id,
    venue_id: venue.id,
    job_role_id: role.id,
    status: "unfilled",
    starts_at: interval.startsAt.toISOString(),
    ends_at: interval.endsAt.toISOString(),
    break_minutes: input.breakMinutes,
    workers_required: input.needed,
    pay_rate: input.payRate,
    charge_rate: input.chargeRate,
    uniform_requirements: input.instructions || null,
    description: "Created in ShiftPilot",
    offer_mode: input.dispatchMode,
  }).select("id").single();
  if (error || !data) fail("/agency/bookings", error ? friendlyError(error) : "Booking could not be created");
  revalidatePath("/agency/bookings");
  const notice = input.dispatchMode === "automatic"
    ? "Booking created and role-matched offers sent"
    : "Booking created. Choose a worker to assign below";
  redirect(`/agency/bookings/${data.id}?notice=${encodeURIComponent(notice)}`);
}

export async function updateWorkerRoles(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  const workerId = Number(formData.get("workerId"));
  await requireWritable(session, `/agency/people/${workerId || ""}`);
  if (!workerId) fail("/agency/people", "Choose a worker");
  const selectedIds = formData.getAll("roleIds").map(Number).filter((id) => Number.isInteger(id) && id > 0);
  if (selectedIds.length === 0) fail(`/agency/people/${workerId}`, "Select at least one role for this worker");
  const roles = selectedIds.map((roleId) => ({ role_id: roleId, pay_rate: Number(formData.get(`payRate_${roleId}`)) }));
  if (roles.some((role) => !Number.isFinite(role.pay_rate) || role.pay_rate < 0 || role.pay_rate > 500)) {
    fail(`/agency/people/${workerId}`, "Enter a valid hourly pay rate for every selected role");
  }
  const { error } = await session.supabase.rpc("set_worker_roles", { p_worker_id: workerId, p_roles: roles });
  if (error) fail(`/agency/people/${workerId}`, friendlyError(error));
  revalidatePath(`/agency/people/${workerId}`);
  revalidatePath("/agency/people");
  redirect(`/agency/people/${workerId}?notice=Worker roles and offer eligibility updated`);
}

const editSchema = z.object({
  bookingId: z.coerce.number().int().positive(),
  venueId: z.coerce.number().int().positive(),
  roleId: z.coerce.number().int().positive(),
  needed: z.coerce.number().int().min(1).max(50),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  start: z.string().regex(/^\d{2}:\d{2}$/),
  end: z.string().regex(/^\d{2}:\d{2}$/),
});

export async function updateBooking(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  const parsed = editSchema.safeParse(Object.fromEntries(formData));
  const back = `/agency/bookings/${parsed.success ? parsed.data.bookingId : formData.get("bookingId") || ""}`;
  if (!parsed.success) fail(back, parsed.error.issues[0]?.message ?? "Check the booking");
  await requireWritable(session, back);
  const input = parsed.data;
  const { data: agencyClock } = await session.supabase.from("agencies").select("timezone").eq("id", session.membership.agency_id).maybeSingle();
  const interval = shiftInterval(input.date, input.start, input.end, new Date(), agencyClock?.timezone || "Europe/London");
  if (!interval.ok) fail(back, interval.error);
  const { error } = await session.supabase.rpc("update_booking", {
    p_booking_id: input.bookingId,
    p_starts_at: interval.startsAt.toISOString(),
    p_ends_at: interval.endsAt.toISOString(),
    p_job_role_id: input.roleId,
    p_venue_id: input.venueId,
    p_workers_required: input.needed,
  });
  if (error) fail(back, friendlyError(error));
  revalidatePath(back);
  revalidatePath("/agency/rota");
  redirect(`${back}?notice=Booking updated`);
}

export async function cancelBooking(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  const bookingId = Number(formData.get("bookingId"));
  const back = `/agency/bookings/${bookingId || ""}`;
  await requireWritable(session, back);
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 2) fail(back, "Give a reason for cancelling");
  const { error } = await session.supabase.rpc("cancel_booking", { p_booking_id: bookingId, p_reason: reason });
  if (error) fail(back, friendlyError(error));
  revalidatePath(back);
  revalidatePath("/agency/bookings");
  revalidatePath("/agency/rota");
  redirect(`${back}?notice=Booking cancelled`);
}

export async function offerSelected(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  const bookingId = Number(formData.get("bookingId"));
  const back = `/agency/bookings/${bookingId || ""}`;
  await requireWritable(session, back);
  const workerIds = formData.getAll("workerId").map(Number).filter((id) => Number.isInteger(id) && id > 0);
  if (workerIds.length < 1) fail(back, "Choose at least one worker");
  const { error } = await session.supabase.rpc("offer_workers", { p_booking_id: bookingId, p_worker_ids: workerIds });
  if (error) fail(back, friendlyError(error));
  revalidatePath(back);
  redirect(`${back}?notice=${encodeURIComponent(`Offered to ${workerIds.length} worker${workerIds.length === 1 ? "" : "s"}. The first to accept is booked.`)}`);
}

export async function copyBooking(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  const bookingId = Number(formData.get("bookingId"));
  const back = `/agency/bookings/${bookingId || ""}`;
  await requireWritable(session, back);
  const parsed = editSchema.pick({ date: true, start: true, end: true }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(back, parsed.error.issues[0]?.message ?? "Check the date");
  const { data: agencyClock } = await session.supabase.from("agencies").select("timezone").eq("id", session.membership.agency_id).maybeSingle();
  const interval = shiftInterval(parsed.data.date, parsed.data.start, parsed.data.end, new Date(), agencyClock?.timezone || "Europe/London");
  if (!interval.ok) fail(back, interval.error);
  const { data, error } = await session.supabase.rpc("copy_booking", {
    p_booking_id: bookingId,
    p_starts_at: interval.startsAt.toISOString(),
    p_ends_at: interval.endsAt.toISOString(),
  });
  if (error || !data) fail(back, error ? friendlyError(error) : "Booking could not be copied");
  revalidatePath("/agency/bookings");
  redirect(`/agency/bookings/${data}?notice=Booking copied`);
}

export async function repeatBooking(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  const bookingId = Number(formData.get("bookingId"));
  const weeks = Number(formData.get("weeks"));
  const back = `/agency/bookings/${bookingId || ""}`;
  await requireWritable(session, back);
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 12) fail(back, "Repeat for between 1 and 12 weeks");
  const { data, error } = await session.supabase.rpc("repeat_booking", { p_booking_id: bookingId, p_weeks: weeks });
  if (error) fail(back, friendlyError(error));
  revalidatePath("/agency/bookings");
  revalidatePath("/agency/rota");
  redirect(`${back}?notice=${encodeURIComponent(`Repeated for ${data} week${data === 1 ? "" : "s"}`)}`);
}

export async function saveRoleRates(formData: FormData) {
  const session = await requireRole(ADMIN_ROLES);
  const roleId = Number(formData.get("roleId"));
  const pay = String(formData.get("payRate") ?? "").trim();
  const charge = String(formData.get("chargeRate") ?? "").trim();
  const payRate = pay === "" ? null : Number(pay);
  const chargeRate = charge === "" ? null : Number(charge);
  if ((payRate !== null && (!Number.isFinite(payRate) || payRate < 0 || payRate > 500)) || (chargeRate !== null && (!Number.isFinite(chargeRate) || chargeRate < 0 || chargeRate > 1000))) {
    fail("/agency/settings", "Check the default rates");
  }
  const { error } = await session.supabase.from("job_roles").update({ default_pay_rate: payRate, default_charge_rate: chargeRate }).eq("id", roleId).eq("agency_id", session.membership.agency_id);
  if (error) fail("/agency/settings", friendlyError(error));
  revalidatePath("/agency/settings");
  revalidatePath("/agency/bookings");
  redirect("/agency/settings?notice=Role rates saved");
}

export async function saveWorkerLocation(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  const workerId = Number(formData.get("workerId"));
  const back = `/agency/people/${workerId || ""}`;
  await requireWritable(session, back);
  const postcode = String(formData.get("postcode") ?? "").trim().toUpperCase();
  const latRaw = String(formData.get("latitude") ?? "").trim();
  const lngRaw = String(formData.get("longitude") ?? "").trim();
  const latitude = latRaw === "" ? null : Number(latRaw);
  const longitude = lngRaw === "" ? null : Number(lngRaw);
  if (postcode.length > 12) fail(back, "Postcode is too long");
  if (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) fail(back, "Latitude must be between -90 and 90");
  if (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) fail(back, "Longitude must be between -180 and 180");
  if ((latitude === null) !== (longitude === null)) fail(back, "Enter both latitude and longitude, or leave both blank");
  const { error } = await session.supabase.from("workers").update({ postcode: postcode || null, latitude, longitude }).eq("id", workerId).eq("agency_id", session.membership.agency_id);
  if (error) fail(back, friendlyError(error));
  revalidatePath(back);
  redirect(`${back}?notice=Location saved`);
}

export async function approveRequest(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  await requireWritable(session, "/agency/bookings");
  const requestId = Number(formData.get("requestId"));
  const pay = Number(formData.get("payRate"));
  const charge = Number(formData.get("chargeRate"));
  const { data, error } = await session.supabase.rpc("approve_booking_request", { p_request_id: requestId, p_pay: pay, p_charge: charge });
  if (error || !data) fail("/agency/bookings", error ? friendlyError(error) : "Request could not be approved");
  revalidatePath("/agency/bookings");
  redirect(`/agency/bookings/${data}?notice=Request approved`);
}

export async function declineRequest(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  await requireWritable(session, "/agency/bookings");
  const requestId = Number(formData.get("requestId"));
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 2) fail("/agency/bookings", "Give a reason for declining");
  const { error } = await session.supabase.rpc("decline_booking_request", { p_request_id: requestId, p_reason: reason });
  if (error) fail("/agency/bookings", friendlyError(error));
  revalidatePath("/agency/bookings");
  redirect("/agency/bookings?notice=Request declined");
}

export async function offerWorker(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  await requireWritable(session, `/agency/bookings/${Number(formData.get("bookingId")) || ""}`);
  const bookingId = Number(formData.get("bookingId"));
  const workerId = Number(formData.get("workerId"));
  const hours = Number(formData.get("hours") || 4);
  if (!bookingId || !workerId) fail(`/agency/bookings/${bookingId || ""}`, "Choose an eligible worker");
  const { data: offerId, error } = await session.supabase.rpc("offer_shift", { p_booking_id: bookingId, p_worker_id: workerId, p_hours: hours });
  if (error) fail(`/agency/bookings/${bookingId}`, friendlyError(error));
  const [{ data: worker }, { data: booking }] = await Promise.all([
    session.supabase.from("workers").select("display_name, email, phone").eq("id", workerId).maybeSingle(),
    session.supabase.from("bookings").select("starts_at, clients(company_name)").eq("id", bookingId).maybeSingle(),
  ]);
  if (worker && (worker.email || worker.phone)) {
    try {
      await sendOnce(session.supabase, session.membership.agency_id, {
        dedupeKey: `offer:${offerId}`,
        email: worker.email,
        phone: worker.phone,
        subject: "Shift offer",
        body: `${worker.display_name}, you have a shift offer at ${oneClient(booking?.clients) || "a client"} starting ${booking?.starts_at ?? ""}. Open ShiftPilot to accept or decline. It expires in ${hours} hours.`,
      });
    } catch {
      // The offer is saved. Delivery can be retried from the dashboard notices.
    }
  }
  revalidatePath(`/agency/bookings/${bookingId}`);
  redirect(`/agency/bookings/${bookingId}?notice=Offer sent`);
}

export async function raiseInvoice(formData: FormData) {
  const session = await requireRole(["owner", "admin", "finance"]);
  await requireWritable(session, "/agency/finance");
  const clientId = Number(formData.get("clientId"));
  if (!clientId) fail("/agency/finance", "Choose a client");
  const { error } = await session.supabase.rpc("raise_client_invoice", { p_client_id: clientId });
  if (error) fail("/agency/finance", friendlyError(error));
  revalidatePath("/agency/finance");
  revalidatePath("/client/invoices");
  redirect("/agency/finance?notice=Invoice raised. Issue it before the client can see it.");
}

export async function issueInvoice(formData: FormData) {
  const session = await requireRole(["owner", "admin", "finance"]);
  await requireWritable(session, "/agency/finance");
  const invoiceId = Number(formData.get("invoiceId"));
  if (!invoiceId) fail("/agency/finance", "Choose an invoice");
  const { error } = await session.supabase.rpc("issue_client_invoice", { p_invoice_id: invoiceId });
  if (error) fail("/agency/finance", friendlyError(error));
  revalidatePath("/agency/finance");
  revalidatePath("/client/invoices");
  redirect("/agency/finance?notice=Invoice issued to the client");
}

export async function updateVenuePin(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  await requireWritable(session, "/agency/clients");
  const venueId = Number(formData.get("venueId"));
  const latitude = Number(formData.get("latitude"));
  const longitude = Number(formData.get("longitude"));
  if (!venueId || Number.isNaN(latitude) || Number.isNaN(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    fail("/agency/clients", "Enter a latitude and longitude for the venue");
  }
  const { error } = await session.supabase.from("venues").update({ latitude, longitude }).eq("id", venueId).eq("agency_id", session.membership.agency_id);
  if (error) fail("/agency/clients", friendlyError(error));
  revalidatePath("/agency/clients");
  redirect("/agency/clients?notice=Venue pin saved. Workers must clock in within 200 metres.");
}

export async function acceptApplication(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  const bookingId = Number(formData.get("bookingId"));
  const applicationId = Number(formData.get("applicationId"));
  const back = `/agency/bookings/${bookingId || ""}`;
  await requireWritable(session, back);
  if (!applicationId) fail(back, "Choose an application");
  const { error } = await session.supabase.rpc("accept_shift_application", { p_application_id: applicationId });
  if (error) fail(back, friendlyError(error));
  revalidatePath(back);
  redirect(`${back}?notice=Application accepted`);
}

export async function declineApplication(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  const bookingId = Number(formData.get("bookingId"));
  const applicationId = Number(formData.get("applicationId"));
  const back = `/agency/bookings/${bookingId || ""}`;
  await requireWritable(session, back);
  if (!applicationId) fail(back, "Choose an application");
  const { error } = await session.supabase.rpc("decline_shift_application", { p_application_id: applicationId });
  if (error) fail(back, friendlyError(error));
  revalidatePath(back);
  redirect(`${back}?notice=Application declined`);
}

export async function assignWorker(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  await requireWritable(session, `/agency/bookings/${Number(formData.get("bookingId")) || ""}`);
  const bookingId = Number(formData.get("bookingId"));
  const workerId = Number(formData.get("workerId"));
  if (!bookingId || !workerId) fail(`/agency/bookings/${bookingId || ""}`, "Choose an eligible worker");
  const { error } = await session.supabase.rpc("assign_worker_to_booking", { p_booking_id: bookingId, p_worker_id: workerId });
  if (error) fail(`/agency/bookings/${bookingId}`, friendlyError(error));
  revalidatePath(`/agency/bookings/${bookingId}`);
  redirect(`/agency/bookings/${bookingId}?notice=Worker assigned`);
}

const documentSchema = z.object({
  workerId: z.coerce.number().int().positive(),
  documentType: z.enum(["right_to_work", "food_hygiene_l2", "personal_licence", "allergen_awareness", "first_aid", "other"]),
  shareCode: shareCode.optional().default(""),
  checkedOn: z.string().optional().default(""),
  expiresOn: z.string().optional().default(""),
});

export async function uploadComplianceDocument(formData: FormData) {
  const session = await requireRole([...SCHEDULER_ROLES, "worker"]);
  const parsed = documentSchema.safeParse({
    workerId: formData.get("workerId"),
    documentType: formData.get("documentType"),
    shareCode: formData.get("shareCode") ?? "",
    checkedOn: formData.get("checkedOn") ?? "",
    expiresOn: formData.get("expiresOn") ?? "",
  });
  if (!parsed.success) fail(documentReturnPath(session.membership.role, Number(formData.get("workerId"))), parsed.error.issues[0]?.message ?? "Check the document");
  const input = parsed.data;
  if (session.membership.role === "worker" && session.membership.worker_id !== input.workerId) {
    fail("/employee/profile", "You can only upload your own documents");
  }
  if (session.membership.role !== "worker") await requireWritable(session, `/agency/people/${input.workerId}`);
  const file = formData.get("file");
  const hasFile = file instanceof File && file.size > 0;
  if (input.documentType === "food_hygiene_l2" && !hasFile) fail(returnTo(session.membership.role, input.workerId), "Upload the Level 2 certificate");
  if (input.documentType === "food_hygiene_l2" && !input.expiresOn) fail(returnTo(session.membership.role, input.workerId), "Enter the certificate expiry date");
  if ((input.documentType === "personal_licence" || input.documentType === "first_aid") && !hasFile) {
    fail(returnTo(session.membership.role, input.workerId), "Upload the certificate");
  }
  if ((input.documentType === "personal_licence" || input.documentType === "first_aid") && !input.expiresOn) {
    fail(returnTo(session.membership.role, input.workerId), "Enter the certificate expiry date");
  }
  if ((input.documentType === "allergen_awareness" || input.documentType === "other") && !hasFile) {
    fail(returnTo(session.membership.role, input.workerId), "Upload the certificate");
  }
  if (input.documentType === "right_to_work" && !hasFile && !input.shareCode) {
    fail(returnTo(session.membership.role, input.workerId), "Upload a document or enter a share code");
  }
  if (input.documentType === "right_to_work" && !input.checkedOn) {
    fail(returnTo(session.membership.role, input.workerId), "Enter the date the right-to-work check was made");
  }
  let storagePath: string | null = null;
  if (hasFile && file instanceof File) {
    if (file.size > 10 * 1024 * 1024) fail(returnTo(session.membership.role, input.workerId), "Files must be 10 MB or smaller");
    const extension = extensionFor(file.type);
    if (!extension) fail(returnTo(session.membership.role, input.workerId), "Upload a PDF, JPEG or PNG");
    storagePath = `${session.membership.agency_id}/${input.workerId}/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await session.supabase.storage.from("worker-documents").upload(storagePath, file, { contentType: file.type, upsert: false });
    if (uploadError) fail(returnTo(session.membership.role, input.workerId), friendlyError(uploadError));
  }
  const { error } = await session.supabase.from("worker_documents").insert({
    agency_id: session.membership.agency_id,
    worker_id: input.workerId,
    document_type: input.documentType,
    storage_path: storagePath,
    share_code: input.shareCode || null,
    checked_on: input.checkedOn || null,
    expires_on: input.expiresOn || null,
    status: "pending",
  });
  if (error) fail(returnTo(session.membership.role, input.workerId), friendlyError(error));
  revalidatePath(returnTo(session.membership.role, input.workerId));
  redirect(`${returnTo(session.membership.role, input.workerId)}?notice=Document submitted for review`);
}

export async function recordNoShow(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  const positionId = Number(formData.get("positionId"));
  const bookingId = Number(formData.get("bookingId"));
  const destination = bookingId ? `/agency/bookings/${bookingId}` : "/agency/dashboard";
  await requireWritable(session, destination);
  if (!positionId) fail(destination, "Choose a shift to record");
  const { error } = await session.supabase.rpc("record_shift_no_show", { p_position_id: positionId });
  if (error && /could not find the function|PGRST202/i.test(`${error.code ?? ""} ${error.message}`)) {
    fail(destination, "Recording a no-show needs the database update");
  }
  if (error) fail(destination, friendlyError(error));
  revalidatePath("/agency/dashboard");
  revalidatePath("/agency/bookings");
  if (bookingId) revalidatePath(`/agency/bookings/${bookingId}`);
  redirect(`${destination}?notice=No-show recorded`);
}

export async function reviewDocument(formData: FormData) {
  const session = await requireRole(SCHEDULER_ROLES);
  await requireWritable(session, `/agency/people/${Number(formData.get("workerId")) || ""}`);
  const documentId = Number(formData.get("documentId"));
  const workerId = Number(formData.get("workerId"));
  const decision = String(formData.get("decision") ?? "");
  const { error } = await session.supabase.rpc("verify_worker_document", { p_document_id: documentId, p_decision: decision });
  if (error) fail(`/agency/people/${workerId}`, friendlyError(error));
  revalidatePath(`/agency/people/${workerId}`);
  revalidatePath("/agency/compliance");
  redirect(`/agency/people/${workerId}?notice=Document ${decision === "approve" ? "verified" : "rejected"}`);
}

export async function reviewTimesheet(formData: FormData) {
  const session = await requireRole(["owner", "admin", "finance", "client"]);
  const timesheetId = Number(formData.get("timesheetId"));
  const decision = String(formData.get("decision") ?? "");
  const reason = String(formData.get("reason") ?? "");
  const destination = session.membership.role === "client" ? "/client/timesheets" : "/agency/timesheets";
  const { error } = await session.supabase.rpc("review_timesheet", {
    p_timesheet_id: timesheetId,
    p_decision: decision,
    p_reason: reason || null,
  });
  if (error) fail(destination, friendlyError(error));
  revalidatePath(destination);
  redirect(`${destination}?notice=Timesheet updated`);
}

function oneClient(value: { company_name: string } | { company_name: string }[] | null | undefined) {
  if (!value) return "";
  return Array.isArray(value) ? value[0]?.company_name ?? "" : value.company_name;
}

function extensionFor(type: string) {
  if (type === "application/pdf") return "pdf";
  if (type === "image/jpeg") return "jpg";
  if (type === "image/png") return "png";
  return null;
}

function returnTo(role: string, workerId: number) {
  return role === "worker" ? "/employee/profile" : `/agency/people/${workerId}`;
}

function documentReturnPath(role: string, workerId: number) {
  return workerId ? returnTo(role, workerId) : "/agency/people";
}
