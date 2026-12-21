import { isMissedCheckIn } from "@/lib/domain/missed-checkin";
import { one } from "@/lib/rows";
import { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type MissedCheckIn = {
  positionId: number;
  bookingId: number;
  workerName: string;
  clientName: string;
  venueName: string;
  startsAt: string;
  endsAt: string;
};

export async function loadMissedCheckIns(supabase: Supabase, agencyId: number, now = new Date()): Promise<MissedCheckIn[]> {
  await supabase.rpc("sync_missed_checkin_alerts");
  const { data } = await supabase
    .from("shift_positions")
    .select("id, booking_id, status, assigned_worker_id, workers!shift_positions_assigned_worker_id_fkey(display_name), bookings(starts_at, ends_at, status, clients(company_name), venues(name)), attendance_records(clocked_in_at)")
    .eq("agency_id", agencyId)
    .eq("status", "assigned");

  return (data ?? []).flatMap((row) => {
    const booking = one(row.bookings);
    const attendance = one(row.attendance_records);
    if (!booking || !isMissedCheckIn({
      startsAt: booking.starts_at,
      endsAt: booking.ends_at,
      positionStatus: row.status,
      clockedInAt: attendance?.clocked_in_at ?? null,
      bookingStatus: booking.status,
    }, now)) return [];
    return [{
      positionId: Number(row.id),
      bookingId: Number(row.booking_id),
      workerName: one(row.workers)?.display_name ?? "Worker",
      clientName: one(booking.clients)?.company_name ?? "Client",
      venueName: one(booking.venues)?.name ?? "Venue",
      startsAt: booking.starts_at,
      endsAt: booking.ends_at,
    }];
  });
}
