import { invoiceTotals } from "./money";

/**
 * Online plan payments through each gym's own Razorpay account
 * (docs/superpowers/specs/2026-12-23-online-plan-payments-design.md).
 */

export const ONLINE_PAY_LIMITS = {
  /** An open purchase for the same plan and price is reused for this long (double taps). */
  reuseMinutes: 30,
  /** Unpaid purchases expire after this long. A payment arriving later is still applied. */
  expireHours: 24,
  /** Razorpay's minimum order: ₹1. */
  minTotalMinor: 100,
  /** The payment page link the app opens is valid this long. */
  linkTtlSeconds: 1800,
  /** Replaced keys are kept at least this long, so open orders can still be verified. */
  keyRetireHours: 24,
} as const;

export const PURCHASE_STATUSES = ["CREATED", "PAID", "FAILED", "EXPIRED"] as const;
export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number];

export const KEY_ID_PATTERN = /^rzp_(test|live)_[A-Za-z0-9]{6,40}$/;

export function isTestKey(keyId: string): boolean {
  return keyId.startsWith("rzp_test_");
}

export type SellOnlineProblem = "trial" | "inactive" | "too_small" | "currency";

export const SELL_ONLINE_PROBLEM_TEXT: Record<SellOnlineProblem, string> = {
  trial: "Trial plans can't be sold online",
  inactive: "Turn the plan on first",
  too_small: "Online payment needs a total of at least ₹1",
  currency: "Online payment works for gyms that charge in rupees (INR)",
};

/** Why a plan can't be ticked "Sell online", or null when it can. */
export function sellOnlineProblem(plan: { type: string; isActive: boolean; priceMinor: number }, taxRateBps: number, currency: string): SellOnlineProblem | null {
  if (plan.type === "TRIAL") return "trial";
  if (currency !== "INR") return "currency";
  if (!plan.isActive) return "inactive";
  if (invoiceTotals(plan.priceMinor, taxRateBps).totalMinor < ONLINE_PAY_LIMITS.minTotalMinor) return "too_small";
  return null;
}

export type SwitchProblem = "keys" | "currency" | "plans";

export const SWITCH_PROBLEM_TEXT: Record<SwitchProblem, string> = {
  keys: "Save your Razorpay keys first",
  currency: "Online payment works for gyms that charge in rupees (INR)",
  plans: 'Tick "Sell online" on at least one plan',
};

/** Why "Members can pay online" can't be on, or null when it can. */
export function switchProblem(s: { connected: boolean; currency: string; sellablePlans: number }): SwitchProblem | null {
  if (!s.connected) return "keys";
  if (s.currency !== "INR") return "currency";
  if (s.sellablePlans < 1) return "plans";
  return null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2027-01-15" → "15 Jan". */
export function formatStartDay(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

export function paidMessage(planName: string, start: string): string {
  return `Paid. Your ${planName} plan starts ${formatStartDay(start)}`;
}
