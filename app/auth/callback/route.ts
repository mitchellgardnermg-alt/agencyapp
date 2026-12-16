import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { homeForRole, pathAllowedForRole, safeNextPath } from "@/lib/paths";
import { friendlyError } from "@/lib/errors";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const requested = safeNextPath(url.searchParams.get("next"), "");
  const supabase = await createClient();
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return NextResponse.redirect(new URL(`/auth/login?error=${encodeURIComponent(friendlyError(error))}`, url.origin));
    }
  }
  await supabase.rpc("accept_my_invites");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/auth/login", url.origin));
  if (requested.startsWith("/auth/reset-password")) {
    return NextResponse.redirect(new URL(requested, url.origin));
  }
  const { data: membership } = await supabase
    .from("agency_memberships")
    .select("role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  const home = homeForRole(membership?.role);
  const destination = requested && pathAllowedForRole(requested, membership?.role) ? requested : home;
  return NextResponse.redirect(new URL(destination, url.origin));
}
