import Link from "next/link";
import { addDays, zonedToday, zonedWallTimeToUtc } from "@/lib/dates";
import { documentExpiryState } from "@/lib/domain/assignment";
import { isStillToFill } from "@/lib/domain/open-cover";
import { documentLabel } from "@/lib/domain/qualifications";
import { formatDate, formatWhen, labelStatus } from "@/lib/format";
import { one } from "@/lib/rows";
import { recordNoShow } from "@/app/agency/actions";
import { loadMissedCheckIns } from "@/lib/agency/missed-checkins";
import { loadNoShowsToRecord } from "@/lib/agency/no-shows";
import { dispatchOperationalNotices } from "@/lib/notify/dispatch";
import { requireRole, SCHEDULER_ROLES, STAFF_ROLES } from "@/lib/session";
import { must } from "@/lib/errors";

export default async function DashboardPage() {
  const session = await requireRole(STAFF_ROLES);
  const agencyId = session.membership.agency_id;
  const now = new Date();
  const { data: agency } = await must(session.supabase.from("agencies").select("timezone").eq("id", agencyId).single());
  const timeZone = agency?.timezone || "Europe/London";
  const today = zonedToday(timeZone, now);
  const start = zonedWallTimeToUtc(today, "00:00", timeZone).toISOString();
  const end = zonedWallTimeToUtc(addDays(today, 1), "00:00", timeZone).toISOString();
  const [todayBookings, openPositions, clockedIn, waiting, expiring, upcoming, missed, noShows] = await Promise.all([
    must(session.supabase.from("bookings").select("id", { count: "exact", head: true }).eq("agency_id", agencyId).lt("starts_at", end).gt("ends_at", start).neq("status", "cancelled")),
    must(session.supabase.from("shift_positions").select("status, bookings(ends_at, status)").eq("agency_id", agencyId).in("status", ["open", "offered"])),
    must(session.supabase.from("attendance_records").select("id", { count: "exact", head: true }).eq("agency_id", agencyId).eq("status", "clocked_in")),
    must(session.supabase.from("timesheets").select("id", { count: "exact", head: true }).eq("agency_id", agencyId).in("status", ["worker_submitted", "client_approved", "client_disputed"])),
    must(session.supabase.from("worker_documents").select("id, document_type, expires_on, workers(display_name)").eq("agency_id", agencyId).eq("status", "verified").not("expires_on", "is", null).lte("expires_on", addDays(today, 30)).order("expires_on")),
    must(session.supabase.from("bookings").select("id, starts_at, ends_at, status, workers_required, clients(company_name), venues(name), job_roles(name), shift_positions(status)").eq("agency_id", agencyId).gte("ends_at", now.toISOString()).neq("status", "cancelled").order("starts_at").limit(6)),
    loadMissedCheckIns(session.supabase, agencyId, now),
    loadNoShowsToRecord(session.supabase, agencyId, now),
  ]);

  const noticeError = await dispatchOperationalNotices(session.supabase, agencyId).catch(() => "Notices could not be sent");
  const stillToFill = (openPositions.data ?? []).filter((row) => {
    const booking = one(row.bookings);
    return isStillToFill({
      positionStatus: row.status,
      bookingStatus: booking?.status,
      endsAt: booking?.ends_at,
    }, now);
  }).length;

  const metrics = [
    { label: "Shifts today", value: String(todayBookings.count ?? 0), note: `Overlapping today in ${timeZone}` },
    { label: "Open positions", value: String(stillToFill), note: "Still to fill on shifts that have not ended" },
    { label: "On shift now", value: String(clockedIn.count ?? 0), note: "Clocked in" },
    { label: "Hours to review", value: String(waiting.count ?? 0), note: "Submitted, disputed or ready to lock" },
  ];

  return (
    <>
      {noticeError && <p className="form-error">{noticeError}</p>}
      <div className="intro">
        <div>
          <h2>Today</h2>
          <p>Live counts from this agency. Empty means nothing is booked yet.</p>
        </div>
        <div>
          <Link className="secondary" href="/agency/people">Add worker</Link>
          <Link className="primary" href="/agency/bookings">Create booking</Link>
        </div>
      </div>
      <div className="metrics">
        {metrics.map((metric) => <div className="metric" key={metric.label}><span>{metric.label}</span><b>{metric.value}</b><small>{metric.note}</small></div>)}
      </div>
      {missed.length > 0 && (
        <div className="card missed">
          <div className="cardhead"><div><h3>Missed check-in</h3><p>Assigned workers who have not clocked in 15 minutes after the start, until the shift ends</p></div></div>
          {missed.map((row) => (
            <div className="alert" key={row.positionId}>
              <div className="grow">
                <b><Link href={`/agency/bookings/${row.bookingId}#position-${row.positionId}`}>{row.workerName}</Link></b>
                <span>{row.clientName} · {row.venueName} · {formatWhen(row.startsAt, timeZone)}</span>
              </div>
              <span className="pill red">Not clocked in</span>
            </div>
          ))}
        </div>
      )}
      {noShows.length > 0 && (
        <div className="card missed">
          <div className="cardhead"><div><h3>No-shows to record</h3><p>Ended shifts where the assigned worker never clocked in</p></div></div>
          {noShows.map((row) => (
            <div className="alert" key={row.positionId}>
              <div className="grow">
                <b><Link href={`/agency/bookings/${row.bookingId}#position-${row.positionId}`}>{row.workerName}</Link></b>
                <span>{row.clientName} · {row.venueName} · {formatWhen(row.startsAt, timeZone)}</span>
              </div>
              {(SCHEDULER_ROLES as readonly string[]).includes(session.membership.role) ? (
                <form action={recordNoShow}>
                  <input type="hidden" name="positionId" value={row.positionId} />
                  <input type="hidden" name="bookingId" value={row.bookingId} />
                  <button className="rowbtn" type="submit">Record no-show</button>
                </form>
              ) : (
                <span className="pill red">No clock-in</span>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="twocol">
        <div className="card">
          <div className="cardhead"><div><h3>Upcoming bookings</h3><p>Shifts that have not finished and are not cancelled</p></div><Link href="/agency/bookings">View all</Link></div>
          {(upcoming.data ?? []).length === 0 && <p>No upcoming bookings.</p>}
          {(upcoming.data ?? []).map((booking) => {
            const positions = booking.shift_positions ?? [];
            const filled = positions.filter((position) => position.status === "assigned" || position.status === "completed").length;
            return (
              <div className="shift" key={booking.id}>
                <div className="grow">
                  <b><Link href={`/agency/bookings/${booking.id}`}>{one(booking.clients)?.company_name} · {one(booking.venues)?.name}</Link></b>
                  <span>{one(booking.job_roles)?.name} · {formatWhen(booking.starts_at, timeZone)}</span>
                </div>
                <div className="cover"><b>{filled}/{booking.workers_required}</b><small>filled</small></div>
                <span className="pill">{labelStatus(booking.status)}</span>
              </div>
            );
          })}
        </div>
        <div className="card">
          <div className="cardhead"><div><h3>Documents expiring</h3><p>Verified documents inside 30 days</p></div><Link href="/agency/compliance">Compliance</Link></div>
          {(expiring.data ?? []).length === 0 && <p>Nothing expires in the next 30 days.</p>}
          {(expiring.data ?? []).map((document) => (
            <div className="alert" key={document.id}>
              <div className="grow">
                <b>{one(document.workers)?.display_name ?? "Worker"}</b>
                <span>{documentLabel(document.document_type)} · {formatDate(document.expires_on)}</span>
              </div>
              <span className={`pill ${documentExpiryState(document.expires_on, today) === "expired" ? "red" : "amber"}`}>
                {documentExpiryState(document.expires_on, today) === "expired" ? "Expired" : "Due soon"}
              </span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

