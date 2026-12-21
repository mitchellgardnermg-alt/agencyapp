import { NextResponse } from "next/server";
import { friendlyError, missingDatabaseChange, must } from "@/lib/errors";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

async function workerSession() {
  const session = await getSession();
  if (!session.user || session.membership?.role !== "worker" || !session.membership.worker_id) return null;
  return session;
}

async function exportPayload(session: NonNullable<Awaited<ReturnType<typeof workerSession>>>) {
  const workerId = session.membership!.worker_id!;
  const fullWorker = await session.supabase.from("workers").select("display_name, email, phone, employee_number, status, right_to_work_status, left_on, address, emergency_contact, preferred_locations, max_travel_miles, date_of_birth").eq("id", workerId).maybeSingle();
  const workerQuery = fullWorker.error && missingDatabaseChange(fullWorker.error)
    ? session.supabase.from("workers").select("display_name, email, phone, employee_number, status, right_to_work_status, left_on, address, emergency_contact, preferred_locations, max_travel_miles").eq("id", workerId).maybeSingle()
    : Promise.resolve(fullWorker);
  const [{ data: profile }, { data: worker }, { data: documents }, { data: timesheets }, { data: shifts }] = await Promise.all([
    must(session.supabase.from("profiles").select("full_name, email, phone").eq("id", session.user!.id).maybeSingle()),
    must(workerQuery),
    must(session.supabase.from("worker_documents").select("document_type, status, expires_on, checked_on, created_at").eq("worker_id", workerId)),
    must(session.supabase.from("timesheets").select("status, payable_minutes, pay_rate, worked_minutes, break_minutes").eq("worker_id", workerId)),
    must(session.supabase.from("shift_offers").select("status, expires_at, offered_at").eq("worker_id", workerId)),
  ]);
  return {
    exportedAt: new Date().toISOString(),
    profile,
    worker,
    documents: documents ?? [],
    timesheets: timesheets ?? [],
    offers: shifts ?? [],
  };
}

export async function GET() {
  const session = await workerSession();
  if (!session) return NextResponse.json({ error: "Worker sign-in required" }, { status: 401 });
  return NextResponse.json(await exportPayload(session));
}

export async function POST() {
  const session = await workerSession();
  if (!session) return NextResponse.json({ error: "Worker sign-in required" }, { status: 401 });
  const workerId = session.membership!.worker_id!;
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data: existing } = await must(
    session.supabase.from("privacy_requests").select("id").eq("worker_id", workerId).eq("kind", "export").gte("created_at", since).limit(1),
  );
  if (!existing || existing.length === 0) {
    const { error } = await session.supabase.from("privacy_requests").insert({
      agency_id: session.membership!.agency_id,
      worker_id: workerId,
      requested_by: session.user!.id,
      kind: "export",
      status: "open",
    });
    if (error) throw new Error(friendlyError(error));
  }
  const payload = await exportPayload(session);
  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="shiftpilot-data.json"',
    },
  });
}
