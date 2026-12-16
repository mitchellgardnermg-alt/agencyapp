"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { homeForRole, pathAllowedForRole, safeNextPath } from "@/lib/paths";
import { friendlyError } from "@/lib/errors";

export async function login(formData: FormData) {
  const supabase = await createClient();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const rawNext = String(formData.get("next") ?? "");
  const requested = rawNext ? safeNextPath(rawNext, "") : "";
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    const next = requested ? `&next=${encodeURIComponent(requested)}` : "";
    redirect(`/auth/login?error=${encodeURIComponent(friendlyError(error))}${next}`);
  }
  await supabase.rpc("accept_my_invites");
  const { data: { user } } = await supabase.auth.getUser();
  const { data: membership } = await supabase
    .from("agency_memberships")
    .select("role")
    .eq("user_id", user?.id ?? "")
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  const home = homeForRole(membership?.role);
  redirect(requested && pathAllowedForRole(requested, membership?.role) ? requested : home);
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/auth/login");
}
