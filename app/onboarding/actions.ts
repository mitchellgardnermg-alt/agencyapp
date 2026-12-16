"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { friendlyError } from "@/lib/errors";

export async function createAgency(formData: FormData) {
  const supabase = await createClient();
  const agencyName = String(formData.get("agencyName") ?? "").trim();
  const { error } = await supabase.rpc("bootstrap_agency", { agency_name: agencyName });
  if (error) redirect(`/onboarding?error=${encodeURIComponent(friendlyError(error))}`);
  redirect("/agency/dashboard");
}
