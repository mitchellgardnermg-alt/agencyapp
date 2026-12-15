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
  await client.query(
    `insert into public.availability (agency_id, worker_id, starts_at, ends_at, kind)
     select $1, $2, starts_at - interval '1 hour', ends_at + interval '1 hour', 'available' from public.bookings where id = $3`,
    [agencyId, workerId, bookingId],
  );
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
  await client.query("reset role");
  await expectRaise(
    () => asUser(ownerId, () => client.query(`select public.raise_client_invoice($1)`, [clientId])),
    "No locked timesheets are waiting to be invoiced",
  );
  await expectRaise(
    () => asUser(clientUserId, () => client.query(`select public.raise_client_invoice($1)`, [clientId])),
    "Finance access required",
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
