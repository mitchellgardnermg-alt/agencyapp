import { NextResponse } from "next/server";
import { z } from "zod";
import { cronAuthorized } from "@/lib/billing/cron";
import { deliverMessage } from "@/lib/notify/deliver";
import { sendEmail, sendSms } from "@/lib/notify/providers";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

const noticeSchema = z.object({
  agencyId: z.number(),
  fromName: z.string().nullable(),
  dedupeKey: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  subject: z.string(),
  body: z.string(),
});

const resultSchema = z.object({
  changed: z.number(),
  notices: z.array(noticeSchema),
});

export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }
  let admin;
  try {
    admin = createServiceClient();
  } catch {
    return NextResponse.json({ error: "Service role is not configured" }, { status: 500 });
  }
  const { data, error } = await admin.rpc("run_scheduled_maintenance");
  if (error) return NextResponse.json({ error: "Maintenance failed" }, { status: 500 });
  const parsed = resultSchema.safeParse(data);
  if (!parsed.success) return NextResponse.json({ error: "Maintenance result could not be read" }, { status: 500 });

  for (const notice of parsed.data.notices) {
    const results = await deliverMessage(notice, (input) => sendEmail({ ...input, fromName: notice.fromName }), sendSms);
    for (const result of results) {
      if (result.delivery.status === "skipped") continue;
      await admin.from("outbound_notices").insert({
        agency_id: notice.agencyId,
        dedupe_key: result.dedupeKey,
        channel: result.channel,
        status: result.delivery.status,
        detail: result.delivery.detail,
      });
    }
  }

  return NextResponse.json({ changed: parsed.data.changed, notices: parsed.data.notices.length });
}
