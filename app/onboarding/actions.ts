"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function createAgency(formData:FormData){
  const supabase=await createClient();
  const agencyName=String(formData.get("agencyName")??"").trim();
  const {error}=await supabase.rpc("bootstrap_agency",{agency_name:agencyName});
  if(error) redirect(`/onboarding?error=${encodeURIComponent(error.message)}`);
  const {error:seedError}=await supabase.rpc("seed_demo_agency");
  if(seedError) redirect(`/onboarding?error=${encodeURIComponent(seedError.message)}`);
  redirect("/agency/dashboard");
}
