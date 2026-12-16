import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { friendlyError } from "@/lib/errors";

type ShiftBody = {
  action?: string;
  positionId?: number;
  latitude?: number | null;
  longitude?: number | null;
  locationConsent?: boolean;
  timesheetId?: number;
  reason?: string | null;
};

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const { data, error } = await supabase.rpc("get_shift_workspace");
  if (error) return NextResponse.json({ error: friendlyError(error) }, { status: 400 });
  return NextResponse.json({ workspace: data });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as ShiftBody;
  if (body.action === "clock_in" || body.action === "clock_out") {
    const { data, error } = await supabase.rpc("clock_shift", {
      p_shift_position_id: Number(body.positionId),
      p_action: body.action,
      p_latitude: body.latitude ?? null,
      p_longitude: body.longitude ?? null,
      p_location_consent: Boolean(body.locationConsent),
    });
    if (error) return NextResponse.json({ error: friendlyError(error) }, { status: 400 });
    return NextResponse.json({ ok: true, result: data });
  }
  if (body.action === "approve_timesheet" || body.action === "dispute_timesheet") {
    const { data, error } = await supabase.rpc("review_timesheet", {
      p_timesheet_id: Number(body.timesheetId),
      p_decision: body.action === "approve_timesheet" ? "approve" : "dispute",
      p_reason: body.reason ?? null,
    });
    if (error) return NextResponse.json({ error: friendlyError(error) }, { status: 400 });
    return NextResponse.json({ ok: true, status: data });
  }
  return NextResponse.json({ error: "Unsupported shift action" }, { status: 400 });
}
