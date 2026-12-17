import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { friendlyError } from "@/lib/errors";

type ShiftBody = {
  action?: string;
  positionId?: number;
  latitude?: number | null;
  longitude?: number | null;
  locationConsent?: boolean;
  photoPath?: string | null;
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
    if (body.action === "clock_in") {
      const { data: membership } = await supabase.from("agency_memberships").select("agency_id").eq("user_id", user.id).eq("status", "active").limit(1).maybeSingle();
      const { data: agency } = membership
        ? await supabase.from("agencies").select("require_clock_photo").eq("id", membership.agency_id).maybeSingle()
        : { data: null };
      if (agency?.require_clock_photo && !body.photoPath) {
        return NextResponse.json({ error: "A clock-in photo is required" }, { status: 400 });
      }
    }
    const { data, error } = await supabase.rpc("clock_shift", {
      p_shift_position_id: Number(body.positionId),
      p_action: body.action,
      p_latitude: body.latitude ?? null,
      p_longitude: body.longitude ?? null,
      p_location_consent: Boolean(body.locationConsent),
    });
    if (error) return NextResponse.json({ error: friendlyError(error) }, { status: 400 });
    if (body.action === "clock_in" && body.photoPath) {
      const attached = await supabase.rpc("attach_clock_photo", {
        p_position_id: Number(body.positionId),
        p_path: body.photoPath,
      });
      if (attached.error) return NextResponse.json({ error: friendlyError(attached.error) }, { status: 400 });
    }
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
