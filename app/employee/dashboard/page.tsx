import { ClockPanel } from "@/components/clock-panel";
import { Flash } from "@/components/flash";
import { formatPounds } from "@/lib/format";
import { actionableShift } from "@/lib/domain/actionable-shift";
import { loadAgencyTimeZone } from "@/lib/agency-timezone";
import { requireRole } from "@/lib/session";
import { loadWorkspace } from "@/lib/workspace";
import { LiveOfferInbox, type WorkerOffer } from "@/components/live-offer-inbox";
import { z } from "zod";

const offerSchema = z.object({
  id: z.number(), status: z.string(), expiresAt: z.string().nullable(), client: z.string(), venue: z.string(),
  role: z.string(), startsAt: z.string(), endsAt: z.string(), payRate: z.coerce.number(),
});

export default async function EmployeeHome({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(["worker"]);
  const [{ workspace, error }, { data: agency }, timeZone, offerResult] = await Promise.all([
    loadWorkspace(session.supabase),
    session.supabase.from("agencies").select("require_clock_photo").eq("id", session.membership.agency_id).maybeSingle(),
    loadAgencyTimeZone(session.supabase, session.membership.agency_id),
    session.supabase.rpc("get_my_shift_offers"),
  ]);
  const shifts = workspace?.shifts ?? [];
  const next = actionableShift(shifts, new Date()) ?? null;
  const parsedOffers = z.array(offerSchema).safeParse(offerResult.data ?? []);
  const workerId = session.membership.worker_id;

  return (
    <>
      <Flash error={params.error} notice={params.notice} />
      {error && <p className="form-error">{error}</p>}
      {offerResult.error && <p className="form-error">Offers could not be loaded.</p>}
      {workerId && <LiveOfferInbox workerId={workerId} offers={(parsedOffers.success ? parsedOffers.data : []) as WorkerOffer[]} />}
      <div className="intro"><div><h2>Your next shift</h2><p>Clock in when you arrive. Clock out when you leave. The break on the booking is deducted before the client sees the hours.</p></div></div>
      <ClockPanel shift={next} requirePhoto={Boolean(agency?.require_clock_photo)} agencyId={session.membership.agency_id} timeZone={timeZone} />
      {next && <p>Estimated pay uses your rate of {formatPounds(next.payRate)} per hour, before the unpaid break.</p>}
    </>
  );
}
