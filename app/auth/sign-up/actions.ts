"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { friendlyError } from "@/lib/errors";

export async function signUp(formData: FormData) {
  const supabase = await createClient();
  const fullName = String(formData.get("fullName") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (password.length < 8) redirect("/auth/sign-up?error=Use at least 8 characters");
  const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: fullName } } });
  if (error) redirect(`/auth/sign-up?error=${encodeURIComponent(friendlyError(error))}`);
  if (!data.session) {
    redirect("/auth/login?notice=Check your email to confirm the account, then sign in to name your agency.");
  }
  redirect("/onboarding");
}
