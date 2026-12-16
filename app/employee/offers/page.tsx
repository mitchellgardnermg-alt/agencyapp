import { respondToOffer } from "@/app/employee/actions";
import { Flash } from "@/components/flash";
import { friendlyError } from "@/lib/errors";
import { formatPounds, formatWhen, labelStatus } from "@/lib/format";
import { requireRole } from "@/lib/session";
import { z } from "zod";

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

export default async function OffersPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(["worker"]);
  const { data, error } = await session.supabase.rpc("get_my_shift_offers");
  const offers = z.array(offerSchema).safeParse(data ?? []);

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      {error && <p className="form-error">{friendlyError(error)}</p>}
      {!offers.success && <p className="form-error">Offers could not be read.</p>}
      <div className="intro">
        <div>
          <h2>Offers</h2>
          <p>Accept before the timer runs out. If you decline, or the offer expires, it goes to the next eligible person.</p>
        </div>
      </div>
      <div className="card">
        {(offers.success ? offers.data : []).length === 0 && <p>No recent offers.</p>}
        {(offers.success ? offers.data : []).map((offer) => (
          <div className="approve" key={offer.id}>
            <div className="grow">
              <b>{offer.client} · {offer.role}</b>
              <span>{offer.venue} · {formatWhen(offer.startsAt)} – {formatWhen(offer.endsAt)} · {formatPounds(offer.payRate)}/hr</span>
            </div>
            {offer.status === "pending" ? (
              <form action={respondToOffer} className="approve-actions">
                <input type="hidden" name="offerId" value={offer.id} />
                <button className="secondary" name="decision" value="decline" type="submit">Decline</button>
                <button className="primary" name="decision" value="accept" type="submit">Accept</button>
              </form>
            ) : <span className="pill">{labelStatus(offer.status)}</span>}
            {offer.status === "pending" && offer.expiresAt && <span>Expires {formatWhen(offer.expiresAt)}</span>}
          </div>
        ))}
      </div>
    </>
  );
}
