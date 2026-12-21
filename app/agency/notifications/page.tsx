import { NotificationList, type NotificationRow } from "@/components/notification-list";
import { requireRole, STAFF_ROLES } from "@/lib/session";
import { friendlyError } from "@/lib/errors";

export default async function AgencyNotificationsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const session = await requireRole(STAFF_ROLES);
  const [{ data, error }, { data: agency }] = await Promise.all([
    session.supabase.from("notifications").select("id, title, body, action_url, read_at, created_at").eq("user_id", session.user.id).order("created_at", { ascending: false }).limit(50),
    session.supabase.from("agencies").select("timezone").eq("id", session.membership.agency_id).maybeSingle(),
  ]);
  if (error) return <p className="form-error">{friendlyError(error)}</p>;
  return <NotificationList rows={(data ?? []) as NotificationRow[]} timeZone={agency?.timezone || "Europe/London"} next="/agency/notifications" error={params.error} notice={params.notice} />;
}
