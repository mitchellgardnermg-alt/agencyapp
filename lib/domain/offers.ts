export const OFFER_EXPIRED = "This offer has expired";
export const OFFER_CLOSED = "This offer is no longer open";

export type OfferStatus = "pending" | "accepted" | "declined" | "expired" | "withdrawn";

export function respondToOffer(input: {
  status: OfferStatus;
  decision: "accept" | "decline";
  now: Date;
  expiresAt: Date;
}): { status: "accepted" | "declined" } | { error: string } {
  if (input.status !== "pending") return { error: OFFER_CLOSED };
  if (input.expiresAt.getTime() <= input.now.getTime()) return { error: OFFER_EXPIRED };
  return { status: input.decision === "accept" ? "accepted" : "declined" };
}
