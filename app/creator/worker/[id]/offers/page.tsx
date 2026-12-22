import { formatPounds, formatWhen, labelStatus } from "@/lib/format";
import { openWorkerFrame, workerOffers } from "@/lib/platform/preview";

export const dynamic = "force-dynamic";

export default async function WorkerPreviewOffers({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const frame = await openWorkerFrame(id);
  if (frame.status !== "ok") return null;
  const offers = await workerOffers(frame.worker.id);
  return (
    <>
      <div className="intro"><div><h2>Offers</h2><p>Accept before the timer runs out. If you decline, or the offer expires, it goes to the next eligible person.</p></div></div>
      <div className="card">
        {offers.length === 0 && <p>No recent offers.</p>}
        {offers.map((offer) => (
          <div className="approve" key={offer.id}>
            <div className="grow">
              <b>{offer.client} · {offer.role}</b>
              <span>{offer.venue} · {formatWhen(offer.startsAt, frame.worker.timeZone)} – {formatWhen(offer.endsAt, frame.worker.timeZone)} · {formatPounds(offer.payRate)}/hr</span>
            </div>
            <span className="pill">{labelStatus(offer.status)}</span>
            {offer.status === "pending" && offer.expiresAt && <span>Expires {formatWhen(offer.expiresAt, frame.worker.timeZone)}</span>}
          </div>
        ))}
      </div>
    </>
  );
}
