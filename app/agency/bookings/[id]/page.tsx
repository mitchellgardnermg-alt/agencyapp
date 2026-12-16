import Link from "next/link";
import { notFound } from "next/navigation";
import { assignWorker, offerWorker } from "@/app/agency/actions";
import { Flash } from "@/components/flash";
import { formatPounds, formatWhen, labelStatus } from "@/lib/format";
import { one } from "@/lib/rows";
import { requireRole, SCHEDULER_ROLES, STAFF_ROLES } from "@/lib/session";

export default async function BookingDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params;
  const query = await searchParams;
  const bookingId = Number(id);
  const session = await requireRole(STAFF_ROLES);
  const { data: booking, error: bookingError } = await session.supabase.from("bookings").select("id, starts_at, ends_at, status, workers_required, pay_rate, charge_rate, break_minutes, uniform_requirements, clients(company_name), venues(name), job_roles(name), shift_positions(id, status, position_number, pay_rate, workers!shift_positions_assigned_worker_id_fkey(display_name))").eq("id", bookingId).eq("agency_id", session.membership.agency_id).maybeSingle();
  if (bookingError) throw new Error(bookingError.message);
  if (!booking) notFound();
  const canAssign = (SCHEDULER_ROLES as readonly string[]).includes(session.membership.role) && ["unfilled", "partially_filled"].includes(booking.status);
  const { data: candidates, error } = canAssign
    ? await session.supabase.rpc("get_assignment_candidates", { p_booking_id: bookingId })
    : { data: [], error: null };

  return (
    <>
      <Flash error={query.error ?? error?.message} notice={query.notice} />
      <div className="intro">
        <div>
          <h2>{one(booking.clients)?.company_name}</h2>
          <p>{one(booking.venues)?.name} · {one(booking.job_roles)?.name} · {formatWhen(booking.starts_at)} – {formatWhen(booking.ends_at)}</p>
        </div>
        <Link className="secondary" href="/agency/bookings">All bookings</Link>
      </div>
      <div className="metrics">
        <div className="metric"><span>Status</span><b>{labelStatus(booking.status)}</b><small>{booking.break_minutes} min unpaid break</small></div>
        <div className="metric"><span>Default pay</span><b>{formatPounds(Number(booking.pay_rate))}</b><small>Used only if the worker has no role rate</small></div>
        <div className="metric"><span>Charge</span><b>{formatPounds(Number(booking.charge_rate))}</b><small>Per hour billed to the client</small></div>
      </div>
      <div className="card">
        <h3>Positions</h3>
        {(booking.shift_positions ?? []).sort((a, b) => a.position_number - b.position_number).map((position) => (
          <div className="clientrow" key={position.id}>
            <div className="grow"><b>Position {position.position_number}</b><span>{one(position.workers)?.display_name ?? "Unfilled"}{position.pay_rate ? ` · ${formatPounds(Number(position.pay_rate))}/hr` : ""}</span></div>
            <span className="pill">{labelStatus(position.status)}</span>
          </div>
        ))}
        {booking.uniform_requirements && <p>{booking.uniform_requirements}</p>}
      </div>
      {canAssign && (
        <form action={assignWorker} className="card">
          <input type="hidden" name="bookingId" value={booking.id} />
          <h3>Assign a worker</h3>
          <p>Right to work, in-date food hygiene and a covering availability window are required. An offer expires after four hours, then the next eligible person is offered the shift.</p>
          {(candidates ?? []).length === 0 && <p>No workers have been added yet.</p>}
          {(candidates ?? []).map((candidate: { worker_id: number; display_name: string; eligibility_status: string; eligibility_reason: string }) => (
            <label className="matchrow" key={candidate.worker_id}>
              <input type="radio" name="workerId" value={candidate.worker_id} disabled={candidate.eligibility_status === "ineligible"} />
              <div className="grow">
                <b>{candidate.display_name}</b>
                <span>{candidate.eligibility_reason}</span>
              </div>
              <span className={`pill ${candidate.eligibility_status === "eligible" ? "teal" : candidate.eligibility_status === "warning" ? "amber" : "red"}`}>{candidate.eligibility_status}</span>
            </label>
          ))}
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
