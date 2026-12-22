import { formatPounds, formatWhen, labelStatus } from "@/lib/format";
import { clientBookings, openClientFrame } from "@/lib/platform/preview";

export const dynamic = "force-dynamic";

export default async function ClientPreviewBookings({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const frame = await openClientFrame(id);
  if (frame.status !== "ok") return null;
  const rows = await clientBookings(frame.client.id);
  return (
    <>
      <div className="intro"><div><h2>Bookings</h2><p>Charge rates are what your venue is billed per hour after the break is removed.</p></div></div>
      <div className="card">
        {rows.length === 0 && <p>No bookings yet.</p>}
        {rows.map((booking) => (
          <div className="clientrow" key={booking.id}>
            <div className="grow">
              <b>{booking.role} · {booking.venue}</b>
              <span>{formatWhen(booking.startsAt, frame.client.timeZone)} – {formatWhen(booking.endsAt, frame.client.timeZone)} · {booking.workers.join(", ") || "Nobody assigned yet"}</span>
            </div>
            <strong>{formatPounds(booking.chargeRate)}/hr</strong>
            <span className="pill">{labelStatus(booking.status)}</span>
          </div>
        ))}
      </div>
    </>
  );
}
