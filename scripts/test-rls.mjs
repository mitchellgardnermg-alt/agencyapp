import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is required to run RLS tests");
  process.exit(1);
}

const { Client } = pg;
const client = new Client({ connectionString: databaseUrl });
const root = new URL("..", import.meta.url).pathname;

function sqlFile(path) {
  return readFileSync(join(root, path), "utf8");
}

async function applyMigrations() {
  await client.query(sqlFile("supabase/tests/prelude.sql"));
  const files = readdirSync(join(root, "supabase/migrations")).filter((name) => name.endsWith(".sql")).sort();
  for (const file of files) {
    try {
      await client.query(sqlFile(join("supabase/migrations", file)));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${file}: ${message}`);
    }
  }
}

async function asUser(userId, fn) {
  await client.query("begin");
  try {
    await client.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
    await client.query("set local role authenticated");
    const value = await fn();
    await client.query("rollback");
    return value;
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

async function become(userId) {
  await client.query("select set_config('request.jwt.claim.sub', $1, false)", [userId]);
  await client.query("set role authenticated");
}

async function expectRaise(fn, text) {
  try {
    await fn();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes(text)) throw new Error(`Expected "${text}" but got "${message}"`);
    return;
  }
  throw new Error(`Expected failure containing "${text}"`);
}

async function main() {
  await client.connect();
  await applyMigrations();

  const ownerId = (await client.query(
    `insert into auth.users (email, raw_user_meta_data) values ('owner@example.com', '{"full_name":"Olivia Owner"}') returning id`,
  )).rows[0].id;
  const workerUserId = (await client.query(
    `insert into auth.users (email, raw_user_meta_data) values ('worker@example.com', '{"full_name":"Sam Worker"}') returning id`,
  )).rows[0].id;
  const clientUserId = (await client.query(
    `insert into auth.users (email, raw_user_meta_data) values ('client@example.com', '{"full_name":"River Kitchen"}') returning id`,
  )).rows[0].id;

  await become(ownerId);
  const agencyId = (await client.query(`select public.bootstrap_agency('Harbour Hospitality') as id`)).rows[0].id;
  await client.query("reset role");

  const roleId = (await client.query(
    `select id from public.job_roles where agency_id = $1 and name = 'Kitchen Porter'`,
    [agencyId],
  )).rows[0].id;
  const clientId = (await client.query(
    `insert into public.clients (agency_id, company_name, email) values ($1, 'River Kitchen', 'client@example.com') returning id`,
    [agencyId],
  )).rows[0].id;
  const venueId = (await client.query(
    `insert into public.venues (agency_id, client_id, name) values ($1, $2, 'Main Kitchen') returning id`,
    [agencyId, clientId],
  )).rows[0].id;
  const workerId = (await client.query(
    `insert into public.workers (agency_id, display_name, employee_number, email, status)
     values ($1, 'Sam Worker', 'SP-2001', 'worker@example.com', 'active') returning id`,
    [agencyId],
  )).rows[0].id;
  await client.query(
    `insert into public.worker_roles (agency_id, worker_id, job_role_id, pay_rate) values ($1, $2, $3, 14.00)`,
    [agencyId, workerId, roleId],
  );
  const starts = new Date(Date.now() + 3 * 86400000).toISOString();
  const ends = new Date(Date.now() + 3 * 86400000 + 8 * 3600000).toISOString();
  const bookingId = (await client.query(
    `insert into public.bookings (agency_id, client_id, venue_id, job_role_id, status, starts_at, ends_at, break_minutes, workers_required, pay_rate, charge_rate)
     values ($1, $2, $3, $4, 'unfilled', $5, $6, 30, 1, 12.50, 18.50) returning id`,
    [agencyId, clientId, venueId, roleId, starts, ends],
  )).rows[0].id;

  await client.query(
    `insert into public.invites (agency_id, email, role, worker_id, invited_by) values ($1, 'worker@example.com', 'worker', $2, $3)`,
    [agencyId, workerId, ownerId],
  );
  await client.query(
    `insert into public.invites (agency_id, email, role, client_id, invited_by) values ($1, 'client@example.com', 'client', $2, $3)`,
    [agencyId, clientId, ownerId],
  );
  await become(workerUserId);
  await client.query("select public.accept_my_invites()");
  await client.query("reset role");
  await become(clientUserId);
  await client.query("select public.accept_my_invites()");
  await client.query("reset role");

  await expectRaise(
    () => asUser(ownerId, () => client.query(`select public.assign_worker_to_booking($1, $2)`, [bookingId, workerId])),
    "Right-to-work evidence with a check date is required",
  );

  const rtwId = (await client.query(
    `insert into public.worker_documents (agency_id, worker_id, document_type, status, share_code, checked_on)
     values ($1, $2, 'right_to_work', 'pending', 'W12345678', (select (starts_at at time zone 'Europe/London')::date from public.bookings where id = $3))
     returning id`,
    [agencyId, workerId, bookingId],
  )).rows[0].id;
  const hygieneId = (await client.query(
    `insert into public.worker_documents (agency_id, worker_id, document_type, status, storage_path, expires_on)
     values ($1, $2, 'food_hygiene_l2', 'pending', $3, '2027-05-01') returning id`,
    [agencyId, workerId, `${agencyId}/${workerId}/hygiene.pdf`],
  )).rows[0].id;

  await asUser(ownerId, async () => {
    const updated = await client.query(`update public.worker_documents set status = 'verified' where id = $1`, [rtwId]);
    if (updated.rowCount !== 0) throw new Error("A direct edit verified a document");
  });

  await become(ownerId);
  await client.query(`select public.verify_worker_document($1, 'approve')`, [rtwId]);
  await client.query(`select public.verify_worker_document($1, 'approve')`, [hygieneId]);
  await expectRaise(
    () => asUser(ownerId, () => client.query(`select public.assign_worker_to_booking($1, $2)`, [bookingId, workerId])),
    "No matching availability has been submitted",
  );
  await client.query("reset role");
  await client.query(
    `insert into public.availability (agency_id, worker_id, starts_at, ends_at, kind)
     select $1, $2, starts_at - interval '1 hour', ends_at + interval '1 hour', 'available' from public.bookings where id = $3`,
    [agencyId, workerId, bookingId],
  );
  await become(ownerId);
  const positionId = (await client.query(`select public.assign_worker_to_booking($1, $2) as id`, [bookingId, workerId])).rows[0].id;
  await client.query("reset role");

  const position = await client.query(`select pay_rate from public.shift_positions where id = $1`, [positionId]);
  if (Number(position.rows[0].pay_rate) !== 14) {
    throw new Error(`Expected the worker role rate of 14, got ${position.rows[0].pay_rate}`);
  }

  await client.query(
    `update public.bookings set starts_at = now() - interval '2 hours', ends_at = now() + interval '6 hours' where id = $1`,
    [bookingId],
  );
  await client.query(
    `update public.venues set latitude = 51.507400, longitude = -0.127800 where id = $1`,
    [venueId],
  );
  await expectRaise(
    () => asUser(workerUserId, () => client.query(`select public.clock_shift($1, 'clock_in', 51.0, -0.1, true)`, [positionId])),
    "outside the allowed area",
  );
  await become(workerUserId);
  await client.query(`select public.clock_shift($1, 'clock_in', 51.507400, -0.127800, true)`, [positionId]);
  await client.query("reset role");
  await client.query(
    `update public.attendance_records set clocked_in_at = now() - interval '8 hours' where shift_position_id = $1`,
    [positionId],
  );

  await asUser(workerUserId, async () => {
    const updated = await client.query(
      `update public.attendance_records set clocked_in_at = now() - interval '12 hours' where shift_position_id = $1`,
      [positionId],
    );
    if (updated.rowCount !== 0) throw new Error("Worker rewrote their clock-in time");
  });

  await become(workerUserId);
  await client.query(`select public.clock_shift($1, 'clock_out', null, null, false)`, [positionId]);
  await client.query("reset role");

  const timesheet = (await client.query(
    `select id, payable_minutes, break_minutes, pay_rate, status from public.timesheets where booking_id = $1`,
    [bookingId],
  )).rows[0];
  const payable = Number(timesheet.payable_minutes);
  const breakMinutes = Number(timesheet.break_minutes);
  if (breakMinutes !== 30) throw new Error(`Break was not deducted, got ${breakMinutes}`);
  if (payable < 449 || payable > 452) throw new Error(`Expected about 450 payable minutes, got ${payable}`);
  if (Number(timesheet.pay_rate) !== 14) throw new Error(`Timesheet pay rate was ${timesheet.pay_rate}`);

  const timesheetId = timesheet.id;
  await expectRaise(
    () => asUser(ownerId, () => client.query(`select public.review_timesheet($1, 'approve', null)`, [timesheetId])),
    "Agency lock requires client approval first",
  );
  await asUser(ownerId, async () => {
    const edited = await client.query(`update public.timesheets set payable_minutes = 9999 where id = $1`, [timesheetId]);
    const removed = await client.query(`delete from public.audit_logs where agency_id = $1`, [agencyId]);
    if (edited.rowCount !== 0 || removed.rowCount !== 0) throw new Error("Staff edited pay or deleted the audit log");
  });

  await become(clientUserId);
  const clientStatus = (await client.query(`select public.review_timesheet($1, 'approve', null) as status`, [timesheetId])).rows[0].status;
  await client.query("reset role");
  if (clientStatus !== "client_approved") throw new Error(`Client approval returned ${clientStatus}`);

  await expectRaise(
    () => asUser(clientUserId, () => client.query(`select public.review_timesheet($1, 'dispute', 'too late')`, [timesheetId])),
    "Clients can approve submitted hours or dispute them before approval",
  );

  await become(ownerId);
  const locked = (await client.query(`select public.review_timesheet($1, 'approve', null) as status`, [timesheetId])).rows[0].status;
  await client.query("reset role");
  if (locked !== "admin_approved") throw new Error(`Agency lock returned ${locked}`);

  await expectRaise(
    () => asUser(clientUserId, () => client.query(`select public.review_timesheet($1, 'dispute', 'changed')`, [timesheetId])),
    "This timesheet is locked",
  );

  const offerBookingId = (await client.query(
    `insert into public.bookings (agency_id, client_id, venue_id, job_role_id, status, starts_at, ends_at, break_minutes, workers_required, pay_rate, charge_rate)
     values ($1, $2, $3, $4, 'unfilled', now() + interval '5 days', now() + interval '5 days 8 hours', 30, 1, 12.50, 18.50) returning id`,
    [agencyId, clientId, venueId, roleId],
  )).rows[0].id;
  await client.query(
    `insert into public.availability (agency_id, worker_id, starts_at, ends_at, kind)
     select $1, $2, starts_at - interval '1 hour', ends_at + interval '1 hour', 'available' from public.bookings where id = $3`,
    [agencyId, workerId, offerBookingId],
  );
  await become(ownerId);
  const offerId = (await client.query(`select public.offer_shift($1, $2, 4) as id`, [offerBookingId, workerId])).rows[0].id;
  await client.query("reset role");
  await become(workerUserId);
  const declined = (await client.query(`select public.respond_to_shift_offer($1, 'decline') as status`, [offerId])).rows[0].status;
  await client.query("reset role");
  if (declined !== "declined") throw new Error(`Decline returned ${declined}`);
  const offerRow = await client.query(`select status from public.shift_offers where id = $1`, [offerId]);
  const positionStatus = await client.query(
    `select status from public.shift_positions where booking_id = $1`,
    [offerBookingId],
  );
  if (offerRow.rows[0].status !== "declined") throw new Error(`Offer status ${offerRow.rows[0].status}`);
  if (positionStatus.rows[0].status !== "open") throw new Error(`Cascade left the position ${positionStatus.rows[0].status}`);
  await become(ownerId);
  const declinedCandidate = (await client.query(
    `select eligibility_status from public.get_assignment_candidates($1) where worker_id = $2`,
    [offerBookingId, workerId],
  )).rows[0];
  await client.query("reset role");
  if (!declinedCandidate || declinedCandidate.eligibility_status !== "declined") {
    throw new Error(`Declined worker shown as ${declinedCandidate?.eligibility_status}`);
  }

  await expectRaise(
    () => asUser(ownerId, () => client.query(`select public.offer_shift($1, $2, 4)`, [offerBookingId, workerId])),
    "This worker has already had an offer for this shift",
  );

  await client.query(
    `update public.worker_documents set checked_on = (now() at time zone 'Europe/London')::date where id = $1`,
    [rtwId],
  );
  const soonBookingId = (await client.query(
    `insert into public.bookings (agency_id, client_id, venue_id, job_role_id, status, starts_at, ends_at, break_minutes, workers_required, pay_rate, charge_rate)
     values ($1, $2, $3, $4, 'unfilled', now() + interval '20 hours', now() + interval '28 hours', 30, 1, 12.50, 18.50) returning id`,
    [agencyId, clientId, venueId, roleId],
  )).rows[0].id;
  await client.query(
    `insert into public.availability (agency_id, worker_id, starts_at, ends_at, kind)
     select $1, $2, starts_at - interval '1 hour', ends_at + interval '1 hour', 'available' from public.bookings where id = $3`,
    [agencyId, workerId, soonBookingId],
  );
  await become(ownerId);
  const cappedOfferId = (await client.query(`select public.offer_shift($1, $2, 72) as id`, [soonBookingId, workerId])).rows[0].id;
  const capped = (await client.query(
    `select o.expires_at <= b.starts_at as capped, o.expires_at > now() + interval '19 hours' as before_shift
     from public.shift_offers o join public.bookings b on b.id = $2 where o.id = $1`,
    [cappedOfferId, soonBookingId],
  )).rows[0];
  await client.query("reset role");
  if (!capped.capped || !capped.before_shift) throw new Error("Offer expiry was not capped at the shift start");

  const acceptBookingId = (await client.query(
    `insert into public.bookings (agency_id, client_id, venue_id, job_role_id, status, starts_at, ends_at, break_minutes, workers_required, pay_rate, charge_rate)
     values ($1, $2, $3, $4, 'unfilled', now() + interval '6 days', now() + interval '6 days 8 hours', 30, 1, 12.50, 18.50) returning id`,
    [agencyId, clientId, venueId, roleId],
  )).rows[0].id;
  await client.query(
    `insert into public.availability (agency_id, worker_id, starts_at, ends_at, kind)
     select $1, $2, starts_at - interval '1 hour', ends_at + interval '1 hour', 'available' from public.bookings where id = $3`,
    [agencyId, workerId, acceptBookingId],
  );
  await become(ownerId);
  const acceptOfferId = (await client.query(`select public.offer_shift($1, $2, 4) as id`, [acceptBookingId, workerId])).rows[0].id;
  await client.query("reset role");
  await become(workerUserId);
  const accepted = (await client.query(`select public.respond_to_shift_offer($1, 'accept') as status`, [acceptOfferId])).rows[0].status;
  await client.query("reset role");
  if (accepted !== "accepted") throw new Error(`Accept returned ${accepted}`);
  const acceptedOffer = await client.query(`select status from public.shift_offers where id = $1`, [acceptOfferId]);
  const acceptedBooking = await client.query(`select status from public.bookings where id = $1`, [acceptBookingId]);
  if (acceptedOffer.rows[0].status !== "accepted") throw new Error(`Accepted offer status ${acceptedOffer.rows[0].status}`);
  if (acceptedBooking.rows[0].status !== "fully_staffed") throw new Error(`Accepted booking status ${acceptedBooking.rows[0].status}`);

  await become(ownerId);
  const notices = (await client.query(`select public.list_operational_notices() as notices`)).rows[0].notices;
  if (!Array.isArray(notices)) throw new Error("Operational notices were not a list");
  const invoiceId = (await client.query(`select public.raise_client_invoice($1) as id`, [clientId])).rows[0].id;
  const invoice = (await client.query(`select subtotal, vat_amount, total from public.invoices where id = $1`, [invoiceId])).rows[0];
  const billed = (await client.query(`select payable_minutes from public.timesheets where id = $1`, [timesheetId])).rows[0];
  const netPence = Math.round((Math.floor(Number(billed.payable_minutes)) * Math.round(18.5 * 100)) / 60);
  const vatPence = Math.round((netPence * 2000) / 10000);
  if (Math.round(Number(invoice.subtotal) * 100) !== netPence) throw new Error(`Invoice net ${invoice.subtotal} did not match ${netPence} pence`);
  if (Math.round(Number(invoice.vat_amount) * 100) !== vatPence) throw new Error(`Invoice VAT ${invoice.vat_amount} did not match ${vatPence} pence`);
  if (Math.round(Number(invoice.total) * 100) !== netPence + vatPence) throw new Error(`Invoice total ${invoice.total}`);
  const line = (await client.query(`select description from public.invoice_items where invoice_id = $1`, [invoiceId])).rows[0];
  if (!line || line.description.includes("·") || !line.description.includes(" - ")) throw new Error(`Invoice line was not plain text: ${line?.description}`);
  if (!/\d{1,2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}/.test(line.description)) throw new Error(`Invoice line date was not in the agency time zone: ${line.description}`);
  const issued = (await client.query(`select public.issue_client_invoice($1) as status`, [invoiceId])).rows[0].status;
  if (issued !== "sent") throw new Error(`Issue returned ${issued}`);
  const invoiceNote = (await client.query(
    `select count(*)::int as n from public.notifications where user_id = $1 and type = 'invoice'`,
    [clientUserId],
  )).rows[0].n;
  if (invoiceNote < 1) throw new Error("Client was not notified that the invoice was issued");
  await client.query("reset role");
  await expectRaise(
    () => asUser(ownerId, () => client.query(`select public.raise_client_invoice($1)`, [clientId])),
    "No locked timesheets are waiting to be invoiced",
  );

  const dropPosition = (await client.query(
    `select id from public.shift_positions where booking_id = $1 and assigned_worker_id = $2`,
    [acceptBookingId, workerId],
  )).rows[0].id;
  await become(workerUserId);
  const dropped = (await client.query(`select public.worker_drop_shift($1, 'Cannot attend') as status`, [dropPosition])).rows[0].status;
  await client.query("reset role");
  if (dropped !== "dropped") throw new Error(`Drop returned ${dropped}`);
  const reopened = (await client.query(`select status, assigned_worker_id from public.shift_positions where id = $1`, [dropPosition])).rows[0];
  if (reopened.assigned_worker_id) throw new Error("Dropped worker is still assigned");
  if (!["open", "offered"].includes(reopened.status)) throw new Error(`Reopened position status ${reopened.status}`);
  const afterDrop = (await client.query(`select status from public.bookings where id = $1`, [acceptBookingId])).rows[0].status;
  if (afterDrop !== "unfilled" && afterDrop !== "partially_filled") throw new Error(`Booking after drop ${afterDrop}`);
  const dropNotes = (await client.query(`select count(*)::int as n from public.notifications where agency_id = $1 and type = 'dropout'`, [agencyId])).rows[0].n;
  if (dropNotes < 1) throw new Error("Agency was not notified of the drop-out");

  const lateBookingId = (await client.query(
    `insert into public.bookings (agency_id, client_id, venue_id, job_role_id, status, starts_at, ends_at, break_minutes, workers_required, pay_rate, charge_rate)
     values ($1, $2, $3, $4, 'unfilled', now() + interval '7 hours', now() + interval '11 hours', 0, 1, 12.50, 18.50) returning id`,
    [agencyId, clientId, venueId, roleId],
  )).rows[0].id;
  await client.query(
    `insert into public.availability (agency_id, worker_id, starts_at, ends_at, kind)
     select $1, $2, starts_at - interval '1 hour', ends_at + interval '1 hour', 'available' from public.bookings where id = $3`,
    [agencyId, workerId, lateBookingId],
  );
  await become(ownerId);
  const latePosition = (await client.query(`select public.assign_worker_to_booking($1, $2) as id`, [lateBookingId, workerId])).rows[0].id;
  await client.query("reset role");
  await become(workerUserId);
  const flagged = (await client.query(`select public.worker_drop_shift($1, 'Running late') as status`, [latePosition])).rows[0].status;
  await client.query("reset role");
  if (flagged !== "flagged") throw new Error(`Late drop returned ${flagged}`);

  const editBookingId = (await client.query(
    `insert into public.bookings (agency_id, client_id, venue_id, job_role_id, status, starts_at, ends_at, break_minutes, workers_required, pay_rate, charge_rate)
     values ($1, $2, $3, $4, 'unfilled', now() + interval '9 days', now() + interval '9 days 6 hours', 30, 1, 12.50, 18.50) returning id`,
    [agencyId, clientId, venueId, roleId],
  )).rows[0].id;
  await expectRaise(
    () => asUser(workerUserId, () => client.query(`select public.cancel_booking($1, 'No')`, [editBookingId])),
    "Scheduler access required",
  );
  await become(ownerId);
  const updated = (await client.query(
    `select public.update_booking($1, now() + interval '9 days 1 hour', now() + interval '9 days 7 hours', $2, $3, 2) as status`,
    [editBookingId, roleId, venueId],
  )).rows[0].status;
  if (updated !== "updated") throw new Error(`Update returned ${updated}`);
  const headcount = (await client.query(`select count(*)::int as n from public.shift_positions where booking_id = $1 and status <> 'cancelled'`, [editBookingId])).rows[0].n;
  if (headcount !== 2) throw new Error(`Headcount edit left ${headcount} positions`);
  const cancelled = (await client.query(`select public.cancel_booking($1, 'Client postponed') as status`, [editBookingId])).rows[0].status;
  await client.query("reset role");
  if (cancelled !== "cancelled") throw new Error(`Cancel returned ${cancelled}`);
  const cancelledBooking = (await client.query(`select status, cancellation_reason from public.bookings where id = $1`, [editBookingId])).rows[0];
  if (cancelledBooking.status !== "cancelled" || cancelledBooking.cancellation_reason !== "Client postponed") {
    throw new Error(`Cancelled booking was ${cancelledBooking.status}`);
  }

  const copySourceId = (await client.query(
    `insert into public.bookings (agency_id, client_id, venue_id, job_role_id, status, starts_at, ends_at, break_minutes, workers_required, pay_rate, charge_rate)
     values ($1, $2, $3, $4, 'unfilled', now() + interval '12 days', now() + interval '12 days 6 hours', 30, 2, 12.50, 18.50) returning id`,
    [agencyId, clientId, venueId, roleId],
  )).rows[0].id;
  await become(ownerId);
  const copiedId = (await client.query(
    `select public.copy_booking($1, now() + interval '13 days', now() + interval '13 days 6 hours') as id`,
    [copySourceId],
  )).rows[0].id;
  const repeated = (await client.query(`select public.repeat_booking($1, 2) as n`, [copySourceId])).rows[0].n;
  if (Number(repeated) !== 2) throw new Error(`Repeat created ${repeated} bookings`);
  const copied = (await client.query(`select workers_required, status from public.bookings where id = $1`, [copiedId])).rows[0];
  if (copied.workers_required !== 2 || copied.status !== "unfilled") throw new Error(`Copied booking was ${copied.status}`);
  await client.query("reset role");

  const rankWorkerId = (await client.query(
    `insert into public.workers (agency_id, display_name, employee_number, email, status, latitude, longitude)
     values ($1, 'Alex Helper', 'SP-2099', 'alex@example.com', 'active', 51.52, -0.10) returning id`,
    [agencyId],
  )).rows[0].id;
  await client.query(
    `insert into public.worker_roles (agency_id, worker_id, job_role_id, pay_rate) values ($1, $2, $3, 13.00)`,
    [agencyId, rankWorkerId, roleId],
  );
  await client.query(
    `update public.workers set latitude = 51.5074, longitude = -0.1278 where id = $1`,
    [workerId],
  );
  const otherRtw = (await client.query(
    `insert into public.worker_documents (agency_id, worker_id, document_type, status, share_code, checked_on)
     values ($1, $2, 'right_to_work', 'pending', 'W87654321', (now() at time zone 'Europe/London')::date) returning id`,
    [agencyId, rankWorkerId],
  )).rows[0].id;
  const otherHygiene = (await client.query(
    `insert into public.worker_documents (agency_id, worker_id, document_type, status, storage_path, expires_on)
     values ($1, $2, 'food_hygiene_l2', 'pending', $3, '2027-05-01') returning id`,
    [agencyId, rankWorkerId, `${agencyId}/${rankWorkerId}/hygiene.pdf`],
  )).rows[0].id;
  await client.query(`select public.verify_worker_document($1, 'approve')`, [otherRtw]);
  await client.query(`select public.verify_worker_document($1, 'approve')`, [otherHygiene]);
  await client.query(
    `insert into public.availability (agency_id, worker_id, starts_at, ends_at, kind)
     select $1, $2, starts_at - interval '1 hour', ends_at + interval '1 hour', 'available' from public.bookings where id = $3`,
    [agencyId, workerId, copySourceId],
  );
  await client.query(
    `insert into public.availability (agency_id, worker_id, starts_at, ends_at, kind)
     select $1, $2, starts_at - interval '1 hour', ends_at + interval '1 hour', 'available' from public.bookings where id = $3`,
    [agencyId, rankWorkerId, copySourceId],
  );
  await become(ownerId);
  const ranked = (await client.query(
    `select worker_id, distance_miles from public.get_assignment_candidates($1) where eligibility_status = 'eligible' order by distance_miles nulls last`,
    [copySourceId],
  )).rows;
  if (ranked.length < 2 || ranked[0].worker_id !== String(workerId) && Number(ranked[0].worker_id) !== Number(workerId)) {
    throw new Error(`Nearest eligible worker was ${ranked[0]?.worker_id}`);
  }
  const offeredCount = (await client.query(
    `select public.offer_workers($1, $2::bigint[]) as n`,
    [copySourceId, [workerId, rankWorkerId]],
  )).rows[0].n;
  if (Number(offeredCount) !== 2) throw new Error(`Multi-offer returned ${offeredCount}`);
  await client.query("reset role");
  const pendingOffers = (await client.query(
    `select id, worker_id from public.shift_offers where shift_position_id in (select id from public.shift_positions where booking_id = $1) and status = 'pending'`,
    [copySourceId],
  )).rows;
  const samOffer = pendingOffers.find((row) => Number(row.worker_id) === Number(workerId));
  if (!samOffer) throw new Error("The first worker was not offered");
  await become(workerUserId);
  const won = (await client.query(`select public.respond_to_shift_offer($1, 'accept') as status`, [samOffer.id])).rows[0].status;
  await client.query("reset role");
  if (won !== "accepted") throw new Error(`First accept returned ${won}`);
  const loser = (await client.query(
    `select status from public.shift_offers where shift_position_id in (select id from public.shift_positions where booking_id = $1) and worker_id = $2`,
    [copySourceId, rankWorkerId],
  )).rows[0];
  if (loser.status !== "withdrawn") throw new Error(`The other offer was ${loser.status}`);

  await become(clientUserId);
  const requestId = (await client.query(
    `select public.submit_booking_request($1, $2, now() + interval '15 days', now() + interval '15 days 6 hours', 2, 30, 'Extra hands') as id`,
    [venueId, roleId],
  )).rows[0].id;
  await client.query("reset role");
  const requestNotes = (await client.query(
    `select count(*)::int as n from public.notifications where agency_id = $1 and type = 'request'`,
    [agencyId],
  )).rows[0].n;
  if (requestNotes < 1) throw new Error("Agency was not notified of the booking request");
  await become(ownerId);
  const approvedBooking = (await client.query(
    `select public.approve_booking_request($1, 12.50, 18.50) as id`,
    [requestId],
  )).rows[0].id;
  await client.query("reset role");
  const approved = (await client.query(`select status, booking_id from public.booking_requests where id = $1`, [requestId])).rows[0];
  if (approved.status !== "approved" || Number(approved.booking_id) !== Number(approvedBooking)) {
    throw new Error(`Request approval was ${approved.status}`);
  }
  const approvalNote = (await client.query(
    `select count(*)::int as n from public.notifications where user_id = $1 and type = 'approval'`,
    [clientUserId],
  )).rows[0].n;
  if (approvalNote < 1) throw new Error("Client was not told the request was approved");

  const zeroBookingId = (await client.query(
    `insert into public.bookings (agency_id, client_id, venue_id, job_role_id, status, starts_at, ends_at, break_minutes, workers_required, pay_rate, charge_rate)
     values ($1, $2, $3, $4, 'fully_staffed', now() + interval '8 days', now() + interval '8 days 4 hours', 0, 1, 12.50, 18.50) returning id`,
    [agencyId, clientId, venueId, roleId],
  )).rows[0].id;
  const zeroPositionId = (await client.query(`select id from public.shift_positions where booking_id = $1 limit 1`, [zeroBookingId])).rows[0].id;
  const zeroAttendanceId = (await client.query(
    `insert into public.attendance_records (agency_id, shift_position_id, worker_id, status) values ($1, $2, $3, 'completed') returning id`,
    [agencyId, zeroPositionId, workerId],
  )).rows[0].id;
  await client.query(
    `insert into public.timesheets (agency_id, attendance_id, booking_id, worker_id, client_id, scheduled_minutes, worked_minutes, break_minutes, payable_minutes, pay_rate, charge_rate, status)
     values ($1, $2, $3, $4, $5, 0, 0, 0, 0, 12.50, 18.50, 'admin_approved')`,
    [agencyId, zeroAttendanceId, zeroBookingId, workerId, clientId],
  );
  await expectRaise(
    () => asUser(ownerId, () => client.query(`select public.raise_client_invoice($1)`, [clientId])),
    "No billable hours",
  );
  await expectRaise(
    () => asUser(clientUserId, () => client.query(`select public.raise_client_invoice($1)`, [clientId])),
    "Finance access required",
  );

  const trial = (await client.query(
    `select billing_status, trial_ends_at > now() + interval '13 days' as open, display_name from public.agencies where id = $1`,
    [agencyId],
  )).rows[0];
  if (trial.billing_status !== "trialing" || !trial.open || trial.display_name !== "Harbour Hospitality") {
    throw new Error(`Trial was not opened for the new agency (${trial.billing_status})`);
  }

  await client.query(
    `insert into storage.objects (bucket_id, name) values ('avatars', $1)`,
    [`${agencyId}/${workerUserId}/face.png`],
  );
  const ownAvatars = await asUser(workerUserId, () => client.query(`select name from storage.objects where bucket_id = 'avatars'`));
  if (ownAvatars.rows.length !== 1) throw new Error(`Worker could not read their agency avatar (${ownAvatars.rows.length})`);
  await expectRaise(
    () => asUser(workerUserId, () => client.query(
      `insert into storage.objects (bucket_id, name) values ('avatars', $1)`,
      [`${agencyId}/${ownerId}/stolen.png`],
    )),
    "row-level security",
  );

  const financeUserId = (await client.query(
    `insert into auth.users (email, raw_user_meta_data) values ('finance@example.com', '{"full_name":"Fran Finance"}') returning id`,
  )).rows[0].id;
  await client.query(
    `insert into public.agency_memberships (agency_id, user_id, role, status) values ($1, $2, 'finance', 'active')`,
    [agencyId, financeUserId],
  );
  await expectRaise(
    () => asUser(financeUserId, () => client.query(
      `insert into public.bookings (agency_id, client_id, venue_id, job_role_id, status, starts_at, ends_at, break_minutes, workers_required, pay_rate, charge_rate)
       values ($1, $2, $3, $4, 'unfilled', now() + interval '9 days', now() + interval '9 days 8 hours', 30, 1, 12.50, 18.50)`,
      [agencyId, clientId, venueId, roleId],
    )),
    "row-level security",
  );

  const otherOwnerId = (await client.query(
    `insert into auth.users (email, raw_user_meta_data) values ('other-owner@example.com', '{"full_name":"Other Owner"}') returning id`,
  )).rows[0].id;
  await become(otherOwnerId);
  const otherAgencyId = (await client.query(`select public.bootstrap_agency('Other Agency') as id`)).rows[0].id;
  await client.query("reset role");
  const otherWorkerUserId = (await client.query(
    `insert into auth.users (email, raw_user_meta_data) values ('other-worker@example.com', '{"full_name":"Other Worker"}') returning id`,
  )).rows[0].id;
  const otherWorkerId = (await client.query(
    `insert into public.workers (agency_id, display_name, employee_number, email, status) values ($1, 'Other Worker', 'SP-3001', 'other-worker@example.com', 'active') returning id`,
    [otherAgencyId],
  )).rows[0].id;
  await client.query(
    `insert into public.agency_memberships (agency_id, user_id, role, status, worker_id) values ($1, $2, 'worker', 'active', $3)`,
    [otherAgencyId, otherWorkerUserId, otherWorkerId],
  );
  await expectRaise(
    () => asUser(otherWorkerUserId, () => client.query(`select public.clock_shift($1, 'clock_in', 51.507400, -0.127800, true)`, [positionId])),
    "Shift is not assigned to this worker",
  );
  const hiddenAvatars = await asUser(otherWorkerUserId, () => client.query(
    `select name from storage.objects where bucket_id = 'avatars' and name like $1`,
    [`${agencyId}/%`],
  ));
  if (hiddenAvatars.rows.length !== 0) throw new Error("Another agency could read avatars");

  await client.query("reset role");
  const lonelyBooking = (await client.query(
    `insert into public.bookings (agency_id, client_id, venue_id, job_role_id, status, starts_at, ends_at, break_minutes, workers_required, pay_rate, charge_rate)
     values ($1, $2, $3, $4, 'unfilled', now() + interval '20 days', now() + interval '20 days 6 hours', 30, 1, 12.50, 18.50) returning id`,
    [agencyId, clientId, venueId, roleId],
  )).rows[0].id;
  const lonelyPosition = (await client.query(
    `update public.shift_positions set status = 'offered' where booking_id = $1 returning id`,
    [lonelyBooking],
  )).rows[0].id;
  const lonelyOffer = (await client.query(
    `insert into public.shift_offers (agency_id, shift_position_id, worker_id, status, expires_at)
     values ($1, $2, $3, 'pending', now() - interval '5 minutes') returning id`,
    [agencyId, lonelyPosition, workerId],
  )).rows[0].id;
  await become(workerUserId);
  const expiredAlone = (await client.query(`select public.respond_to_shift_offer($1, 'accept') as status`, [lonelyOffer])).rows[0].status;
  await client.query("reset role");
  if (expiredAlone !== "expired") throw new Error(`An offer with nobody left returned ${expiredAlone}`);
  const lonelyState = (await client.query(`select status from public.shift_positions where id = $1`, [lonelyPosition])).rows[0].status;
  if (lonelyState !== "open") throw new Error(`The expired position stayed ${lonelyState}`);

  const passedBooking = (await client.query(
    `insert into public.bookings (agency_id, client_id, venue_id, job_role_id, status, starts_at, ends_at, break_minutes, workers_required, pay_rate, charge_rate)
     values ($1, $2, $3, $4, 'unfilled', now() + interval '21 days', now() + interval '21 days 6 hours', 30, 1, 12.50, 18.50) returning id`,
    [agencyId, clientId, venueId, roleId],
  )).rows[0].id;
  const passedPosition = (await client.query(
    `update public.shift_positions set status = 'offered' where booking_id = $1 returning id`,
    [passedBooking],
  )).rows[0].id;
  await client.query(
    `insert into public.availability (agency_id, worker_id, starts_at, ends_at, kind)
     select $1, $2, starts_at - interval '1 hour', ends_at + interval '1 hour', 'available' from public.bookings where id = $3`,
    [agencyId, rankWorkerId, passedBooking],
  );
  const passedOffer = (await client.query(
    `insert into public.shift_offers (agency_id, shift_position_id, worker_id, status, expires_at)
     values ($1, $2, $3, 'pending', now() - interval '5 minutes') returning id`,
    [agencyId, passedPosition, workerId],
  )).rows[0].id;
  await become(workerUserId);
  const expiredPassed = (await client.query(`select public.respond_to_shift_offer($1, 'accept') as status`, [passedOffer])).rows[0].status;
  await client.query("reset role");
  if (expiredPassed !== "expired_reoffered") throw new Error(`An offer with a next worker returned ${expiredPassed}`);
  const passedOn = (await client.query(
    `select worker_id, status from public.shift_offers where shift_position_id = $1 and status = 'pending'`,
    [passedPosition],
  )).rows[0];
  if (!passedOn || Number(passedOn.worker_id) !== Number(rankWorkerId)) throw new Error("The next worker was not offered the expired shift");

  const adminUserId = (await client.query(
    `insert into auth.users (email, raw_user_meta_data) values ('admin@example.com', '{"full_name":"Alex Admin"}') returning id`,
  )).rows[0].id;
  await client.query(
    `insert into public.agency_memberships (agency_id, user_id, role, status) values ($1, $2, 'admin', 'active')`,
    [agencyId, adminUserId],
  );
  const spareWorkerId = (await client.query(
    `insert into public.workers (agency_id, display_name, employee_number, email, status)
     values ($1, 'Spare Worker', 'SP-2002', 'spare@example.com', 'active') returning id`,
    [agencyId],
  )).rows[0].id;
  await expectRaise(
    () => asUser(workerUserId, () => client.query(`select public.anonymise_worker($1)`, [spareWorkerId])),
    "Worker not found",
  );
  await expectRaise(
    () => asUser(financeUserId, () => client.query(`select public.anonymise_worker($1)`, [spareWorkerId])),
    "Worker not found",
  );
  await expectRaise(
    () => asUser(otherOwnerId, () => client.query(`select public.anonymise_worker($1)`, [workerId])),
    "Worker not found",
  );
  await expectRaise(
    () => asUser(workerUserId, () => client.query(`select public.verify_worker_document($1, 'reject')`, [rtwId])),
    "Document not found",
  );
  await expectRaise(
    () => asUser(financeUserId, () => client.query(`select public.offer_shift($1, $2, 4)`, [offerBookingId, workerId])),
    "scheduler access required",
  );
  await become(adminUserId);
  await client.query(`select public.anonymise_worker($1)`, [spareWorkerId]);
  await client.query("reset role");
  const spare = (await client.query(`select email, status from public.workers where id = $1`, [spareWorkerId])).rows[0];
  if (spare.email !== null || spare.status !== "inactive") throw new Error("Admin could not anonymise a worker in their agency");

  await client.query("reset role");
  await become(workerUserId);
  const unavailable = await client.query(
    `insert into public.availability (agency_id, worker_id, starts_at, ends_at, kind)
     values ($1, $2, now() + interval '20 days', now() + interval '20 days 4 hours', 'unavailable')
     returning kind`,
    [agencyId, workerId],
  );
  await client.query("reset role");
  if (unavailable.rows[0].kind !== "unavailable") throw new Error(`Unavailable window stored as ${unavailable.rows[0].kind}`);

  await become(workerUserId);
  await client.query(
    `select public.update_own_worker_profile('Sam Worker', '07111111111', '1 High Street', 'London', 'sw1a 1aa', 'Alex Worker', '07222222222', 'Partner', 'Southwark, City, southwark', '25', '1990-05-01')`,
  );
  await client.query("reset role");
  const savedProfile = (await client.query(
    `select display_name, phone, address, emergency_contact, preferred_locations, max_travel_miles,
            (date_of_birth = '1990-05-01') as dob_ok
     from public.workers where id = $1`,
    [workerId],
  )).rows[0];
  if (savedProfile.phone !== "07111111111" || savedProfile.address.postcode !== "SW1A 1AA") {
    throw new Error("Worker profile edit was not saved");
  }
  if (savedProfile.emergency_contact.relationship !== "Partner") throw new Error("Emergency relationship was not saved");
  if (savedProfile.preferred_locations.length !== 2 || savedProfile.preferred_locations[0] !== "Southwark" || savedProfile.preferred_locations[1] !== "City") {
    throw new Error(`Areas were not saved (${savedProfile.preferred_locations})`);
  }
  if (Number(savedProfile.max_travel_miles) !== 25 || savedProfile.dob_ok !== true) {
    throw new Error("Date of birth or travel distance was not saved");
  }
  const profileAudit = await client.query(
    `select action from public.audit_logs where entity_type = 'worker' and entity_id = $1 and action = 'profile_updated'`,
    [String(workerId)],
  );
  if (profileAudit.rowCount !== 1) throw new Error("Worker profile edit was not audited");
  await expectRaise(
    () => asUser(workerUserId, () => client.query(
      `select public.update_own_worker_profile('Sam Worker', 'not a phone!!', '1 High Street', 'London', 'SW1A 1AA', 'Alex Worker', '07222222222', 'Partner', 'Southwark, City', '25', '1990-05-01')`,
    )),
    "Enter a phone number using digits, spaces, +, - or brackets",
  );
  await become(workerUserId);
  await client.query(
    `select public.update_own_worker_profile('Sam Worker', '07111111111', '', '', '', '', '', '', 'Southwark, City', '25', '1990-05-01')`,
  );
  await client.query("reset role");
  const clearedProfile = (await client.query(`select address, emergency_contact from public.workers where id = $1`, [workerId])).rows[0];
  if (JSON.stringify(clearedProfile.address) !== "{}" || JSON.stringify(clearedProfile.emergency_contact) !== "{}") {
    throw new Error(`Cleared profile JSON was not empty (${JSON.stringify(clearedProfile)})`);
  }
  await become(workerUserId);
  await client.query(
    `select public.update_own_worker_profile('Sam Worker', '07111111111', '1 High Street', 'London', 'sw1a 1aa', 'Alex Worker', '07222222222', 'Partner', 'Southwark, City, southwark', '25', '1990-05-01')`,
  );
  await client.query("reset role");
  await become(workerUserId);
  await client.query(
    `select public.update_own_worker_profile('Sam Worker', '07111111111', '1 High Street', 'London', 'SW1A 1AA', 'Alex Worker', '07222222222')`,
  );
  await client.query("reset role");
  const keptWorker = (await client.query(
    `select phone, emergency_contact, preferred_locations, max_travel_miles, (date_of_birth = '1990-05-01') as dob_ok
     from public.workers where id = $1`,
    [workerId],
  )).rows[0];
  if (keptWorker.phone !== "07111111111" || keptWorker.emergency_contact.relationship !== "Partner") {
    throw new Error("An older worker profile save cleared the emergency relationship");
  }
  if (keptWorker.preferred_locations.length !== 2 || Number(keptWorker.max_travel_miles) !== 25 || keptWorker.dob_ok !== true) {
    throw new Error("An older worker profile save cleared areas, travel or date of birth");
  }

  const avatarPath = `${agencyId}/${workerUserId}/avatar.png`;
  await client.query(`insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [avatarPath]);
  await become(workerUserId);
  await client.query(`select public.set_own_avatar_path($1)`, [avatarPath]);
  await client.query("reset role");
  const savedAvatar = (await client.query(`select avatar_path from public.profiles where id = $1`, [workerUserId])).rows[0];
  if (savedAvatar.avatar_path !== avatarPath) throw new Error("Worker photo was not saved");
  const photoAudit = (await client.query(
    `select new_data from public.audit_logs where entity_type = 'worker' and entity_id = $1 and action = 'profile_updated' order by id desc limit 1`,
    [String(workerId)],
  )).rows[0];
  if (photoAudit.new_data.avatar_path !== avatarPath) throw new Error("Photo change was not audited");
  await expectRaise(
    () => asUser(workerUserId, () => client.query(`select public.set_own_avatar_path($1)`, [`${otherAgencyId}/${workerUserId}/avatar.png`])),
    "Photo path is not allowed",
  );
  const leakedProfile = await asUser(clientUserId, () => client.query(`select id from public.profiles where id = $1`, [workerUserId]));
  if (leakedProfile.rowCount !== 0) throw new Error("Client could read a worker profile");
  const staffPhoto = await asUser(ownerId, () => client.query(`select avatar_path from public.profiles where id = $1`, [workerUserId]));
  if (staffPhoto.rows[0]?.avatar_path !== avatarPath) throw new Error("Agency could not read the worker photo");

  const foreignAvatar = `${otherAgencyId}/${otherWorkerUserId}/avatar.png`;
  await client.query(`insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [foreignAvatar]);
  await become(workerUserId);
  const foreignDelete = await client.query(`delete from storage.objects where bucket_id = 'avatars' and name = $1 returning name`, [foreignAvatar]);
  const ownDelete = await client.query(`delete from storage.objects where bucket_id = 'avatars' and name = $1 returning name`, [`${agencyId}/${workerUserId}/face.png`]);
  await client.query("reset role");
  if (foreignDelete.rowCount !== 0) throw new Error("Worker deleted another agency photo");
  const foreignStill = await client.query(`select name from storage.objects where bucket_id = 'avatars' and name = $1`, [foreignAvatar]);
  if (foreignStill.rowCount !== 1) throw new Error("Another agency photo disappeared");
  if (ownDelete.rowCount !== 1) throw new Error("Worker could not delete their own photo");

  const licenceId = (await client.query(
    `insert into public.worker_documents (agency_id, worker_id, document_type, status, storage_path)
     values ($1, $2, 'personal_licence', 'pending', $3) returning id`,
    [agencyId, workerId, `${agencyId}/${workerId}/licence.pdf`],
  )).rows[0].id;
  const licenceAudit = await client.query(
    `select action from public.audit_logs where entity_type = 'worker_document' and entity_id = $1 and action = 'document_submitted'`,
    [String(licenceId)],
  );
  if (licenceAudit.rowCount !== 1) throw new Error("Qualification upload was not audited");
  await expectRaise(
    () => asUser(ownerId, () => client.query(`select public.verify_worker_document($1, 'approve')`, [licenceId])),
    "This certificate needs a file and an expiry date",
  );

  await expectRaise(
    () => asUser(workerUserId, () => client.query(
      `select public.update_own_client_profile(p_contact => 'Nope', p_phone => null, p_email => 'nope@example.com', p_company => 'River Kitchen')`,
    )),
    "Client account required",
  );
  await expectRaise(
    () => asUser(clientUserId, () => client.query(
      `select public.update_own_agency_profile('Harbour Hospitality', 'Harbour Hospitality', null, null, null, null, null, false)`,
    )),
    "Agency access required",
  );
  await expectRaise(
    () => asUser(financeUserId, () => client.query(
      `select public.update_own_agency_profile('Harbour Hospitality', 'Harbour Hospitality', null, null, null, null, null, false)`,
    )),
    "Agency access required",
  );
  await become(ownerId);
  await client.query(
    `select public.update_own_agency_profile('Harbour Hospitality', 'Harbour Hospitality', '02070000000', 'Hello@Harbour.example', '1 Harbour Road', 'GB123456789', null, false)`,
  );
  await client.query("reset role");
  const savedAgency = (await client.query(`select phone, contact_email, address, vat_number from public.agencies where id = $1`, [agencyId])).rows[0];
  if (savedAgency.phone !== "02070000000" || savedAgency.contact_email !== "hello@harbour.example" || savedAgency.address !== "1 Harbour Road") {
    throw new Error("Agency profile was not saved");
  }
  const agencyAudit = await client.query(`select action from public.audit_logs where entity_type = 'agency' and entity_id = $1 and action = 'profile_updated'`, [String(agencyId)]);
  if (agencyAudit.rowCount !== 1) throw new Error("Agency profile edit was not audited");
  await expectRaise(
    () => asUser(ownerId, () => client.query(
      `select public.update_own_agency_profile('Harbour Hospitality', 'Harbour Hospitality', 'not a phone!!', 'Hello@Harbour.example', '1 Harbour Road', 'GB123456789', null, false)`,
    )),
    "Enter a phone number using digits, spaces, +, - or brackets",
  );

  await become(clientUserId);
  await client.query(
    `select public.update_own_client_profile(p_contact => 'River Desk', p_phone => '02079460000', p_email => 'desk@river.example', p_company => 'River Kitchen', p_line1 => '10 River Street', p_city => 'London', p_postcode => 'e1 1aa', p_billing_line1 => 'Accounts', p_billing_city => 'London', p_billing_postcode => 'EC2A 1BB')`,
  );
  const leakedApplications = await client.query(`select id from public.shift_applications`);
  await client.query("reset role");
  if (leakedApplications.rowCount !== 0) throw new Error("Client could read shift applications");
  const savedClient = (await client.query(`select company_name, main_contact_name, phone, email, address, billing_address from public.clients where id = $1`, [clientId])).rows[0];
  if (savedClient.main_contact_name !== "River Desk" || savedClient.phone !== "02079460000" || savedClient.company_name !== "River Kitchen") {
    throw new Error("Client profile edit was not saved");
  }
  if (savedClient.address.postcode !== "E1 1AA" || savedClient.billing_address.postcode !== "EC2A 1BB") {
    throw new Error("Client addresses were not saved");
  }
  const clientAudit = await client.query(
    `select action from public.audit_logs where entity_type = 'client' and entity_id = $1 and action = 'profile_updated'`,
    [String(clientId)],
  );
  if (clientAudit.rowCount !== 1) throw new Error("Client profile edit was not audited");
  await expectRaise(
    () => asUser(clientUserId, () => client.query(
      `select public.update_own_client_profile(p_contact => 'River Desk', p_phone => 'not a phone!!', p_email => 'desk@river.example', p_company => 'River Kitchen')`,
    )),
    "Enter a phone number using digits, spaces, +, - or brackets",
  );
  await become(clientUserId);
  await client.query(
    `select public.update_own_client_profile(p_contact => 'River Desk', p_phone => '02079460000', p_email => 'desk@river.example', p_company => 'River Kitchen', p_line1 => '', p_city => '', p_postcode => '', p_billing_line1 => '', p_billing_city => '', p_billing_postcode => '')`,
  );
  await client.query("reset role");
  const clearedClient = (await client.query(`select address, billing_address from public.clients where id = $1`, [clientId])).rows[0];
  if (JSON.stringify(clearedClient.address) !== "{}" || JSON.stringify(clearedClient.billing_address) !== "{}") {
    throw new Error(`Cleared client JSON was not empty (${JSON.stringify(clearedClient)})`);
  }
  await become(clientUserId);
  await client.query(
    `select public.update_own_client_profile(p_contact => 'River Desk', p_phone => '02079460000', p_email => 'desk@river.example', p_company => 'River Kitchen', p_line1 => '10 River Street', p_city => 'London', p_postcode => 'e1 1aa', p_billing_line1 => 'Accounts', p_billing_city => 'London', p_billing_postcode => 'EC2A 1BB')`,
  );
  await client.query("reset role");
  await become(clientUserId);
  await client.query(
    `select public.update_own_client_profile(p_contact => 'River Desk', p_phone => '02079460000', p_email => 'desk@river.example')`,
  );
  await client.query("reset role");
  const keptClient = (await client.query(`select company_name, address, billing_address from public.clients where id = $1`, [clientId])).rows[0];
  if (keptClient.company_name !== "River Kitchen" || keptClient.address.postcode !== "E1 1AA" || keptClient.billing_address.postcode !== "EC2A 1BB") {
    throw new Error("An older client profile save cleared the company name or addresses");
  }

  const openStarts = new Date(Date.now() + 6 * 86400000).toISOString();
  const openEnds = new Date(Date.now() + 6 * 86400000 + 6 * 3600000).toISOString();
  const openBookingId = (await client.query(
    `insert into public.bookings (agency_id, client_id, venue_id, job_role_id, status, starts_at, ends_at, break_minutes, workers_required, pay_rate, charge_rate)
     values ($1, $2, $3, $4, 'unfilled', $5, $6, 30, 1, 12.50, 18.50) returning id`,
    [agencyId, clientId, venueId, roleId, openStarts, openEnds],
  )).rows[0].id;
  await client.query(
    `insert into public.availability (agency_id, worker_id, starts_at, ends_at, kind)
     values ($1, $2, $3::timestamptz - interval '1 hour', $4::timestamptz + interval '1 hour', 'available')`,
    [agencyId, workerId, openStarts, openEnds],
  );

  await become(workerUserId);
  const openShifts = (await client.query(`select public.list_open_shifts_for_worker() as shifts`)).rows[0].shifts;
  if (!Array.isArray(openShifts) || !openShifts.some((row) => Number(row.bookingId) === Number(openBookingId))) {
    throw new Error("Eligible worker could not see the open shift");
  }
  const applicationId = (await client.query(`select public.apply_to_booking($1) as id`, [openBookingId])).rows[0].id;
  await client.query("reset role");

  await asUser(clientUserId, async () => {
    const seen = await client.query(`select id from public.shift_applications where id = $1`, [applicationId]);
    if (seen.rowCount !== 0) throw new Error("Client saw a worker application");
  });

  await become(ownerId);
  await client.query(`select public.accept_shift_application($1)`, [applicationId]);
  await client.query("reset role");
  const acceptedApplication = (await client.query(`select status, assigned_worker_id from public.shift_positions where booking_id = $1`, [openBookingId])).rows[0];
  if (acceptedApplication.status !== "assigned" || Number(acceptedApplication.assigned_worker_id) !== Number(workerId)) {
    throw new Error("Accepting an application did not assign the worker");
  }

  await client.query(
    `update public.bookings set starts_at = now() - interval '20 minutes', ends_at = now() + interval '4 hours' where id = $1`,
    [openBookingId],
  );
  await become(ownerId);
  await client.query(`select public.sync_missed_checkin_alerts()`);
  await client.query("reset role");
  const missedNotes = await client.query(`select id from public.notifications where type = 'missed_checkin'`);
  if (missedNotes.rowCount < 1) throw new Error("Missed check-in did not create an in-app notification");

  await client.query(
    `update public.bookings set starts_at = now() - interval '6 hours', ends_at = now() - interval '1 hour' where id = $1`,
    [openBookingId],
  );
  await become(ownerId);
  await client.query(`select public.sync_missed_checkin_alerts()`);
  await client.query("reset role");
  const endedNotes = await client.query(`select id from public.notifications where type = 'missed_checkin'`);
  if (endedNotes.rowCount !== 0) throw new Error("Missed check-in kept alerting after the shift ended");
  const endedPositionId = (await client.query(`select id from public.shift_positions where booking_id = $1`, [openBookingId])).rows[0].id;
  await expectRaise(
    () => asUser(workerUserId, () => client.query(`select public.record_shift_no_show($1)`, [endedPositionId])),
    "Scheduler access required",
  );
  await expectRaise(
    () => asUser(financeUserId, () => client.query(`select public.record_shift_no_show($1)`, [endedPositionId])),
    "Scheduler access required",
  );
  await become(ownerId);
  await client.query(`select public.record_shift_no_show($1)`, [endedPositionId]);
  await client.query("reset role");
  const recordedNoShow = (await client.query(`select no_show_recorded_at from public.shift_positions where id = $1`, [endedPositionId])).rows[0];
  if (!recordedNoShow.no_show_recorded_at) throw new Error("No-show was not recorded");
  const noShowAudit = await client.query(
    `select action from public.audit_logs where entity_type = 'shift_position' and entity_id = $1 and action = 'no_show_recorded'`,
    [String(endedPositionId)],
  );
  if (noShowAudit.rowCount !== 1) throw new Error("No-show was not audited");
  await expectRaise(
    () => asUser(ownerId, () => client.query(`select public.record_shift_no_show($1)`, [endedPositionId])),
    "already recorded as a no-show",
  );

  await client.query(
    `insert into public.notifications (agency_id, user_id, type, title, body)
     values ($1, $2, 'offer', 'Owner unread', 'hello'), ($1, $3, 'offer', 'Worker unread', 'hello')`,
    [agencyId, ownerId, workerUserId],
  );
  await asUser(ownerId, async () => {
    const stolen = await client.query(
      `update public.notifications set read_at = now() where user_id = $1 and title = 'Worker unread' returning id`,
      [workerUserId],
    );
    if (stolen.rowCount !== 0) throw new Error("Agency staff marked another person's notification read");
  });
  await become(workerUserId);
  const marked = await client.query(
    `update public.notifications set read_at = now() where user_id = $1 and read_at is null returning id`,
    [workerUserId],
  );
  await client.query("reset role");
  if (marked.rowCount < 1) throw new Error("Worker could not mark their own notifications read");
  const workerUnread = (await client.query(
    `select count(*)::int as n from public.notifications where user_id = $1 and read_at is null`,
    [workerUserId],
  )).rows[0].n;
  if (workerUnread !== 0) throw new Error("Worker still had unread notifications after marking them read");

  await become(clientUserId);
  const clientBookings = (await client.query(`select public.get_client_bookings() as bookings`)).rows[0].bookings;
  await client.query("reset role");
  const filled = (clientBookings ?? []).find((row) => Number(row.id) === Number(openBookingId));
  const assigned = filled?.workers?.[0];
  if (!assigned || assigned.name !== "Sam Worker" || assigned.phone !== "07111111111" || assigned.payRate || assigned.address) {
    throw new Error("Client booking view did not return the allowed worker details");
  }
  if (assigned.photoPath !== avatarPath) throw new Error("Client booking view did not include the worker photo");
  const shownHygiene = (assigned.qualifications ?? []).find((row) => row.type === "food_hygiene_l2");
  if (!shownHygiene || shownHygiene.status !== "verified" || assigned.storage_path || assigned.share_code) {
    throw new Error("Client booking view did not include qualifications safely");
  }
  const shownLicence = (assigned.qualifications ?? []).find((row) => row.type === "personal_licence");
  if (!shownLicence || shownLicence.status !== "pending") throw new Error("Client booking view hid the personal licence");
  if (assigned.noShow !== true) throw new Error("Client booking view did not show the recorded no-show");
  const bareHygiene = (await client.query(
    `insert into public.worker_documents (agency_id, worker_id, document_type, status, storage_path)
     values ($1, $2, 'food_hygiene_l2', 'pending', $3) returning id`,
    [agencyId, workerId, `${agencyId}/${workerId}/hygiene-2.pdf`],
  )).rows[0].id;
  await expectRaise(
    () => asUser(ownerId, () => client.query(`select public.verify_worker_document($1, 'approve')`, [bareHygiene])),
    "Level 2 food hygiene needs a certificate file and an expiry date",
  );

  await become(ownerId);
  await client.query(`select public.anonymise_worker($1)`, [workerId]);
  await client.query("reset role");
  const forgotten = (await client.query(`select email, left_on, display_name, status from public.workers where id = $1`, [workerId])).rows[0];
  if (forgotten.email !== null || !forgotten.left_on || !String(forgotten.display_name).startsWith("Former worker")) {
    throw new Error(`Worker was not anonymised (${forgotten.display_name})`);
  }
  const kept = await client.query(`select count(*)::int as n from public.worker_documents where id = $1`, [rtwId]);
  if (kept.rows[0].n !== 1) throw new Error("Right-to-work evidence was removed during anonymisation");
  await expectRaise(
    () => client.query(`delete from public.worker_documents where id = $1`, [rtwId]),
    "Right-to-work evidence is kept for employment plus two years",
  );
  await client.query(
    `update public.workers set left_on = ((now() at time zone 'Europe/London')::date - interval '3 years')::date where id = $1`,
    [workerId],
  );
  await client.query(`delete from public.worker_documents where id = $1`, [rtwId]);

  await expectRaise(
    () => asUser(ownerId, () => client.query(`select public.run_scheduled_maintenance()`)),
    "permission denied",
  );
  await expectRaise(
    () => asUser(ownerId, () => client.query(
      `select public.apply_subscription_state('cus_test', 'sub_test', 'active', 'growth', now() + interval '30 days', null)`,
    )),
    "permission denied",
  );
  await client.query("reset role");
  await client.query("set role service_role");
  const maintenance = (await client.query(`select public.run_scheduled_maintenance() as result`)).rows[0].result;
  await client.query("reset role");
  if (!maintenance || !Array.isArray(maintenance.notices)) throw new Error("Scheduled maintenance did not return notices");

  await expectRaise(
    () => asUser(ownerId, () => client.query(`select public.attach_stripe_customer($1, 'cus_harbour')`, [agencyId])),
    "permission denied",
  );
  await expectRaise(
    () => asUser(ownerId, () => client.query(`select public.billing_customer_id($1)`, [agencyId])),
    "permission denied",
  );
  await expectRaise(
    () => asUser(workerUserId, () => client.query(`select public.expire_and_cascade_offers()`)),
    "permission denied",
  );
  await expectRaise(
    () => asUser(ownerId, () => client.query(`select public.expire_and_cascade_offers()`)),
    "permission denied",
  );

  await expectRaise(
    () => asUser(ownerId, () => client.query(`select public.attach_clock_photo(1, '1/1/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jpg')`)),
    "Worker access required",
  );

  const signedIn = [
    "public.accept_my_invites()",
    "public.anonymise_worker(bigint)",
    "public.assign_worker_to_booking(bigint,bigint)",
    "public.bootstrap_agency(text)",
    "public.clock_shift(bigint,text,numeric,numeric,boolean)",
    "public.get_client_bookings()",
    "public.get_my_shift_offers()",
    "public.get_shift_workspace()",
    "public.list_operational_notices()",
    "public.offer_shift(bigint,bigint,integer)",
    "public.raise_client_invoice(bigint)",
    "public.respond_to_shift_offer(bigint,text)",
    "public.review_timesheet(bigint,text,text)",
    "public.verify_worker_document(bigint,text)",
    "public.update_booking(bigint,timestamptz,timestamptz,bigint,bigint,integer)",
    "public.cancel_booking(bigint,text)",
    "public.worker_drop_shift(bigint,text)",
    "public.set_dropout_cutoff(integer)",
    "public.copy_booking(bigint,timestamptz,timestamptz)",
    "public.repeat_booking(bigint,integer)",
    "public.offer_workers(bigint,bigint[])",
    "public.submit_booking_request(bigint,bigint,timestamptz,timestamptz,integer,integer,text)",
    "public.approve_booking_request(bigint,numeric,numeric)",
    "public.decline_booking_request(bigint,text)",
    "public.set_clock_photo_required(boolean)",
    "public.attach_clock_photo(bigint,text)",
    "public.list_open_shifts_for_worker()",
    "public.apply_to_booking(bigint)",
    "public.accept_shift_application(bigint)",
    "public.decline_shift_application(bigint)",
    "public.update_own_worker_profile(text,text,text,text,text,text,text,text,text,text,text)",
    "public.update_own_client_profile(text,text,text,text,text,text,text,text,text,text)",
    "public.update_own_agency_profile(text,text,text,text,text,text,text,boolean)",
    "public.set_own_avatar_path(text)",
    "public.sync_missed_checkin_alerts()",
    "public.record_shift_no_show(bigint)",
  ];
  const serviceOnly = [
    "public.expire_and_cascade_offers()",
    "public.attach_stripe_customer(bigint,text)",
    "public.billing_customer_id(bigint)",
    "public.run_scheduled_maintenance()",
    "public.apply_subscription_state(text,text,text,text,timestamptz,text)",
  ];
  for (const signature of signedIn) {
    const granted = (await client.query(`select has_function_privilege('authenticated', $1, 'execute') as ok`, [signature])).rows[0].ok;
    const anon = (await client.query(`select has_function_privilege('anon', $1, 'execute') as ok`, [signature])).rows[0].ok;
    if (!granted) throw new Error(`Signed-in users cannot call ${signature}`);
    if (anon) throw new Error(`anon can call ${signature}`);
  }
  for (const signature of serviceOnly) {
    const granted = (await client.query(`select has_function_privilege('authenticated', $1, 'execute') as ok`, [signature])).rows[0].ok;
    const anon = (await client.query(`select has_function_privilege('anon', $1, 'execute') as ok`, [signature])).rows[0].ok;
    const service = (await client.query(`select has_function_privilege('service_role', $1, 'execute') as ok`, [signature])).rows[0].ok;
    if (granted || anon || !service) throw new Error(`${signature} is not limited to the service role`);
  }

  await client.query("select set_config('request.jwt.claim.sub', '', false)");
  await client.query("set role service_role");
  await client.query(`select public.attach_stripe_customer($1, 'cus_harbour')`, [agencyId]);
  const customer = (await client.query(`select public.billing_customer_id($1) as id`, [agencyId])).rows[0].id;
  await expectRaise(
    () => client.query(`select public.expire_and_cascade_offers()`),
    "Active account required",
  );
  await client.query("reset role");
  if (customer !== "cus_harbour") throw new Error(`Billing customer was ${customer}`);
  await client.query(
    `select public.apply_subscription_state('cus_harbour', 'sub_harbour', 'active', 'growth', now() + interval '30 days', null)`,
  );
  const paid = (await client.query(`select billing_status, billing_plan from public.agencies where id = $1`, [agencyId])).rows[0];
  if (paid.billing_status !== "active" || paid.billing_plan !== "growth") throw new Error(`Subscription did not sync (${paid.billing_status})`);
  await client.query(`update public.agencies set billing_plan = 'starter' where id = $1`, [agencyId]);
  const activeWorkers = (await client.query(
    `select count(*)::int as n from public.workers where agency_id = $1 and status = 'active'`,
    [agencyId],
  )).rows[0].n;
  for (let index = activeWorkers; index < 25; index += 1) {
    await client.query(
      `insert into public.workers (agency_id, display_name, employee_number, email, status)
       values ($1, $2, $3, $4, 'active')`,
      [agencyId, `Cap Worker ${index}`, `SP-8${String(index).padStart(3, "0")}`, `cap-${index}@example.com`],
    );
  }
  await expectRaise(
    () => asUser(ownerId, () => client.query(
      `select public.create_worker_account('One More', 'one-more@example.com', '07000000000', $1, 12.50, null)`,
      [roleId],
    )),
    "Starter allows 25 active workers",
  );
  await client.query(`select public.apply_subscription_state('cus_harbour', 'sub_harbour', 'canceled', 'growth', null, null)`);
  await expectRaise(
    () => asUser(ownerId, () => client.query(
      `insert into public.bookings (agency_id, client_id, venue_id, job_role_id, status, starts_at, ends_at, break_minutes, workers_required, pay_rate, charge_rate)
       values ($1, $2, $3, $4, 'unfilled', now() + interval '12 days', now() + interval '12 days 8 hours', 30, 1, 12.50, 18.50)`,
      [agencyId, clientId, venueId, roleId],
    )),
    "read-only",
  );

  console.log("RLS and payroll rules passed");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await client.end().catch(() => {});
  });
