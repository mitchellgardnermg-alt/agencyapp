import { PortalShell } from "@/components/portal-shell";
import { agencyAccess } from "@/lib/domain/plans";
import { notificationCount } from "@/lib/notifications";
import { isPlatformAdmin } from "@/lib/platform/creator";
import { STAFF_ROLES, requireRole } from "@/lib/session";
import { must } from "@/lib/errors";

export const dynamic = "force-dynamic";

export default async function AgencyLayout({ children }: { children: React.ReactNode }) {
  const session = await requireRole(STAFF_ROLES);
  const [{ data: agency }, { data: profile }] = await Promise.all([
    must(session.supabase.from("agencies").select("name, display_name, brand_color, logo_path, billing_status, billing_plan, trial_ends_at, billing_alert").eq("id", session.membership.agency_id).single()),
    must(session.supabase.from("profiles").select("full_name, email").eq("id", session.user.id).single()),
  ]);
  let logoUrl: string | null = null;
  if (agency?.logo_path) {
    const signed = await session.supabase.storage.from("agency-logos").createSignedUrl(agency.logo_path, 60 * 60);
    logoUrl = signed.data?.signedUrl ?? null;
  }
  const access = agencyAccess({ status: agency?.billing_status, plan: agency?.billing_plan, trialEndsAt: agency?.trial_ends_at });
  return (
    <PortalShell
      portal="agency"
      role={session.membership.role}
      agencyName={agency?.display_name || agency?.name || "Agency"}
      personName={profile?.full_name || profile?.email || "Staff"}
      roleLabel={`${session.membership.role} account`}
      brandColor={agency?.brand_color}
      logoUrl={logoUrl}
      readOnly={access.mode === "readonly"}
      billingAlert={agency?.billing_alert}
      creatorHref={isPlatformAdmin(session.user.email) ? "/creator" : undefined}
      unreadCount={await notificationCount(session.supabase, session.user.id)}
    >
      {children}
    </PortalShell>
  );
}
