import Link from "next/link";
import { approveRequest, createBooking, declineRequest } from "@/app/agency/actions";
import { BookingForm } from "@/components/booking-form";
import { Flash } from "@/components/flash";
import { formatPounds, formatWhen, labelStatus } from "@/lib/format";
import { one } from "@/lib/rows";
import { requireRole, SCHEDULER_ROLES, STAFF_ROLES } from "@/lib/session";
import { must } from "@/lib/errors";

export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(STAFF_ROLES);
  const agencyId = session.membership.agency_id;
  const canCreate = (SCHEDULER_ROLES as readonly string[]).includes(session.membership.role);
  const [bookings, clients, venues, roles, requests, agency] = await Promise.all([
    must(session.supabase.from("bookings").select("id, starts_at, ends_at, status, workers_required, pay_rate, charge_rate, clients(company_name), venues(name), job_roles(name), shift_positions(status)").eq("agency_id", agencyId).order("starts_at", { ascending: false }).limit(50)),
    must(session.supabase.from("clients").select("id, company_name").eq("agency_id", agencyId).eq("status", "active").order("company_name")),
    must(session.supabase.from("venues").select("id, client_id, name").eq("agency_id", agencyId).order("name")),
    must(session.supabase.from("job_roles").select("id, name, default_pay_rate, default_charge_rate").eq("agency_id", agencyId).eq("active", true).order("name")),
    canCreate
      ? must(session.supabase.from("booking_requests").select("id, starts_at, ends_at, workers_required, notes, clients(company_name), venues(name), job_roles(name, default_pay_rate, default_charge_rate)").eq("agency_id", agencyId).eq("status", "pending").order("starts_at"))
      : Promise.resolve({ data: [] as never[] }),
    must(session.supabase.from("agencies").select("timezone").eq("id", agencyId).single()),
  ]);
  const timeZone = agency.data?.timezone || "Europe/London";
  return (
    <>
      <Flash error={canCreate ? undefined : params.error} notice={params.notice} />
      <div className="intro"><div><h2>Bookings</h2><p>Each booking opens one position per worker. Pay on the booking is the default; an assigned worker keeps their own role rate. Times use {timeZone}.</p></div></div>
      {canCreate && (requests.data ?? []).length > 0 && (
        <div className="card">
          <h3>Client requests</h3>
          {(requests.data ?? []).map((request) => (
            <div className="clientrow" key={request.id}>
              <div className="grow">
                <b>{one(request.clients)?.company_name} · {one(request.venues)?.name}</b>
                <span>{one(request.job_roles)?.name} · {formatWhen(request.starts_at, timeZone)} · {request.workers_required} workers{request.notes ? ` · ${request.notes}` : ""}</span>
              </div>
              <form action={approveRequest} className="form">
                <input type="hidden" name="requestId" value={request.id} />
                <label>Pay £/hr<input name="payRate" type="number" min={0} step="0.25" required defaultValue={one(request.job_roles)?.default_pay_rate ?? 12.5} /></label>
                <label>Charge £/hr<input name="chargeRate" type="number" min={0} step="0.25" required defaultValue={one(request.job_roles)?.default_charge_rate ?? 18.5} /></label>
                <button className="primary" type="submit">Approve</button>
              </form>
              <form action={declineRequest} className="form">
                <input type="hidden" name="requestId" value={request.id} />
                <label>Reason<input name="reason" required minLength={2} maxLength={240} /></label>
                <button className="secondary" type="submit">Decline</button>
              </form>
            </div>
          ))}
        </div>
      )}
      {canCreate && <BookingForm action={createBooking} clients={clients.data ?? []} venues={venues.data ?? []} roles={roles.data ?? []} error={params.error} />}
      <div className="card table desktop-bookings">
        <table>
          <thead><tr><th>When</th><th>Client</th><th>Role</th><th>Cover</th><th>Charge</th><th>Status</th></tr></thead>
          <tbody>
            {(bookings.data ?? []).length === 0 && <tr><td colSpan={6}><b>No bookings yet</b><span>Create one when a venue asks for staff.</span></td></tr>}
            {(bookings.data ?? []).map((booking) => {
              const filled = (booking.shift_positions ?? []).filter((position) => position.status === "assigned" || position.status === "completed").length;
              return (
                <tr key={booking.id}>
                  <td><Link href={`/agency/bookings/${booking.id}`}><b>{formatWhen(booking.starts_at, timeZone)}</b></Link><span>{formatWhen(booking.ends_at, timeZone)}</span></td>
                  <td><b>{one(booking.clients)?.company_name}</b><span>{one(booking.venues)?.name}</span></td>
                  <td><b>{one(booking.job_roles)?.name}</b></td>
                  <td><b>{filled}/{booking.workers_required}</b></td>
                  <td><b>{formatPounds(Number(booking.charge_rate))}/hr</b><span>{formatPounds(Number(booking.pay_rate))} default pay</span></td>
                  <td><span className="pill">{labelStatus(booking.status)}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="bookingcards">
        {(bookings.data ?? []).length === 0 && <div className="card"><p>No bookings yet. Create one when a venue asks for staff.</p></div>}
        {(bookings.data ?? []).map((booking) => {
          const filled = (booking.shift_positions ?? []).filter((position) => position.status === "assigned" || position.status === "completed").length;
          return (
            <Link className="card bookingcard" href={`/agency/bookings/${booking.id}`} key={booking.id}>
              <b>{one(booking.clients)?.company_name} · {one(booking.job_roles)?.name}</b>
              <span>{one(booking.venues)?.name} · {formatWhen(booking.starts_at, timeZone)}</span>
              <span>{filled}/{booking.workers_required} filled · {formatPounds(Number(booking.charge_rate))}/hr</span>
              <span className="pill">{labelStatus(booking.status)}</span>
            </Link>
          );
        })}
      </div>
    </>
  );
}
