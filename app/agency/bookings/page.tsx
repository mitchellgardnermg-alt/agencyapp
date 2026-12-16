import Link from "next/link";
import { createBooking } from "@/app/agency/actions";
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
  const [bookings, clients, venues, roles] = await Promise.all([
    must(session.supabase.from("bookings").select("id, starts_at, ends_at, status, workers_required, pay_rate, charge_rate, clients(company_name), venues(name), job_roles(name), shift_positions(status)").eq("agency_id", agencyId).order("starts_at", { ascending: false }).limit(50)),
    must(session.supabase.from("clients").select("id, company_name").eq("agency_id", agencyId).eq("status", "active").order("company_name")),
    must(session.supabase.from("venues").select("id, client_id, name").eq("agency_id", agencyId).order("name")),
    must(session.supabase.from("job_roles").select("id, name").eq("agency_id", agencyId).eq("active", true).order("name")),
  ]);
  const canCreate = (SCHEDULER_ROLES as readonly string[]).includes(session.membership.role);

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      <div className="intro"><div><h2>Bookings</h2><p>Each booking opens one position per worker. Pay on the booking is the default; an assigned worker keeps their own role rate.</p></div></div>
      {canCreate && <BookingForm action={createBooking} clients={clients.data ?? []} venues={venues.data ?? []} roles={roles.data ?? []} />}
      <div className="card table">
        <table>
          <thead><tr><th>When</th><th>Client</th><th>Role</th><th>Cover</th><th>Charge</th><th>Status</th></tr></thead>
          <tbody>
            {(bookings.data ?? []).length === 0 && <tr><td colSpan={6}><b>No bookings yet</b><span>Create one when a venue asks for staff.</span></td></tr>}
            {(bookings.data ?? []).map((booking) => {
              const filled = (booking.shift_positions ?? []).filter((position) => position.status === "assigned" || position.status === "completed").length;
              return (
                <tr key={booking.id}>
                  <td><Link href={`/agency/bookings/${booking.id}`}><b>{formatWhen(booking.starts_at)}</b></Link><span>{formatWhen(booking.ends_at)}</span></td>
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
    </>
  );
}
