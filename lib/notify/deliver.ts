export type Delivery = { status: "sent" | "skipped" | "failed"; detail: string | null };

export type OutboundMessage = {
  dedupeKey: string;
  email: string | null;
  phone: string | null;
  subject: string;
  body: string;
};

export async function deliverMessage(
  message: OutboundMessage,
  sendEmail: (input: { to: string; subject: string; text: string }) => Promise<Delivery>,
  sendSms: (input: { to: string; body: string }) => Promise<Delivery>,
): Promise<{ channel: "email" | "sms"; dedupeKey: string; delivery: Delivery }[]> {
  const results: { channel: "email" | "sms"; dedupeKey: string; delivery: Delivery }[] = [];
  if (message.email) {
    results.push({
      channel: "email",
      dedupeKey: message.dedupeKey,
      delivery: await sendEmail({ to: message.email, subject: message.subject, text: message.body }),
    });
  }
  if (message.phone) {
    results.push({
      channel: "sms",
      dedupeKey: message.dedupeKey,
      delivery: await sendSms({ to: message.phone, body: `${message.subject}. ${message.body}` }),
    });
  }
  return results;
}
