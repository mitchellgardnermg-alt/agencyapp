import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session.user || session.membership?.role !== "worker" || !session.membership.worker_id) {
    return NextResponse.json({ error: "Worker sign-in required" }, { status: 401 });
  }
  const workerId = session.membership.worker_id;
  const agencyId = session.membership.agency_id;
  const [{ data: profile }, { data: worker }, { data: documents }, { data: timesheets }, { data: shifts }] = await Promise.all([
    session.supabase.from("profiles").select("full_name, email, phone").eq("id", session.user.id).maybeSingle(),
    session.supabase.from("workers").select("display_name, email, phone, employee_number, status, right_to_work_status, left_on").eq("id", workerId).maybeSingle(),
    session.supabase.from("worker_documents").select("document_type, status, expires_on, checked_on, created_at").eq("worker_id", workerId),
    session.supabase.from("timesheets").select("status, payable_minutes, pay_rate, worked_minutes, break_minutes").eq("worker_id", workerId),
    session.supabase.from("shift_offers").select("status, expires_at, offered_at").eq("worker_id", workerId),
  ]);
  await session.supabase.from("privacy_requests").insert({
    agency_id: agencyId,
    worker_id: workerId,
    requested_by: session.user.id,
    kind: "export",
    status: "open",
  });
  return NextResponse.json({
    exportedAt: new Date().toISOString(),
    profile,
    worker,
    documents: documents ?? [],
    timesheets: timesheets ?? [],
    offers: shifts ?? [],
  });
}
