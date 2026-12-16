import { friendlyError } from "@/lib/errors";
import { deliverMessage, type OutboundMessage } from "@/lib/notify/deliver";
import { sendEmail, sendSms } from "@/lib/notify/providers";
import { createClient } from "@/lib/supabase/server";
import { z } from "zod";

type Supabase = Awaited<ReturnType<typeof createClient>>;

const noticeSchema = z.object({
  dedupeKey: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  subject: z.string(),
  body: z.string(),
});

export async function sendOnce(supabase: Supabase, agencyId: number, message: OutboundMessage) {
  let fromName = message.fromName;
  if (!fromName) {
    const { data: agency } = await supabase.from("agencies").select("email_from_name, display_name").eq("id", agencyId).maybeSingle();
    fromName = agency?.email_from_name || agency?.display_name || null;
  }
  const { data: existing } = await supabase.from("outbound_notices").select("channel").eq("agency_id", agencyId).eq("dedupe_key", message.dedupeKey);
  const sent = new Set((existing ?? []).map((row) => row.channel));
  const results = await deliverMessage(
    {
      ...message,
      fromName,
      email: sent.has("email") ? null : message.email,
      phone: sent.has("sms") ? null : message.phone,
    },
    sendEmail,
    sendSms,
  );
  for (const result of results) {
    if (result.delivery.status === "skipped") continue;
    await supabase.from("outbound_notices").insert({
      agency_id: agencyId,
      dedupe_key: result.dedupeKey,
      channel: result.channel,
      status: result.delivery.status,
      detail: result.delivery.detail,
    });
  }
  return results;
}

export async function dispatchOperationalNotices(supabase: Supabase, agencyId: number) {
  const { data, error } = await supabase.rpc("list_operational_notices");
  if (error) return friendlyError(error);
  const notices = z.array(noticeSchema).safeParse(data ?? []);
  if (!notices.success) return "Notices could not be read";
  for (const notice of notices.data) {
    await sendOnce(supabase, agencyId, notice);
  }
  return null;
}
