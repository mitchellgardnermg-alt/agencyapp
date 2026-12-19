import { Flash } from "@/components/flash";
import { PrintButton } from "@/components/print-button";
import { addDays, zonedToday, zonedWallTimeToUtc } from "@/lib/dates";
import { formatDate, formatTime } from "@/lib/format";
import { one } from "@/lib/rows";
import { requireRole, STAFF_ROLES } from "@/lib/session";
import { must } from "@/lib/errors";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; date?: string; venue?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(STAFF_ROLES);
  const [{ data: agency }, { data: venues }] = await Promise.all([
    must(session.supabase.from("agencies").select("display_name, name, timezone").eq("id", session.membership.agency_id).single()),
    must(session.supabase.from("venues").select("id, name, clients(company_name)").eq("agency_id", session.membership.agency_id).order("name")),
  ]);
  const timeZone = agency?.timezone || "Europe/London";
  const date = params.date && DAY.test(params.date) ? params.date : zonedToday(timeZone);
  const venueId = Number(params.venue || venues?.[0]?.id || 0);
  const venue = (venues ?? []).find((item) => item.id === venueId);
  const start = zonedWallTimeToUtc(date, "00:00", timeZone);
  const end = zonedWallTimeToUtc(addDays(date, 1), "00:00", timeZone);
  const { data: bookings } = venueId
    ? await must(session.supabase
      .from("bookings")
      .select("id, starts_at, ends_at, job_roles(name), shift_positions(status, workers!shift_positions_assigned_worker_id_fkey(display_name))")
      .eq("agency_id", session.membership.agency_id)
      .eq("venue_id", venueId)
      .gte("starts_at", start.toISOString())
      .lt("starts_at", end.toISOString())
      .neq("status", "cancelled")
      .order("starts_at"))
    : { data: [] };

  const rows = (bookings ?? []).flatMap((booking) =>
    (booking.shift_positions ?? [])
      .filter((position) => position.status === "assigned" || position.status === "completed")
      .map((position) => ({
        id: `${booking.id}-${one(position.workers)?.display_name ?? "open"}`,
        name: one(position.workers)?.display_name ?? "Unnamed",
        role: one(booking.job_roles)?.name ?? "Role",
        start: formatTime(booking.starts_at, timeZone),
        end: formatTime(booking.ends_at, timeZone),
      })),
  );

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="intro print-hide">
        <div>
          <h2>Daily register</h2>
          <p>A sign-in sheet for one venue. Print it and take it to the shift.</p>
        </div>
      </div>
      <form className="card form print-hide" method="get">
        <label>Date<input name="date" type="date" defaultValue={date} required /></label>
        <label>Venue
          <select name="venue" defaultValue={venueId || ""}>
            {(venues ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <div className="modalfoot"><button className="secondary" type="submit">Show sheet</button><PrintButton /></div>
      </form>
      <div className="card register-sheet">
        <h3>{agency?.display_name || agency?.name}</h3>
        <p>{venue?.name ?? "No venue"} · {one(venue?.clients)?.company_name ?? ""} · {formatDate(date)} · {timeZone}</p>
        <table>
          <thead><tr><th>Name</th><th>Role</th><th>Start</th><th>End</th><th>Time in</th><th>Signature</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6}>Nobody is assigned at this venue on this day.</td></tr>}
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.name}</td>
                <td>{row.role}</td>
                <td>{row.start}</td>
                <td>{row.end}</td>
                <td></td>
                <td></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
