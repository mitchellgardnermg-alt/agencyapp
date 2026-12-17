"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { formatPounds, formatWhen } from "@/lib/format";

export type WorkerOffer = {
  id: number;
  status: string;
  expiresAt: string | null;
  client: string;
  venue: string;
  role: string;
  startsAt: string;
  endsAt: string;
  payRate: number;
};

export function OfferRealtimeRefresh({ workerId }: { workerId: number }) {
  const router = useRouter();

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`worker-offers-${workerId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "shift_offers", filter: `worker_id=eq.${workerId}` }, () => router.refresh())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [router, workerId]);

  return null;
}

export function LiveOfferInbox({ workerId, offers }: { workerId: number; offers: WorkerOffer[] }) {
  const pending = offers.filter((offer) => offer.status === "pending");
  return (
    <div className="card live-offers">
      <OfferRealtimeRefresh workerId={workerId} />
      <div className="cardhead">
        <div><h3>New shift offers</h3><p>Offers appear here as soon as a matching booking is created.</p></div>
        <Link className="secondary" href="/employee/offers">View all offers</Link>
      </div>
      {pending.length === 0 && <p>No open offers right now. This page will update automatically.</p>}
      {pending.slice(0, 3).map((offer) => (
        <div className="shift" key={offer.id}>
          <div className="grow">
            <b>{offer.client} · {offer.role}</b>
            <span>{offer.venue} · {formatWhen(offer.startsAt)} – {formatWhen(offer.endsAt)}</span>
          </div>
          <b>{formatPounds(offer.payRate)}/hr</b>
          <Link className="primary" href="/employee/offers">Review offer</Link>
        </div>
      ))}
    </div>
  );
}
