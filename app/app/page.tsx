import { redirect } from "next/navigation";
import { homeForRole } from "@/lib/paths";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function AppEntry() {
  const session = await requireUser();
  redirect(homeForRole(session.membership?.role));
}
