import { requestBooking } from "@/app/client/actions";
import { AssignedWorkers } from "@/components/assigned-workers";
import { Flash } from "@/components/flash";
import { loadAgencyTimeZone } from "@/lib/agency-timezone";
import { withWorkerPhotos } from "@/lib/client-booking-photos";
import { friendlyError, must } from "@/lib/errors";
import { formatPounds, formatWhen, labelStatus } from "@/lib/format";
import { one } from "@/lib/rows";
import { requireRole } from "@/lib/session";
import { clientBookingSchema } from "@/lib/workspace";
import { z } from "zod";

export default async function ClientBookingsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(["client"]);
  const [{ data, error }, { data: venues }, { data: roles }, { data: requests }, timeZone] = await Promise.all([
    session.supabase.rpc("get_client_bookings"),
    must(session.supabase.from("venues").select("id, name").eq("agency_id", session.membership.agency_id).order("name")),
    must(session.supabase.from("job_roles").select("id, name").eq("agency_id", session.membership.agency_id).eq("active", true).order("name")),
    must(session.supabase.from("booking_requests").select("id, status, starts_at, decline_reason, venues(name), job_roles(name)").eq("agency_id", session.membership.agency_id).order("created_at", { ascending: false }).limit(20)),
    loadAgencyTimeZone(session.supabase, session.membership.agency_id),
  ]);
  const bookings = z.array(clientBookingSchema).safeParse(data ?? []);
  const rows = bookings.success ? bookings.data : [];
  const withPhotos = await Promise.all(rows.map(async (booking) => ({
    ...booking,
    workers: await withWorkerPhotos(session.supabase, booking.workers),
  })));
  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      {error && <p className="form-error">{friendlyError(error)}</p>}
      {!bookings.success && <p className="form-error">Bookings could not be read.</p>}
      <div className="intro"><div><h2>Bookings</h2><p>Charge rates are what your venue is billed per hour after the break is removed. A request stays here until the agency approves or declines it. Times use {timeZone}.</p></div></div>
      <form action={requestBooking} className="card form">
        <h3 className="wide2">Request staff</h3>
        {(venues ?? []).length === 0 && <p className="wide2">No venue is linked to this account yet.</p>}
        <label>Venue
          <select name="venueId" required defaultValue="">
            <option value="" disabled>Choose a venue</option>
            {(venues ?? []).map((venue) => <option key={venue.id} value={venue.id}>{venue.name}</option>)}
          </select>
        </label>
        <label>Role
          <select name="roleId" required defaultValue="">
            <option value="" disabled>Choose a role</option>
            {(roles ?? []).map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
          </select>
        </label>
        <label>Workers<input name="needed" type="number" min={1} max={50} defaultValue={1} required /></label>
        <label>Date<input name="date" type="date" required /></label>
        <label>Start<input name="start" type="time" required defaultValue="17:00" /></label>
        <label>End<input name="end" type="time" required defaultValue="23:00" /></label>
        <label>Unpaid break (minutes)<input name="breakMinutes" type="number" min={0} max={180} defaultValue={30} required /></label>
        <label className="wide2">Note<textarea name="notes" maxLength={500} /></label>
        <div className="modalfoot wide2"><button className="primary" type="submit" disabled={(venues ?? []).length === 0}>Send request</button></div>
      </form>
      {(requests ?? []).length > 0 && (
        <div className="card">
          <h3>Requests</h3>
          {(requests ?? []).map((request) => (
            <div className="clientrow" key={request.id}>
              <div className="grow">
                <b>{one(request.job_roles)?.name} · {one(request.venues)?.name}</b>
                <span>{formatWhen(request.starts_at, timeZone)}{request.decline_reason ? ` · ${request.decline_reason}` : ""}</span>
              </div>
              <span className="pill">{labelStatus(request.status)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="card">
        {withPhotos.length === 0 && <p>No bookings yet.</p>}
        {withPhotos.map((booking) => (
          <div className="clientrow coverrow" key={booking.id}>
            <div className="grow">
              <b>{booking.role} · {booking.venue}</b>
              <span>{formatWhen(booking.startsAt, timeZone)} – {formatWhen(booking.endsAt, timeZone)}</span>
              <AssignedWorkers workers={booking.workers} startsAt={booking.startsAt} endsAt={booking.endsAt} />
            </div>
            <strong>{formatPounds(booking.chargeRate)}/hr</strong>
            <span className="pill">{labelStatus(booking.status)}</span>
          </div>
        ))}
      </div>
    </>
  );
}
