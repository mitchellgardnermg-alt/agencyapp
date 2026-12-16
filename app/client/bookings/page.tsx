import { friendlyError } from "@/lib/errors";
import { formatPounds, formatWhen, labelStatus } from "@/lib/format";
import { requireRole } from "@/lib/session";
import { clientBookingSchema } from "@/lib/workspace";
import { z } from "zod";

export default async function ClientBookingsPage() {
  const session = await requireRole(["client"]);
  const { data, error } = await session.supabase.rpc("get_client_bookings");
  const bookings = z.array(clientBookingSchema).safeParse(data ?? []);
  const rows = bookings.success ? bookings.data : [];
  return (
    <>
      {error && <p className="form-error">{friendlyError(error)}</p>}
      {!bookings.success && <p className="form-error">Bookings could not be read.</p>}
      <div className="intro"><div><h2>Bookings</h2><p>Charge rates are what your venue is billed per hour after the break is removed.</p></div></div>
      <div className="card">
        {rows.length === 0 && <p>No bookings yet.</p>}
        {rows.map((booking) => (
          <div className="clientrow" key={booking.id}>
            <div className="grow">
              <b>{booking.role} · {booking.venue}</b>
              <span>{formatWhen(booking.startsAt)} – {formatWhen(booking.endsAt)} · {booking.workers.join(", ") || "Nobody assigned yet"}</span>
            </div>
            <strong>{formatPounds(booking.chargeRate)}/hr</strong>
            <span className="pill">{labelStatus(booking.status)}</span>
          </div>
        ))}
      </div>
    </>
  );
}
