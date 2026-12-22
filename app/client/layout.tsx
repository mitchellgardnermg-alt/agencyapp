import { PortalShell } from "@/components/portal-shell";
import { notificationCount } from "@/lib/notifications";
import { requireRole } from "@/lib/session";
import { must } from "@/lib/errors";
import { creatorTestSessionForUser } from "@/lib/platform/test-session";

export const dynamic = "force-dynamic";

export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  const session = await requireRole(["client"]);
  const [{ data: agency }, { data: profile }, { data: client }] = await Promise.all([
    must(session.supabase.from("agencies").select("name, display_name, brand_color, logo_path").eq("id", session.membership.agency_id).single()),
    must(session.supabase.from("profiles").select("full_name, email").eq("id", session.user.id).single()),
    must(session.supabase.from("clients").select("company_name").eq("id", session.membership.client_id ?? 0).maybeSingle()),
  ]);
  let logoUrl: string | null = null;
  if (agency?.logo_path) {
    const signed = await session.supabase.storage.from("agency-logos").createSignedUrl(agency.logo_path, 60 * 60);
    logoUrl = signed.data?.signedUrl ?? null;
  }
  return (
    <PortalShell
      portal="client"
      agencyName={agency?.display_name || agency?.name || "Agency"}
      personName={client?.company_name || profile?.full_name || profile?.email || "Client"}
      roleLabel="Client account"
      brandColor={agency?.brand_color}
      logoUrl={logoUrl}
      unreadCount={await notificationCount(session.supabase, session.user.id)}
      interactiveTest={Boolean(await creatorTestSessionForUser(session.user.id))}
    >
      {children}
    </PortalShell>
  );
}
