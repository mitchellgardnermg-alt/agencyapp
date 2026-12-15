import type { Delivery } from "@/lib/notify/deliver";

export function formatFromAddress(fromName: string | null | undefined): string | null {
  const from = process.env.RESEND_FROM;
  if (!from) return null;
  const match = from.match(/<([^>]+)>/);
  const email = (match?.[1] ?? from).trim();
  if (!email.includes("@")) return null;
  const fallback = from.replace(/<[^>]+>/, "").trim();
  const name = (fromName?.trim() || fallback || "ShiftPilot").replace(/[<>"]/g, "");
  return `${name} <${email}>`;
}

export async function sendEmail(input: { to: string; subject: string; text: string; fromName?: string | null }): Promise<Delivery> {
  const key = process.env.RESEND_API_KEY;
  const from = formatFromAddress(input.fromName);
  if (!key || !from) return { status: "skipped", detail: "Email is not configured" };
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [input.to], subject: input.subject, text: input.text }),
  });
  if (!response.ok) return { status: "failed", detail: `Email was not sent (${response.status})` };
  return { status: "sent", detail: null };
}

export async function sendSms(input: { to: string; body: string }): Promise<Delivery> {
  const provider = process.env.SMS_PROVIDER ?? "none";
  if (provider === "none" || provider === "") return { status: "skipped", detail: null };
  if (provider !== "twilio") return { status: "failed", detail: "SMS provider is not supported" };
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM;
  if (!sid || !token || !from) return { status: "skipped", detail: "SMS is not configured" };
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ To: input.to, From: from, Body: input.body }),
  });
  if (!response.ok) return { status: "failed", detail: `SMS was not sent (${response.status})` };
  return { status: "sent", detail: null };
}
