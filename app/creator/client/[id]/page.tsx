import { formatWhen, labelStatus } from "@/lib/format";
import { clientBookings, openClientFrame } from "@/lib/platform/preview";

export const dynamic = "force-dynamic";

export default async function ClientPreviewHome({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const frame = await openClientFrame(id);
  if (frame.status !== "ok") return null;
  const bookings = await clientBookings(frame.client.id);
  const upcoming = bookings.filter((booking) => new Date(booking.startsAt) >= new Date()).slice(0, 5);
  return (
    <>
      <div className="intro"><div><h2>Your cover</h2><p>Bookings placed by the agency, and the people assigned to them.</p></div></div>
      <div className="card">
        {upcoming.length === 0 && <p>No upcoming bookings.</p>}
        {upcoming.map((booking) => (
          <div className="clientrow" key={booking.id}>
            <div className="grow"><b>{booking.role} × {booking.needed}</b><span>{booking.venue} · {formatWhen(booking.startsAt, frame.client.timeZone)} · {booking.workers.join(", ") || "Unfilled"}</span></div>
            <span className="pill">{labelStatus(booking.status)} · {booking.filled}/{booking.needed}</span>
          </div>
        ))}
      </div>
    </>
  );
}
