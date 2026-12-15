import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { homeForRole } from "@/lib/paths";

export type Membership = {
  agency_id: number;
  role: string;
  worker_id: number | null;
  client_id: number | null;
};

export async function getSession() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { supabase, user: null, membership: null as Membership | null };
  const { data } = await supabase
    .from("agency_memberships")
    .select("agency_id, role, worker_id, client_id")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  return { supabase, user, membership: (data as Membership | null) ?? null };
}

export async function requireUser() {
  const session = await getSession();
  if (!session.user) redirect("/auth/login");
  return { ...session, user: session.user };
}

export async function requireMembership() {
  const session = await requireUser();
  if (!session.membership) redirect("/onboarding");
  return { ...session, membership: session.membership };
}

export async function requireRole(roles: readonly string[]) {
  const session = await requireMembership();
  if (!roles.includes(session.membership.role)) redirect(homeForRole(session.membership.role));
  return session;
}

export const STAFF_ROLES = ["owner", "admin", "scheduler", "finance"] as const;
export const SCHEDULER_ROLES = ["owner", "admin", "scheduler"] as const;
export const ADMIN_ROLES = ["owner", "admin"] as const;
