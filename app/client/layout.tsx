import { PortalShell } from "@/components/portal-shell";
import { requireRole } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  const session = await requireRole(["client"]);
  const [{ data: agency }, { data: profile }, { data: client }] = await Promise.all([
    session.supabase.from("agencies").select("name").eq("id", session.membership.agency_id).single(),
    session.supabase.from("profiles").select("full_name, email").eq("id", session.user.id).single(),
    session.supabase.from("clients").select("company_name").eq("id", session.membership.client_id ?? 0).maybeSingle(),
  ]);
  return (
    <PortalShell
      portal="client"
      agencyName={agency?.name ?? "Agency"}
      personName={client?.company_name || profile?.full_name || profile?.email || "Client"}
      roleLabel="Client account"
    >
      {children}
    </PortalShell>
  );
}
