import { applyToBooking, respondToOffer } from "@/app/employee/actions";
import { Flash } from "@/components/flash";
import { loadAgencyTimeZone } from "@/lib/agency-timezone";
import { friendlyError } from "@/lib/errors";
import { formatPounds, formatWhen, labelStatus } from "@/lib/format";
import { requireRole } from "@/lib/session";
import { z } from "zod";
import { OfferRealtimeRefresh } from "@/components/live-offer-inbox";

const offerSchema = z.object({
  id: z.number(),
  status: z.string(),
  expiresAt: z.string().nullable(),
  client: z.string(),
  venue: z.string(),
  role: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  payRate: z.coerce.number(),
});

const openShiftSchema = z.object({
  bookingId: z.coerce.number(),
  client: z.string(),
  venue: z.string(),
  role: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  payRate: z.coerce.number(),
  openPlaces: z.coerce.number(),
  applicationStatus: z.string().nullable().optional(),
});

export default async function OffersPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(["worker"]);
  const [{ data, error }, { data: openData, error: openError }, timeZone] = await Promise.all([
    session.supabase.rpc("get_my_shift_offers"),
    session.supabase.rpc("list_open_shifts_for_worker"),
    loadAgencyTimeZone(session.supabase, session.membership.agency_id),
  ]);
  const offers = z.array(offerSchema).safeParse(data ?? []);
  const openShifts = z.array(openShiftSchema).safeParse(openData ?? []);

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      {session.membership.worker_id && <OfferRealtimeRefresh workerId={session.membership.worker_id} />}
      {error && <p className="form-error">{friendlyError(error)}</p>}
      {openError && <p className="form-error">{friendlyError(openError)}</p>}
      {!offers.success && <p className="form-error">Offers could not be read.</p>}
      {!openShifts.success && <p className="form-error">Open shifts could not be read.</p>}
      <div className="intro">
        <div>
          <h2>Offers</h2>
          <p>Accept an offer before the timer runs out, or apply for an open shift you are eligible for. The agency can accept or decline an application. Times use {timeZone}.</p>
        </div>
      </div>
      <div className="card">
        <h3>Open shifts</h3>
        <p>You only see shifts that match your role, availability and diary, and that still have a free place.</p>
        {(openShifts.success ? openShifts.data : []).length === 0 && <p>No open shifts you can apply for.</p>}
        {(openShifts.success ? openShifts.data : []).map((shift) => (
          <div className="approve" key={shift.bookingId}>
            <div className="grow">
              <b>{shift.client} · {shift.role}</b>
              <span>{shift.venue} · {formatWhen(shift.startsAt, timeZone)} – {formatWhen(shift.endsAt, timeZone)} · {formatPounds(shift.payRate)}/hr · {shift.openPlaces} open</span>
            </div>
            {shift.applicationStatus === "pending" ? (
              <span className="pill">Applied</span>
            ) : (
              <form action={applyToBooking}>
                <input type="hidden" name="bookingId" value={shift.bookingId} />
                <button className="primary" type="submit">Apply</button>
              </form>
            )}
          </div>
        ))}
      </div>
      <div className="card">
        <h3>Shift offers</h3>
        {(offers.success ? offers.data : []).length === 0 && <p>No recent offers.</p>}
        {(offers.success ? offers.data : []).map((offer) => (
          <div className="approve" key={offer.id}>
            <div className="grow">
              <b>{offer.client} · {offer.role}</b>
              <span>{offer.venue} · {formatWhen(offer.startsAt, timeZone)} – {formatWhen(offer.endsAt, timeZone)} · {formatPounds(offer.payRate)}/hr</span>
            </div>
            {offer.status === "pending" ? (
              <form action={respondToOffer} className="approve-actions">
                <input type="hidden" name="offerId" value={offer.id} />
                <button className="secondary" name="decision" value="decline" type="submit">Decline</button>
                <button className="primary" name="decision" value="accept" type="submit">Accept</button>
              </form>
            ) : <span className="pill">{labelStatus(offer.status)}</span>}
            {offer.status === "pending" && offer.expiresAt && <span>Expires {formatWhen(offer.expiresAt, timeZone)}</span>}
          </div>
        ))}
      </div>
    </>
  );
}
