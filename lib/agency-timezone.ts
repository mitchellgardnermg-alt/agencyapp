import { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export async function loadAgencyTimeZone(supabase: Supabase, agencyId: number): Promise<string> {
  const { data } = await supabase.from("agencies").select("timezone").eq("id", agencyId).maybeSingle();
  return data?.timezone || "Europe/London";
}
