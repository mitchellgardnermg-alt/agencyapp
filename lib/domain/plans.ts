export const TRIAL_DAYS = 14;

export const PLANS = {
  starter: { id: "starter", name: "Starter", pricePence: 9900, activeWorkers: 25, recruiterSeats: 2 },
  growth: { id: "growth", name: "Growth", pricePence: 19900, activeWorkers: 100, recruiterSeats: 5 },
  pro: { id: "pro", name: "Pro", pricePence: 29900, activeWorkers: 300, recruiterSeats: 15 },
} as const;

export type PlanId = keyof typeof PLANS;
export type Plan = (typeof PLANS)[PlanId];

export const READONLY_REASON =
  "This agency is read-only until the subscription is active. Clock-in and client approval of hours still work.";

const FULL_STATUSES = new Set(["active", "trialing"]);

export function isPlanId(value: string | null | undefined): value is PlanId {
  return value === "starter" || value === "growth" || value === "pro";
}

export function agencyAccess(input: {
  status: string | null | undefined;
  plan: string | null | undefined;
  trialEndsAt: string | Date | null | undefined;
  now?: Date;
}): { mode: "full" | "readonly"; plan: Plan | null; limits: { activeWorkers: number; recruiterSeats: number }; reason: string } {
  const now = input.now ?? new Date();
  const trialEnds = input.trialEndsAt ? new Date(input.trialEndsAt) : null;
  const trialOpen = input.status === "trialing" && trialEnds !== null && trialEnds.getTime() > now.getTime();
  const paid = input.status === "active" && isPlanId(input.plan);
  const open = paid || trialOpen;
  const plan = isPlanId(input.plan) ? PLANS[input.plan] : trialOpen ? PLANS.growth : null;
  if (!open || !plan || !FULL_STATUSES.has(input.status ?? "")) {
    return { mode: "readonly", plan, limits: { activeWorkers: 0, recruiterSeats: 0 }, reason: READONLY_REASON };
  }
  return {
    mode: "full",
    plan,
    limits: { activeWorkers: plan.activeWorkers, recruiterSeats: plan.recruiterSeats },
    reason: "",
  };
}

export function overWorkerLimit(planName: string, limit: number): string {
  return `${planName} allows ${limit} active workers. Upgrade the plan to add more.`;
}

export function overSeatLimit(planName: string, limit: number): string {
  return `${planName} includes ${limit} recruiter seats. Upgrade the plan to invite more staff.`;
}

/** Unix trial_end for Checkout. Stripe rejects a trial ending within 48 hours, and a second trial is not added. */
export function checkoutTrialEnd(trialEndsAt: Date | null, now: Date): number | null {
  if (!trialEndsAt) return null;
  const earliest = now.getTime() + 48 * 60 * 60 * 1000;
  if (trialEndsAt.getTime() < earliest) return null;
  return Math.floor(trialEndsAt.getTime() / 1000);
}

export function planFromPriceId(priceId: string, prices: { starter?: string; growth?: string; pro?: string }): PlanId | null {
  if (prices.starter && priceId === prices.starter) return "starter";
  if (prices.growth && priceId === prices.growth) return "growth";
  if (prices.pro && priceId === prices.pro) return "pro";
  return null;
}

export function priceEnv(): { starter?: string; growth?: string; pro?: string } {
  return {
    starter: process.env.STRIPE_PRICE_STARTER || undefined,
    growth: process.env.STRIPE_PRICE_GROWTH || undefined,
    pro: process.env.STRIPE_PRICE_PRO || undefined,
  };
}

export function priceIdForPlan(plan: string): string | null {
  const prices = priceEnv();
  if (!isPlanId(plan)) return null;
  return prices[plan] ?? null;
}

const STRIPE_STATUS: Record<string, string> = {
  active: "active",
  trialing: "trialing",
  past_due: "past_due",
  unpaid: "unpaid",
  canceled: "canceled",
  incomplete: "incomplete",
  incomplete_expired: "canceled",
  paused: "past_due",
};

export function billingStatusFromStripe(status: string): string | null {
  return STRIPE_STATUS[status] ?? null;
}

export function rightToWorkRetainUntil(leftOn: string | null): string | null {
  if (!leftOn) return null;
  const [year, month, day] = leftOn.split("-").map(Number);
  if (!year || !month || !day) return null;
  const anniversary = new Date(Date.UTC(year + 2, month - 1, day));
  if (anniversary.getUTCMonth() !== month - 1) {
    return new Date(Date.UTC(year + 2, month, 0)).toISOString().slice(0, 10);
  }
  return anniversary.toISOString().slice(0, 10);
}

/** Home Office: keep right-to-work evidence for the employment and two further years. */
export function rightToWorkDeletionAllowed(leftOn: string | null, today: string): boolean {
  const until = rightToWorkRetainUntil(leftOn);
  if (!until) return false;
  return today > until;
}

export const RTW_RETENTION = "Right-to-work evidence is kept for employment plus two years";
