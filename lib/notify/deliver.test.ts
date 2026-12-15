import { describe, expect, it } from "vitest";
import { deliverMessage } from "./deliver";

describe("notices", () => {
  it("sends email and SMS for one notice", async () => {
    const sent: string[] = [];
    const results = await deliverMessage(
      { dedupeKey: "offer:1", email: "sam@example.com", phone: "+447700900123", subject: "Shift offer", body: "River Kitchen tomorrow" },
      async (input) => {
        sent.push(input.to);
        return { status: "sent", detail: null };
      },
      async (input) => {
        sent.push(input.to);
        return { status: "sent", detail: null };
      },
    );
    expect(sent).toEqual(["sam@example.com", "+447700900123"]);
    expect(results.map((result) => result.channel)).toEqual(["email", "sms"]);
  });

  it("keeps a skipped provider from looking like a failure", async () => {
    const results = await deliverMessage(
      { dedupeKey: "late-clock:4", email: "sam@example.com", phone: null, subject: "Late", body: "Please clock in" },
      async () => ({ status: "skipped", detail: "Email is not configured" }),
      async () => ({ status: "skipped", detail: null }),
    );
    expect(results[0]?.delivery.status).toBe("skipped");
  });
});
