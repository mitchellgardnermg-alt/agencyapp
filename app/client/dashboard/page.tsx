import Link from "next/link";
import { AssignedWorkers } from "@/components/assigned-workers";
import { withWorkerPhotos } from "@/lib/client-booking-photos";
import { friendlyError } from "@/lib/errors";
import { formatWhen, labelStatus } from "@/lib/format";
import { requireRole } from "@/lib/session";
import { clientBookingSchema } from "@/lib/workspace";
import { z } from "zod";

export default async function ClientHome() {
  const session = await requireRole(["client"]);
  const { data, error } = await session.supabase.rpc("get_client_bookings");
  const bookings = z.array(clientBookingSchema).safeParse(data ?? []);
  const now = new Date();
  const upcoming = (bookings.success ? bookings.data : []).filter((booking) => new Date(booking.endsAt) >= now).slice(0, 5);
  const rows = await Promise.all(upcoming.map(async (booking) => ({
    ...booking,
    workers: await withWorkerPhotos(session.supabase, booking.workers),
  })));
  return (
    <>
      {error && <p className="form-error">{friendlyError(error)}</p>}
      <div className="intro"><div><h2>Your cover</h2><p>Bookings placed by the agency, including shifts that are underway, and the people assigned to them.</p></div><Link className="secondary" href="/client/timesheets">Approve hours</Link></div>
      <div className="card">
        {rows.length === 0 && <p>No upcoming bookings. Request staff from the Bookings page when a venue needs cover.</p>}
        {rows.map((booking) => (
          <div className="clientrow" key={booking.id}>
            <div className="grow">
              <b>{booking.role} × {booking.needed}</b>
              <span>{booking.venue} · {formatWhen(booking.startsAt)}</span>
              <AssignedWorkers workers={booking.workers} />
            </div>
            <span className="pill">{labelStatus(booking.status)} · {booking.filled}/{booking.needed}</span>
          </div>
        ))}
      </div>
    </>
  );
}
