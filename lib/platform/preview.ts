import { cache } from "react";
import { redirect } from "next/navigation";
import { homeForRole } from "@/lib/paths";
import { isCreatorTestAccount, isPlatformAdmin, positiveId } from "@/lib/platform/creator";
import { requireUser } from "@/lib/session";
import { createServiceClient } from "@/lib/supabase/service";
import { must } from "@/lib/errors";

const AUDIT_FAILURE = "This view was not opened because it could not be written to the audit log.";
const CONFIG_FAILURE = "Creator view needs the Supabase service role key on the server.";

type Admin = ReturnType<typeof createServiceClient>;

export async function requireCreator() {
  const session = await requireUser();
  if (!isPlatformAdmin(session.user.email)) redirect(homeForRole(session.membership?.role));
  return session;
}

function service(): Admin | null {
  try {
    return createServiceClient();
  } catch {
    return null;
  }
}

async function recordView(admin: Admin, actorId: string, agencyId: number | null, entityType: string, entityId: string, screen: string) {
  const { error } = await admin.from("audit_logs").insert({
    agency_id: agencyId,
    actor_id: actorId,
    entity_type: entityType,
    entity_id: entityId,
    action: "creator_view",
    new_data: { screen, readOnly: true },
  });
  return error ? AUDIT_FAILURE : null;
}

export type DirectoryPerson = { id: number; name: string; status: string };
export type DirectoryAgency = { id: number; name: string; workers: DirectoryPerson[]; clients: DirectoryPerson[] };

export async function loadCreatorDirectory(): Promise<{ error: string | null; agencies: DirectoryAgency[] }> {
  const session = await requireCreator();
  const actorId = session.user.id;
  const admin = service();
  if (!admin) return { error: CONFIG_FAILURE, agencies: [] };
  const auditError = await recordView(admin, actorId, null, "platform", "directory", "directory");
  if (auditError) return { error: auditError, agencies: [] };
  const [agencies, workers, clients] = await Promise.all([
    must(admin.from("agencies").select("id, name, display_name").order("name")),
    must(admin.from("workers").select("id, display_name, email, status, agency_id").order("display_name")),
    must(admin.from("clients").select("id, company_name, email, status, agency_id").order("company_name")),
  ]);
  if (agencies.error || workers.error || clients.error) return { error: "The directory could not be read.", agencies: [] };
  const rows = (agencies.data ?? []).map((agency) => ({
    id: Number(agency.id),
    name: agency.display_name || agency.name,
    workers: (workers.data ?? []).filter((worker) => worker.agency_id === agency.id && isCreatorTestAccount(worker.email)).map((worker) => ({
      id: Number(worker.id),
      name: worker.display_name,
      status: worker.status,
    })),
    clients: (clients.data ?? []).filter((client) => client.agency_id === agency.id && isCreatorTestAccount(client.email)).map((client) => ({
      id: Number(client.id),
      name: client.company_name,
      status: client.status,
    })),
  }));
  return { error: null, agencies: rows };
}

type AgencyBrand = { id: number; name: string; brandColor: string | null; logoUrl: string | null; timeZone: string };

async function agencyBrand(admin: Admin, agencyId: number): Promise<AgencyBrand | null> {
  const { data } = await must(admin.from("agencies").select("id, name, display_name, brand_color, logo_path, timezone").eq("id", agencyId).maybeSingle());
  if (!data) return null;
  let logoUrl: string | null = null;
  if (data.logo_path) {
    const signed = await admin.storage.from("agency-logos").createSignedUrl(data.logo_path, 60 * 60);
    logoUrl = signed.data?.signedUrl ?? null;
  }
  return { id: Number(data.id), name: data.display_name || data.name, brandColor: data.brand_color, logoUrl, timeZone: data.timezone || "Europe/London" };
}

export type WorkerFrame = {
  id: number;
  name: string;
  status: string;
  agencyName: string;
  brandColor: string | null;
  logoUrl: string | null;
  timeZone: string;
};

export const openWorkerFrame = cache(async (rawId: string): Promise<{ status: "missing" } | { status: "blocked"; message: string } | { status: "ok"; worker: WorkerFrame }> => {
  const session = await requireCreator();
  const id = positiveId(rawId);
  if (!id) return { status: "missing" };
  const admin = service();
  if (!admin) return { status: "blocked", message: CONFIG_FAILURE };
  const { data: worker } = await must(admin.from("workers").select("id, display_name, email, status, agency_id").eq("id", id).maybeSingle());
  if (!worker || !isCreatorTestAccount(worker.email)) return { status: "missing" };
  const auditError = await recordView(admin, session.user.id, Number(worker.agency_id), "worker", String(worker.id), "worker");
  if (auditError) return { status: "blocked", message: auditError };
  const agency = await agencyBrand(admin, Number(worker.agency_id));
  if (!agency) return { status: "missing" };
  return {
    status: "ok",
    worker: { id: Number(worker.id), name: worker.display_name, status: worker.status, agencyName: agency.name, brandColor: agency.brandColor, logoUrl: agency.logoUrl, timeZone: agency.timeZone },
  };
});

export type ClientFrame = {
  id: number;
  name: string;
  status: string;
  agencyName: string;
  brandColor: string | null;
  logoUrl: string | null;
  timeZone: string;
};

export const openClientFrame = cache(async (rawId: string): Promise<{ status: "missing" } | { status: "blocked"; message: string } | { status: "ok"; client: ClientFrame }> => {
  const session = await requireCreator();
  const id = positiveId(rawId);
  if (!id) return { status: "missing" };
  const admin = service();
  if (!admin) return { status: "blocked", message: CONFIG_FAILURE };
  const { data: client } = await must(admin.from("clients").select("id, company_name, email, status, agency_id").eq("id", id).maybeSingle());
  if (!client || !isCreatorTestAccount(client.email)) return { status: "missing" };
  const auditError = await recordView(admin, session.user.id, Number(client.agency_id), "client", String(client.id), "client");
  if (auditError) return { status: "blocked", message: auditError };
  const agency = await agencyBrand(admin, Number(client.agency_id));
  if (!agency) return { status: "missing" };
  return {
    status: "ok",
    client: { id: Number(client.id), name: client.company_name, status: client.status, agencyName: agency.name, brandColor: agency.brandColor, logoUrl: agency.logoUrl, timeZone: agency.timeZone },
  };
});

export type PreviewShift = {
  positionId: number;
  client: string;
  venue: string;
  roleName: string;
  startsAt: string;
  endsAt: string;
  addressLine: string | null;
  uniform: string | null;
  payRate: number;
  attendanceStatus: string;
};

async function lookup<T extends { id: number }>(admin: Admin, table: "clients" | "venues" | "job_roles" | "workers", ids: number[], columns: string) {
  if (ids.length === 0) return [] as T[];
  const { data } = await must(admin.from(table).select(columns).in("id", ids));
  return (data ?? []) as unknown as T[];
}

export async function workerShifts(workerId: number): Promise<PreviewShift[]> {
  await requireCreator();
  const admin = service();
  if (!admin) return [];
  const { data: positions } = await must(admin.from("shift_positions").select("id, pay_rate, booking_id").eq("assigned_worker_id", workerId).in("status", ["assigned", "completed"]));
  const list = positions ?? [];
  const bookingIds = [...new Set(list.map((row) => Number(row.booking_id)))];
  if (bookingIds.length === 0) return [];
  const { data: bookings } = await must(admin.from("bookings").select("id, starts_at, ends_at, pay_rate, uniform_requirements, client_id, venue_id, job_role_id").in("id", bookingIds));
  const bookingRows = bookings ?? [];
  const [clients, venues, roles, attendance] = await Promise.all([
    lookup<{ id: number; company_name: string }>(admin, "clients", bookingRows.map((row) => Number(row.client_id)), "id, company_name"),
    lookup<{ id: number; name: string; address: { line1?: string } | null; uniform_requirements: string | null }>(admin, "venues", bookingRows.map((row) => Number(row.venue_id)), "id, name, address, uniform_requirements"),
    lookup<{ id: number; name: string }>(admin, "job_roles", bookingRows.map((row) => Number(row.job_role_id)), "id, name"),
    must(admin.from("attendance_records").select("shift_position_id, status").in("shift_position_id", list.map((row) => row.id))),
  ]);
  const clientName = new Map(clients.map((row) => [row.id, row.company_name]));
  const venueById = new Map(venues.map((row) => [row.id, row]));
  const roleName = new Map(roles.map((row) => [row.id, row.name]));
  const attended = new Map((attendance.data ?? []).map((row) => [Number(row.shift_position_id), row.status]));
  const bookingById = new Map(bookingRows.map((row) => [Number(row.id), row]));
  return list.flatMap((position) => {
    const booking = bookingById.get(Number(position.booking_id));
    if (!booking) return [];
    const venue = venueById.get(Number(booking.venue_id));
    return [{
      positionId: Number(position.id),
      client: clientName.get(Number(booking.client_id)) ?? "Client",
      venue: venue?.name ?? "Venue",
      roleName: roleName.get(Number(booking.job_role_id)) ?? "Role",
      startsAt: booking.starts_at,
      endsAt: booking.ends_at,
      addressLine: venue?.address?.line1 ?? null,
      uniform: booking.uniform_requirements || venue?.uniform_requirements || null,
      payRate: Number(position.pay_rate ?? booking.pay_rate ?? 0),
      attendanceStatus: attended.get(Number(position.id)) ?? "not_started",
    }];
  }).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export type PreviewOffer = {
  id: number;
  status: string;
  expiresAt: string | null;
  client: string;
  venue: string;
  role: string;
  startsAt: string;
  endsAt: string;
  payRate: number;
};

export async function workerOffers(workerId: number): Promise<PreviewOffer[]> {
  await requireCreator();
  const admin = service();
  if (!admin) return [];
  const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  const { data: offers } = await must(admin.from("shift_offers").select("id, status, expires_at, shift_position_id").eq("worker_id", workerId).in("status", ["pending", "accepted", "declined", "expired"]).gt("offered_at", since));
  const list = offers ?? [];
  if (list.length === 0) return [];
  const { data: positions } = await must(admin.from("shift_positions").select("id, pay_rate, booking_id").in("id", list.map((row) => row.shift_position_id)));
  const positionRows = positions ?? [];
  const { data: bookings } = await must(admin.from("bookings").select("id, starts_at, ends_at, pay_rate, client_id, venue_id, job_role_id").in("id", positionRows.map((row) => row.booking_id)));
  const bookingRows = bookings ?? [];
  const [clients, venues, roles, workerRoles] = await Promise.all([
    lookup<{ id: number; company_name: string }>(admin, "clients", bookingRows.map((row) => Number(row.client_id)), "id, company_name"),
    lookup<{ id: number; name: string }>(admin, "venues", bookingRows.map((row) => Number(row.venue_id)), "id, name"),
    lookup<{ id: number; name: string }>(admin, "job_roles", bookingRows.map((row) => Number(row.job_role_id)), "id, name"),
    must(admin.from("worker_roles").select("job_role_id, pay_rate").eq("worker_id", workerId)),
  ]);
  const positionById = new Map(positionRows.map((row) => [Number(row.id), row]));
  const bookingById = new Map(bookingRows.map((row) => [Number(row.id), row]));
  const clientName = new Map(clients.map((row) => [row.id, row.company_name]));
  const venueName = new Map(venues.map((row) => [row.id, row.name]));
  const roleName = new Map(roles.map((row) => [row.id, row.name]));
  const rolePay = new Map((workerRoles.data ?? []).map((row) => [Number(row.job_role_id), Number(row.pay_rate)]));
  return list.flatMap((offer) => {
    const position = positionById.get(Number(offer.shift_position_id));
    const booking = position ? bookingById.get(Number(position.booking_id)) : undefined;
    if (!booking) return [];
    return [{
      id: Number(offer.id),
      status: offer.status,
      expiresAt: offer.expires_at,
      client: clientName.get(Number(booking.client_id)) ?? "Client",
      venue: venueName.get(Number(booking.venue_id)) ?? "Venue",
      role: roleName.get(Number(booking.job_role_id)) ?? "Role",
      startsAt: booking.starts_at,
      endsAt: booking.ends_at,
      payRate: Number(position?.pay_rate ?? rolePay.get(Number(booking.job_role_id)) ?? booking.pay_rate ?? 0),
    }];
  });
}

export type PreviewWindow = { id: number; startsAt: string; endsAt: string; kind: string; notes: string | null };

export async function workerWindows(workerId: number): Promise<PreviewWindow[]> {
  await requireCreator();
  const admin = service();
  if (!admin) return [];
  const { data } = await must(admin.from("availability").select("id, starts_at, ends_at, kind, notes").eq("worker_id", workerId).order("starts_at"));
  return (data ?? []).map((row) => ({ id: Number(row.id), startsAt: row.starts_at, endsAt: row.ends_at, kind: row.kind, notes: row.notes }));
}

export type PreviewEarning = { id: number; client: string; venue: string; startsAt: string; payableMinutes: number; payRate: number; status: string };

export async function workerEarnings(workerId: number): Promise<PreviewEarning[]> {
  await requireCreator();
  const admin = service();
  if (!admin) return [];
  const { data: sheets } = await must(admin.from("timesheets").select("id, status, payable_minutes, pay_rate, booking_id").eq("worker_id", workerId));
  const list = sheets ?? [];
  if (list.length === 0) return [];
  const { data: bookings } = await must(admin.from("bookings").select("id, starts_at, client_id, venue_id").in("id", list.map((row) => row.booking_id)));
  const bookingRows = bookings ?? [];
  const [clients, venues] = await Promise.all([
    lookup<{ id: number; company_name: string }>(admin, "clients", bookingRows.map((row) => Number(row.client_id)), "id, company_name"),
    lookup<{ id: number; name: string }>(admin, "venues", bookingRows.map((row) => Number(row.venue_id)), "id, name"),
  ]);
  const bookingById = new Map(bookingRows.map((row) => [Number(row.id), row]));
  const clientName = new Map(clients.map((row) => [row.id, row.company_name]));
  const venueName = new Map(venues.map((row) => [row.id, row.name]));
  return list.flatMap((sheet) => {
    const booking = bookingById.get(Number(sheet.booking_id));
    if (!booking) return [];
    return [{
      id: Number(sheet.id),
      client: clientName.get(Number(booking.client_id)) ?? "Client",
      venue: venueName.get(Number(booking.venue_id)) ?? "Venue",
      startsAt: booking.starts_at,
      payableMinutes: Number(sheet.payable_minutes),
      payRate: Number(sheet.pay_rate ?? 0),
      status: sheet.status,
    }];
  });
}

export type PreviewDocument = { id: number; documentType: string; status: string; expiresOn: string | null };
export type WorkerProfile = { name: string; email: string | null; phone: string | null; rightToWork: string; documents: PreviewDocument[] };

export async function workerProfile(workerId: number): Promise<WorkerProfile | null> {
  await requireCreator();
  const admin = service();
  if (!admin) return null;
  const [{ data: worker }, { data: documents }] = await Promise.all([
    must(admin.from("workers").select("display_name, email, phone, right_to_work_status").eq("id", workerId).maybeSingle()),
    must(admin.from("worker_documents").select("id, document_type, status, expires_on").eq("worker_id", workerId).order("id", { ascending: false })),
  ]);
  if (!worker) return null;
  return {
    name: worker.display_name,
    email: worker.email,
    phone: worker.phone,
    rightToWork: worker.right_to_work_status,
    documents: (documents ?? []).map((document) => ({
      id: Number(document.id),
      documentType: document.document_type,
      status: document.status,
      expiresOn: document.expires_on,
    })),
  };
}

export type PreviewBooking = {
  id: number;
  role: string;
  venue: string;
  startsAt: string;
  endsAt: string;
  needed: number;
  filled: number;
  status: string;
  chargeRate: number;
  workers: string[];
};

export async function clientBookings(clientId: number): Promise<PreviewBooking[]> {
  await requireCreator();
  const admin = service();
  if (!admin) return [];
  const { data: bookings } = await must(admin.from("bookings").select("id, status, starts_at, ends_at, workers_required, charge_rate, job_role_id, venue_id").eq("client_id", clientId).neq("status", "cancelled").order("starts_at"));
  const list = bookings ?? [];
  if (list.length === 0) return [];
  const [roles, venues, positions] = await Promise.all([
    lookup<{ id: number; name: string }>(admin, "job_roles", list.map((row) => Number(row.job_role_id)), "id, name"),
    lookup<{ id: number; name: string }>(admin, "venues", list.map((row) => Number(row.venue_id)), "id, name"),
    must(admin.from("shift_positions").select("booking_id, status, assigned_worker_id").in("booking_id", list.map((row) => row.id))),
  ]);
  const workerIds = [...new Set((positions.data ?? []).map((row) => row.assigned_worker_id).filter((id): id is number => id != null))];
  const workers = await lookup<{ id: number; display_name: string }>(admin, "workers", workerIds, "id, display_name");
  const roleName = new Map(roles.map((row) => [row.id, row.name]));
  const venueName = new Map(venues.map((row) => [row.id, row.name]));
  const workerName = new Map(workers.map((row) => [row.id, row.display_name]));
  return list.map((booking) => {
    const seats = (positions.data ?? []).filter((row) => row.booking_id === booking.id);
    const filled = seats.filter((row) => row.status === "assigned" || row.status === "completed");
    return {
      id: Number(booking.id),
      role: roleName.get(Number(booking.job_role_id)) ?? "Role",
      venue: venueName.get(Number(booking.venue_id)) ?? "Venue",
      startsAt: booking.starts_at,
      endsAt: booking.ends_at,
      needed: Number(booking.workers_required),
      filled: filled.length,
      status: booking.status,
      chargeRate: Number(booking.charge_rate),
      workers: filled.map((row) => workerName.get(Number(row.assigned_worker_id)) ?? "Worker"),
    };
  });
}

export type PreviewTimesheet = { id: number; worker: string; venue: string; startsAt: string; payableMinutes: number; chargeRate: number; status: string };

export async function clientTimesheets(clientId: number): Promise<PreviewTimesheet[]> {
  await requireCreator();
  const admin = service();
  if (!admin) return [];
  const { data: sheets } = await must(admin.from("timesheets").select("id, status, payable_minutes, charge_rate, booking_id, worker_id").eq("client_id", clientId));
  const list = sheets ?? [];
  if (list.length === 0) return [];
  const [{ data: bookings }, workers] = await Promise.all([
    must(admin.from("bookings").select("id, starts_at, venue_id").in("id", list.map((row) => row.booking_id))),
    lookup<{ id: number; display_name: string }>(admin, "workers", list.map((row) => Number(row.worker_id)), "id, display_name"),
  ]);
  const bookingRows = bookings ?? [];
  const venues = await lookup<{ id: number; name: string }>(admin, "venues", bookingRows.map((row) => Number(row.venue_id)), "id, name");
  const bookingById = new Map(bookingRows.map((row) => [Number(row.id), row]));
  const venueName = new Map(venues.map((row) => [row.id, row.name]));
  const workerName = new Map(workers.map((row) => [row.id, row.display_name]));
  return list.flatMap((sheet) => {
    const booking = bookingById.get(Number(sheet.booking_id));
    if (!booking) return [];
    return [{
      id: Number(sheet.id),
      worker: workerName.get(Number(sheet.worker_id)) ?? "Worker",
      venue: venueName.get(Number(booking.venue_id)) ?? "Venue",
      startsAt: booking.starts_at,
      payableMinutes: Number(sheet.payable_minutes),
      chargeRate: Number(sheet.charge_rate ?? 0),
      status: sheet.status,
    }];
  });
}

export type PreviewInvoice = { id: number; number: string; status: string; issueDate: string | null; dueDate: string | null; subtotal: number; vat: number; total: number };

export async function clientInvoices(clientId: number): Promise<PreviewInvoice[]> {
  await requireCreator();
  const admin = service();
  if (!admin) return [];
  const { data } = await must(admin.from("invoices").select("id, invoice_number, status, issue_date, due_date, subtotal, vat_amount, total").eq("client_id", clientId).in("status", ["sent", "part_paid", "paid", "overdue"]).order("id", { ascending: false }));
  return (data ?? []).map((invoice) => ({
    id: Number(invoice.id),
    number: invoice.invoice_number,
    status: invoice.status,
    issueDate: invoice.issue_date,
    dueDate: invoice.due_date,
    subtotal: Number(invoice.subtotal),
    vat: Number(invoice.vat_amount),
    total: Number(invoice.total),
  }));
}

export type ClientProfile = {
  name: string;
  contact: string | null;
  email: string | null;
  phone: string | null;
  status: string;
  venues: { id: number; name: string; address: string | null }[];
};

export async function clientProfile(clientId: number): Promise<ClientProfile | null> {
  await requireCreator();
  const admin = service();
  if (!admin) return null;
  const [{ data: client }, { data: venues }] = await Promise.all([
    must(admin.from("clients").select("company_name, main_contact_name, email, phone, status").eq("id", clientId).maybeSingle()),
    must(admin.from("venues").select("id, name, address").eq("client_id", clientId).order("name")),
  ]);
  if (!client || !isCreatorTestAccount(client.email)) return null;
  return {
    name: client.company_name,
    contact: client.main_contact_name,
    email: client.email,
    phone: client.phone,
    status: client.status,
    venues: (venues ?? []).map((venue) => ({ id: Number(venue.id), name: venue.name, address: addressLine(venue.address) })),
  };
}

function addressLine(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const address = value as Record<string, unknown>;
  const parts = [address.line1, address.city, address.postcode].filter((part): part is string => typeof part === "string" && part.trim().length > 0);
  return parts.length ? parts.join(", ") : null;
}
