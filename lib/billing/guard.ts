import { redirect } from "next/navigation";
import { agencyAccess, overSeatLimit, overWorkerLimit } from "@/lib/domain/plans";
import { STAFF_ROLES, type Membership } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export type AppSession = {
  supabase: Awaited<ReturnType<typeof createClient>>;
  membership: Membership;
};

const AGENCY_FIELDS = "name, display_name, brand_color, logo_path, email_from_name, billing_status, billing_plan, trial_ends_at, billing_alert, current_period_end";

export async function readAgencyAccess(session: AppSession) {
  const { data, error } = await session.supabase
    .from("agencies")
    .select(AGENCY_FIELDS)
    .eq("id", session.membership.agency_id)
    .single();
  if (error || !data) redirect("/agency/settings?error=Agency%20billing%20could%20not%20be%20read");
  return {
    agency: data,
    access: agencyAccess({
      status: data.billing_status,
      plan: data.billing_plan,
      trialEndsAt: data.trial_ends_at,
    }),
  };
}

export async function requireWritable(session: AppSession, path: string) {
  const loaded = await readAgencyAccess(session);
  const plan = loaded.access.plan;
  if (loaded.access.mode !== "full" || !plan) {
    redirect(`${path}?error=${encodeURIComponent(loaded.access.reason)}`);
  }
  return { ...loaded, access: { ...loaded.access, plan } };
}

export async function requireWorkerCapacity(session: AppSession, path: string) {
  const loaded = await requireWritable(session, path);
  const { count } = await session.supabase
    .from("workers")
    .select("id", { count: "exact", head: true })
    .eq("agency_id", session.membership.agency_id)
    .eq("status", "active");
  if ((count ?? 0) >= loaded.access.limits.activeWorkers) {
    redirect(`${path}?error=${encodeURIComponent(overWorkerLimit(loaded.access.plan.name, loaded.access.limits.activeWorkers))}`);
  }
  return loaded;
}

export async function requireSeatCapacity(session: AppSession, path: string) {
  const loaded = await requireWritable(session, path);
  const [{ count: members }, { count: pending }] = await Promise.all([
    session.supabase
      .from("agency_memberships")
      .select("id", { count: "exact", head: true })
      .eq("agency_id", session.membership.agency_id)
      .eq("status", "active")
      .in("role", [...STAFF_ROLES]),
    session.supabase
      .from("invites")
      .select("id", { count: "exact", head: true })
      .eq("agency_id", session.membership.agency_id)
      .eq("status", "pending")
      .in("role", ["admin", "scheduler", "finance"]),
  ]);
  if ((members ?? 0) + (pending ?? 0) >= loaded.access.limits.recruiterSeats) {
    redirect(`${path}?error=${encodeURIComponent(overSeatLimit(loaded.access.plan.name, loaded.access.limits.recruiterSeats))}`);
  }
  return loaded;
}
