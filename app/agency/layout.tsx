import { PortalShell } from "@/components/portal-shell";
import { STAFF_ROLES, requireRole } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function AgencyLayout({ children }: { children: React.ReactNode }) {
  const session = await requireRole(STAFF_ROLES);
  const [{ data: agency }, { data: profile }] = await Promise.all([
    session.supabase.from("agencies").select("name").eq("id", session.membership.agency_id).single(),
    session.supabase.from("profiles").select("full_name, email").eq("id", session.user.id).single(),
  ]);
  return (
    <PortalShell
      portal="agency"
      agencyName={agency?.name ?? "Agency"}
      personName={profile?.full_name || profile?.email || "Staff"}
      roleLabel={`${session.membership.role} account`}
    >
      {children}
    </PortalShell>
  );
}
