"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/site";
import { friendlyError } from "@/lib/errors";

export async function requestReset(formData: FormData) {
  const supabase = await createClient();
  const email = String(formData.get("email") ?? "").trim();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${siteUrl()}/auth/callback?next=/auth/reset-password`,
  });
  if (error) redirect(`/auth/forgot-password?error=${encodeURIComponent(friendlyError(error))}`);
  redirect("/auth/forgot-password?notice=If that email is registered, a reset link is on its way.");
}
