import { PortalShell } from "@/components/portal-shell";
import { signedAvatarUrl } from "@/lib/avatars";
import { notificationCount } from "@/lib/notifications";
import { requireRole } from "@/lib/session";
import { must } from "@/lib/errors";
import { creatorTestSessionForUser } from "@/lib/platform/test-session";

export const dynamic = "force-dynamic";

export default async function EmployeeLayout({ children }: { children: React.ReactNode }) {
  const session = await requireRole(["worker"]);
  const [{ data: agency }, { data: profile }] = await Promise.all([
    must(session.supabase.from("agencies").select("name, display_name, brand_color, logo_path").eq("id", session.membership.agency_id).single()),
    must(session.supabase.from("profiles").select("full_name, email, avatar_path").eq("id", session.user.id).single()),
  ]);
  let logoUrl: string | null = null;
  if (agency?.logo_path) {
    const signed = await session.supabase.storage.from("agency-logos").createSignedUrl(agency.logo_path, 60 * 60);
    logoUrl = signed.data?.signedUrl ?? null;
  }
  return (
    <PortalShell
      portal="employee"
      agencyName={agency?.display_name || agency?.name || "Agency"}
      personName={profile?.full_name || profile?.email || "Worker"}
      roleLabel="Worker account"
      brandColor={agency?.brand_color}
      logoUrl={logoUrl}
      personPhotoUrl={await signedAvatarUrl(session.supabase, profile?.avatar_path)}
      unreadCount={await notificationCount(session.supabase, session.user.id)}
      interactiveTest={Boolean(await creatorTestSessionForUser(session.user.id))}
    >
      {children}
    </PortalShell>
  );
}
