import Link from "next/link";
import { Flash } from "@/components/flash";
import { addDays, mondayOf, zonedToday, zonedWallTimeToUtc } from "@/lib/dates";
import { formatDate, formatTime } from "@/lib/format";
import { clashIds, staffingLabel, type RotaShift } from "@/lib/rota";
import { one } from "@/lib/rows";
import { requireRole, STAFF_ROLES } from "@/lib/session";
import { must } from "@/lib/errors";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export default async function RotaPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; week?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(STAFF_ROLES);
  const { data: agency } = await must(session.supabase.from("agencies").select("timezone").eq("id", session.membership.agency_id).single());
  const timeZone = agency?.timezone || "Europe/London";
  const monday = mondayOf(params.week && DAY.test(params.week) ? params.week : zonedToday(timeZone));
  const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  const start = zonedWallTimeToUtc(monday, "00:00", timeZone);
  const end = zonedWallTimeToUtc(addDays(monday, 7), "00:00", timeZone);
  const { data: bookings } = await must(session.supabase
    .from("bookings")
    .select("id, starts_at, ends_at, status, workers_required, clients(company_name), venues(name), job_roles(name), shift_positions(status, assigned_worker_id, workers!shift_positions_assigned_worker_id_fkey(display_name))")
    .eq("agency_id", session.membership.agency_id)
    .lt("starts_at", end.toISOString())
    .gt("ends_at", start.toISOString())
    .neq("status", "cancelled")
    .order("starts_at"));

  const shifts: (RotaShift & { client: string; venue: string; role: string; people: string[]; day: string })[] = (bookings ?? []).map((booking) => {
    const positions = booking.shift_positions ?? [];
    const people = positions
      .filter((position) => position.status === "assigned" || position.status === "completed")
      .map((position) => one(position.workers)?.display_name)
      .filter((name): name is string => Boolean(name));
    const workerIds = positions
      .filter((position) => (position.status === "assigned" || position.status === "completed") && position.assigned_worker_id)
      .map((position) => position.assigned_worker_id as number);
    const startDay = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(booking.starts_at));
    const day = startDay < monday ? monday : startDay;
    return {
      id: booking.id,
      startsAt: booking.starts_at,
      endsAt: booking.ends_at,
      needed: booking.workers_required,
      filled: people.length,
      workerIds,
      client: one(booking.clients)?.company_name ?? "Client",
      venue: one(booking.venues)?.name ?? "Venue",
      role: one(booking.job_roles)?.name ?? "Role",
      people,
      day,
    };
  });
  const clashes = clashIds(shifts);

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="intro">
        <div>
          <h2>Rota</h2>
          <p>{formatDate(monday)} – {formatDate(days[6])} · {timeZone}. A clash means the same worker is on two shifts that overlap.</p>
        </div>
        <div className="tools">
          <Link className="secondary" href={`/agency/rota?week=${addDays(monday, -7)}`}>Previous week</Link>
          <Link className="secondary" href="/agency/rota">This week</Link>
          <Link className="secondary" href={`/agency/rota?week=${addDays(monday, 7)}`}>Next week</Link>
          <Link className="secondary" href="/agency/register">Daily register</Link>
        </div>
      </div>
      <div className="rota">
        {days.map((day) => {
          const rows = shifts.filter((shift) => shift.day === day);
          return (
            <section className="rotaday" key={day}>
              <h3>{formatDate(day)}</h3>
              {rows.length === 0 && <p>No shifts</p>}
              {rows.map((shift) => {
                const label = staffingLabel(shift);
                return (
                  <Link className="rotashift" href={`/agency/bookings/${shift.id}`} key={shift.id}>
                    <b>{formatTime(shift.startsAt, timeZone)}–{formatTime(shift.endsAt, timeZone)} · {shift.role}</b>
                    <span>{shift.client} · {shift.venue}</span>
                    <span className={`pill ${label === "Filled" ? "teal" : label === "Part-filled" ? "amber" : "red"}`}>{label} · {shift.filled}/{shift.needed}</span>
                    <span>{shift.people.length ? shift.people.join(", ") : "Nobody assigned"}</span>
                    {clashes.has(shift.id) && <span className="clash">Clash</span>}
                  </Link>
                );
              })}
            </section>
          );
        })}
      </div>
    </>
  );
}
