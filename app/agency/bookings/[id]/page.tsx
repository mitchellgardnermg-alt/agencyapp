import Link from "next/link";
import { notFound } from "next/navigation";
import { acceptApplication, assignWorker, cancelBooking, copyBooking, declineApplication, offerSelected, offerWorker, recordNoShow, repeatBooking, updateBooking } from "@/app/agency/actions";
import { loadMissedCheckIns } from "@/lib/agency/missed-checkins";
import { loadNoShowsToRecord } from "@/lib/agency/no-shows";
import { signedAvatarMap } from "@/lib/avatars";
import { Flash } from "@/components/flash";
import { wallDateTime } from "@/lib/dates";
import { formatPounds, formatWhen, labelStatus } from "@/lib/format";
import { one } from "@/lib/rows";
import { requireRole, SCHEDULER_ROLES, STAFF_ROLES } from "@/lib/session";
import { missingDatabaseChange, must } from "@/lib/errors";

export default async function BookingDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params;
  const query = await searchParams;
  const bookingId = Number(id);
  const session = await requireRole(STAFF_ROLES);
  const bookingSelect = "id, client_id, venue_id, job_role_id, starts_at, ends_at, status, offer_mode, workers_required, pay_rate, charge_rate, break_minutes, uniform_requirements, cancellation_reason, clients(company_name), venues(name), job_roles(name), shift_positions(id, status, position_number, pay_rate, no_show_recorded_at, workers!shift_positions_assigned_worker_id_fkey(display_name, profiles(avatar_path)))";
  const fallbackSelect = "id, client_id, venue_id, job_role_id, starts_at, ends_at, status, workers_required, pay_rate, charge_rate, break_minutes, uniform_requirements, cancellation_reason, clients(company_name), venues(name), job_roles(name), shift_positions(id, status, position_number, pay_rate, workers!shift_positions_assigned_worker_id_fkey(display_name, profiles(avatar_path)))";
  const fullBooking = await session.supabase.from("bookings").select(bookingSelect).eq("id", bookingId).eq("agency_id", session.membership.agency_id).maybeSingle();
  const { data: booking, error: bookingError } = fullBooking.error && missingDatabaseChange(fullBooking.error)
    ? await session.supabase.from("bookings").select(fallbackSelect).eq("id", bookingId).eq("agency_id", session.membership.agency_id).maybeSingle()
    : fullBooking;
  if (bookingError) throw new Error(bookingError.message);
  if (!booking) notFound();
  const canAssign = (SCHEDULER_ROLES as readonly string[]).includes(session.membership.role) && ["unfilled", "partially_filled"].includes(booking.status);
  const canChange = (SCHEDULER_ROLES as readonly string[]).includes(session.membership.role) && !["cancelled", "completed", "in_progress"].includes(booking.status);
  const [{ data: candidates, error }, { data: agency }, { data: venues }, { data: roles }, { data: applications }, missed, noShows] = await Promise.all([
    canAssign
      ? session.supabase.rpc("get_assignment_candidates", { p_booking_id: bookingId })
      : Promise.resolve({ data: [], error: null }),
    must(session.supabase.from("agencies").select("timezone").eq("id", session.membership.agency_id).single()),
    canChange
      ? must(session.supabase.from("venues").select("id, name").eq("agency_id", session.membership.agency_id).eq("client_id", booking.client_id).order("name"))
      : Promise.resolve({ data: [] }),
    canChange
      ? must(session.supabase.from("job_roles").select("id, name").eq("agency_id", session.membership.agency_id).eq("active", true).order("name"))
      : Promise.resolve({ data: [] }),
    must(session.supabase.from("shift_applications").select("id, status, created_at, workers!shift_applications_worker_id_fkey(display_name, profiles(avatar_path))").eq("booking_id", bookingId).eq("agency_id", session.membership.agency_id).order("created_at")),
    loadMissedCheckIns(session.supabase, session.membership.agency_id),
    loadNoShowsToRecord(session.supabase, session.membership.agency_id),
  ]);
  const photos = await signedAvatarMap(session.supabase, [
    ...(booking.shift_positions ?? []).map((position) => one(one(position.workers)?.profiles)?.avatar_path),
    ...(applications ?? []).map((application) => one(one(application.workers)?.profiles)?.avatar_path),
  ]);
  const timeZone = agency?.timezone || "Europe/London";
  const wall = wallDateTime(booking.starts_at, timeZone);
  const endWall = wallDateTime(booking.ends_at, timeZone);

  return (
    <>
      <Flash error={query.error ?? error?.message} notice={query.notice} />
      <div className="intro">
        <div>
          <h2>{one(booking.clients)?.company_name}</h2>
          <p>{one(booking.venues)?.name} · {one(booking.job_roles)?.name} · {formatWhen(booking.starts_at, timeZone)} – {formatWhen(booking.ends_at, timeZone)}</p>
        </div>
        <Link className="secondary" href="/agency/bookings">All bookings</Link>
      </div>
      <div className="metrics">
        <div className="metric"><span>Status</span><b>{labelStatus(booking.status)}</b><small>{booking.break_minutes} min unpaid break</small></div>
        <div className="metric"><span>Default pay</span><b>{formatPounds(Number(booking.pay_rate))}</b><small>Used only if the worker has no role rate</small></div>
        <div className="metric"><span>Charge</span><b>{formatPounds(Number(booking.charge_rate))}</b><small>Per hour billed to the client</small></div>
      </div>
      {booking.cancellation_reason && <p className="form-error">Cancelled: {booking.cancellation_reason}</p>}
      {missed.filter((row) => row.bookingId === booking.id).length > 0 && (
        <div className="card missed">
          <h3>Missed check-in</h3>
          <p>Shown from 15 minutes after the start until this shift ends.</p>
          {missed.filter((row) => row.bookingId === booking.id).map((row) => (
            <p key={row.positionId}>{row.workerName} has not clocked in. The shift started at {formatWhen(row.startsAt, timeZone)}.</p>
          ))}
        </div>
      )}
      {noShows.filter((row) => row.bookingId === booking.id).length > 0 && (
        <div className="card missed">
          <h3>No-shows to record</h3>
          <p>This shift has ended and the assigned worker never clocked in. Recording a no-show writes it to the audit log and stops a later clock-in.</p>
          {noShows.filter((row) => row.bookingId === booking.id).map((row) => (
            <div className="alert" key={row.positionId}>
              <div className="grow">
                <b>{row.workerName}</b>
                <span>Ended {formatWhen(row.endsAt, timeZone)}</span>
              </div>
              {(SCHEDULER_ROLES as readonly string[]).includes(session.membership.role) ? (
                <form action={recordNoShow}>
                  <input type="hidden" name="positionId" value={row.positionId} />
                  <input type="hidden" name="bookingId" value={booking.id} />
                  <button className="rowbtn" type="submit">Record no-show</button>
                </form>
              ) : (
                <span className="pill red">No clock-in</span>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="card">
        <h3>Positions</h3>
        {(booking.shift_positions ?? []).sort((a, b) => a.position_number - b.position_number).map((position) => {
          const late = missed.some((row) => row.positionId === position.id);
          const recordedNoShow = "no_show_recorded_at" in position && Boolean(position.no_show_recorded_at);
          const worker = one(position.workers);
          const photo = photos.get(one(worker?.profiles)?.avatar_path ?? "");
          return (
            <div className="clientrow" id={`position-${position.id}`} key={position.id}>
              <div className="grow personline">
                {photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="face" src={photo} alt="" />
                ) : null}
                <div><b>Position {position.position_number}</b><span>{worker?.display_name ?? "Unfilled"}{position.pay_rate ? ` · ${formatPounds(Number(position.pay_rate))}/hr` : ""}</span></div>
              </div>
              <span className={`pill ${late || recordedNoShow ? "red" : ""}`}>{recordedNoShow ? "No show" : late ? "Not clocked in" : labelStatus(position.status)}</span>
            </div>
          );
        })}
        {booking.uniform_requirements && <p>{booking.uniform_requirements}</p>}
      </div>
      <div className="card">
        <h3>Applications</h3>
        <p>Workers can apply for an open place. Accepting assigns them if they are still eligible and a place remains.</p>
        {(applications ?? []).length === 0 && <p>No applications yet.</p>}
        {(applications ?? []).map((application) => {
          const applicant = one(application.workers);
          const photo = photos.get(one(applicant?.profiles)?.avatar_path ?? "");
          return (
          <div className="clientrow" key={application.id}>
            <div className="grow personline">
              {photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="face" src={photo} alt="" />
              ) : null}
              <div>
                <b>{applicant?.display_name ?? "Worker"}</b>
                <span>{formatWhen(application.created_at, timeZone)}</span>
              </div>
            </div>
            <span className="pill">{labelStatus(application.status)}</span>
            {application.status === "pending" && (SCHEDULER_ROLES as readonly string[]).includes(session.membership.role) && ["unfilled", "partially_filled"].includes(booking.status) && (
              <div className="approve-actions">
                <form action={acceptApplication}>
                  <input type="hidden" name="bookingId" value={booking.id} />
                  <input type="hidden" name="applicationId" value={application.id} />
                  <button className="primary" type="submit">Accept</button>
                </form>
                <form action={declineApplication}>
                  <input type="hidden" name="bookingId" value={booking.id} />
                  <input type="hidden" name="applicationId" value={application.id} />
                  <button className="secondary" type="submit">Decline</button>
                </form>
              </div>
            )}
          </div>
          );
        })}
      </div>
      {canChange && (
        <form action={updateBooking} className="card form">
          <h3 className="wide2">Change this booking</h3>
          <p className="wide2">Times use {timeZone}. Reducing the headcount cancels unfilled places. Assigned workers are told in the app when the time, role or venue changes.</p>
          <input type="hidden" name="bookingId" value={booking.id} />
          <label>Date<input name="date" type="date" required defaultValue={wall.date} /></label>
          <label>Start<input name="start" type="time" required defaultValue={wall.time} /></label>
          <label>End<input name="end" type="time" required defaultValue={endWall.time} /></label>
          <label>Role
            <select name="roleId" defaultValue={booking.job_role_id}>
              {(roles ?? []).map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
            </select>
          </label>
          <label>Venue
            <select name="venueId" defaultValue={booking.venue_id}>
              {(venues ?? []).map((venue) => <option key={venue.id} value={venue.id}>{venue.name}</option>)}
            </select>
          </label>
          <label>Headcount<input name="needed" type="number" min={1} max={50} required defaultValue={booking.workers_required} /></label>
          <div className="modalfoot wide2"><button className="primary" type="submit">Save changes</button></div>
        </form>
      )}
      {canChange && (
        <form action={cancelBooking} className="card form">
          <h3 className="wide2">Cancel this booking</h3>
          <p className="wide2">Open offers are withdrawn and assigned workers are taken off the shift. They see the reason in the app.</p>
          <input type="hidden" name="bookingId" value={booking.id} />
          <label className="wide2">Reason<input name="reason" required minLength={2} maxLength={240} /></label>
          <div className="modalfoot wide2"><button className="secondary" type="submit">Cancel booking</button></div>
        </form>
      )}
      {canChange && (
        <>
          <form action={copyBooking} className="card form">
            <h3 className="wide2">Copy this booking</h3>
            <p className="wide2">Makes one new unfilled booking with the same client, venue, role, rates and headcount.</p>
            <input type="hidden" name="bookingId" value={booking.id} />
            <label>Date<input name="date" type="date" required defaultValue={wall.date} /></label>
            <label>Start<input name="start" type="time" required defaultValue={wall.time} /></label>
            <label>End<input name="end" type="time" required defaultValue={endWall.time} /></label>
            <div className="modalfoot wide2"><button className="secondary" type="submit">Copy booking</button></div>
          </form>
          <form action={repeatBooking} className="card form">
            <h3 className="wide2">Repeat weekly</h3>
            <p className="wide2">Adds the same shift for the next few weeks. Weeks already in the past are skipped.</p>
            <input type="hidden" name="bookingId" value={booking.id} />
            <label>Weeks<input name="weeks" type="number" min={1} max={12} required defaultValue={4} /></label>
            <div className="modalfoot"><button className="secondary" type="submit">Repeat</button></div>
          </form>
        </>
      )}
      {canAssign && (
        <form action={offerSelected} className="card">
          <input type="hidden" name="bookingId" value={booking.id} />
          <h3>Offer to several workers</h3>
          <p>The first person to accept is booked. The other offers are withdrawn.</p>
          {(candidates ?? []).filter((candidate: { eligibility_status: string }) => candidate.eligibility_status === "eligible").length === 0 && <p>No eligible workers to offer.</p>}
          {(candidates ?? []).filter((candidate: { eligibility_status: string }) => candidate.eligibility_status === "eligible").map((candidate: { worker_id: number; display_name: string; distance_miles?: number | null }) => (
            <label className="matchrow" key={candidate.worker_id}>
              <input type="checkbox" name="workerId" value={candidate.worker_id} />
              <div className="grow"><b>{candidate.display_name}</b><span>{candidate.distance_miles == null ? "Distance unknown" : `${Number(candidate.distance_miles).toFixed(1)} miles`}</span></div>
            </label>
          ))}
          <div className="modalfoot"><button className="primary" type="submit">Offer selected</button></div>
        </form>
      )}
      {canAssign && (
        <form action={assignWorker} className="card">
          <input type="hidden" name="bookingId" value={booking.id} />
          <h3>Assign a worker</h3>
          <p>{"offer_mode" in booking && booking.offer_mode === "automatic" ? "Role-matched offers are being sent automatically. You can still assign an eligible worker directly." : "You can choose workers directly or send offers from this booking."} Right to work, in-date food hygiene and a covering availability window are required.</p>
          {(candidates ?? []).length === 0 && <p>No workers have been added yet.</p>}
          {(candidates ?? []).map((candidate: { worker_id: number; display_name: string; eligibility_status: string; eligibility_reason: string; distance_miles?: number | null }) => {
            const blocked = candidate.eligibility_status === "ineligible" || candidate.eligibility_status === "declined";
            const pill = candidate.eligibility_status === "eligible" ? "teal" : candidate.eligibility_status === "declined" ? "amber" : "red";
            return (
              <label className="matchrow" key={candidate.worker_id}>
                <input type="radio" name="workerId" value={candidate.worker_id} disabled={blocked} />
                <div className="grow">
                  <b>{candidate.display_name}</b>
                  <span>{candidate.eligibility_reason}{candidate.distance_miles == null ? "" : ` · ${Number(candidate.distance_miles).toFixed(1)} miles`}</span>
                </div>
                <span className={`pill ${pill}`}>{candidate.eligibility_status === "declined" ? "Declined" : candidate.eligibility_status}</span>
              </label>
            );
          })}
          <input type="hidden" name="hours" value="4" />
          <div className="modalfoot">
            <button className="secondary" formAction={offerWorker} type="submit">Send 4-hour offer</button>
            <button className="primary" formAction={assignWorker} type="submit">Assign now</button>
          </div>
        </form>
      )}
    </>
  );
}
