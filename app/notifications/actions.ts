"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { friendlyError } from "@/lib/errors";
import { notificationIdFromForm } from "@/lib/notifications-read";
import { requireRole } from "@/lib/session";

const ROLES = ["owner", "admin", "scheduler", "finance", "worker", "client"] as const;
const DESTINATIONS = ["/agency/notifications", "/employee/notifications", "/client/notifications"] as const;

export async function markNotificationsRead(formData: FormData) {
  const session = await requireRole(ROLES);
  const requested = String(formData.get("next") ?? "");
  const next = DESTINATIONS.includes(requested as (typeof DESTINATIONS)[number])
    ? requested
    : "/agency/notifications";
  const id = notificationIdFromForm(formData.get("id"));
  let query = session.supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", session.user.id)
    .is("read_at", null);
  if (id) query = query.eq("id", id);
  const { error } = await query.select("id");
  revalidatePath(next);
  if (error) redirect(`${next}?error=${encodeURIComponent(friendlyError(error))}`);
  redirect(`${next}?notice=${encodeURIComponent("Marked as read")}`);
}
