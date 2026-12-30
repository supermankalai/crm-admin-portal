import { addDays, type DateString } from "./dates";
import { invoiceTotals, parseMajorToMinor } from "./money";

/**
 * Member billing rules (gym ↔ member). Integer minor units throughout. Pure functions.
 */

export class BillingRuleError extends Error {}

export type InvoiceAmounts = { totalMinor: number; amountPaidMinor: number; status: "OPEN" | "PAID" | "VOID"; dueDate: DateString };

export function outstanding(inv: Pick<InvoiceAmounts, "totalMinor" | "amountPaidMinor">): number {
  return Math.max(inv.totalMinor - inv.amountPaidMinor, 0);
}

export function isOverdue(inv: InvoiceAmounts, today: DateString): boolean {
  return inv.status === "OPEN" && outstanding(inv) > 0 && inv.dueDate < today;
}

/** Apply a payment to an invoice: never more than what is outstanding. */
export function applyPayment(inv: InvoiceAmounts, amountMinor: number) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new BillingRuleError("Enter an amount greater than zero.");
  if (inv.status === "VOID") throw new BillingRuleError("This invoice has been voided.");
  if (inv.status === "PAID") throw new BillingRuleError("This invoice is already paid.");
  const due = outstanding(inv);
  if (amountMinor > due) throw new BillingRuleError("The amount is more than what is still owed on this invoice.");
  const amountPaidMinor = inv.amountPaidMinor + amountMinor;
  const paid = amountPaidMinor === inv.totalMinor;
  return { amountPaidMinor, status: paid ? ("PAID" as const) : ("OPEN" as const), fullyPaid: paid, remainingMinor: inv.totalMinor - amountPaidMinor };
}

/** How much of a payment can still be refunded. */
export function refundable(payment: { amountMinor: number; status: string }, refundedMinor: number): number {
  if (payment.status === "VOID") return 0;
  return Math.max(payment.amountMinor - refundedMinor, 0);
}

export function validateRefund(payment: { amountMinor: number; status: string }, refundedMinor: number, amountMinor: number) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new BillingRuleError("Enter a refund amount greater than zero.");
  const max = refundable(payment, refundedMinor);
  if (max === 0) throw new BillingRuleError("This payment has already been fully refunded.");
  if (amountMinor > max) throw new BillingRuleError("A refund cannot be more than the amount still refundable on this payment.");
  const total = refundedMinor + amountMinor;
  return { fullyRefunded: total === payment.amountMinor, status: total === payment.amountMinor ? ("REFUNDED" as const) : ("PARTIALLY_REFUNDED" as const) };
}

export function canVoid(inv: Pick<InvoiceAmounts, "status" | "amountPaidMinor">): boolean {
  return inv.status === "OPEN" && inv.amountPaidMinor === 0;
}

/**
 * When a sold membership starts: today, or — for a renewal — the day after the member's latest
 * active membership ends, so renewing early never loses paid days.
 */
export function renewalStartDate(today: DateString, latestActiveEnd: DateString | null): DateString {
  if (latestActiveEnd && latestActiveEnd >= today) return addDays(latestActiveEnd, 1);
  return today;
}

export type MembershipSale = {
  startDate: DateString;
  endDate: DateString;
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
  dueDate: DateString;
  classCredits: number | null;
};

/** Price a membership sale from the plan (price snapshot + gym tax rate). */
export function priceMembershipSale(
  plan: { priceMinor: number; durationDays: number; classCredits: number | null },
  taxRateBps: number,
  startDate: DateString,
  today: DateString,
  paymentTermsDays = 7
): MembershipSale {
  const totals = invoiceTotals(plan.priceMinor, taxRateBps);
  return {
    startDate,
    endDate: addDays(startDate, plan.durationDays - 1),
    ...totals,
    dueDate: addDays(today, paymentTermsDays),
    classCredits: plan.classCredits,
  };
}

/**
 * Discounts on a membership sale. Each plan sets the most front desk and trainers may give, as a
 * whole percentage of its price (0 = none). Owners and managers may go over it. No one may give
 * more than the price.
 */
export function discountLimitMinor(priceMinor: number, maxDiscountPct: number): number {
  return Math.floor((priceMinor * maxDiscountPct) / 100);
}

export type DiscountProblem = "negative" | "more_than_price" | "above_limit";

export function discountProblem(a: { priceMinor: number; discountMinor: number; maxDiscountPct: number; canExceed: boolean }): DiscountProblem | null {
  if (a.discountMinor < 0) return "negative";
  if (a.discountMinor > a.priceMinor) return "more_than_price";
  if (!a.canExceed && a.discountMinor > discountLimitMinor(a.priceMinor, a.maxDiscountPct)) return "above_limit";
  return null;
}

export function canExceedDiscountLimit(role: "OWNER" | "MANAGER" | "FRONT_DESK" | "TRAINER"): boolean {
  return role === "OWNER" || role === "MANAGER";
}

/**
 * The discount as typed on the sell form: rupees, or a percentage of the price rounded down like
 * the limit (so typing the limit's percentage is always allowed). Empty is none; null is unreadable.
 */
export function discountMinorFromInput(mode: "amount" | "percent", text: string, priceMinor: number): number | null {
  const t = text.trim();
  if (t === "") return 0;
  if (mode === "amount") return parseMajorToMinor(t);
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  // Whole hundredths of a percent, so 0.29% of ₹1,000 is exactly ₹2.90 (no floating point).
  const hundredths = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return Math.floor((priceMinor * hundredths) / 10_000);
}

/** "10%", "12.5%": the discount as a share of the price, for invoices and the audit log. */
export function discountPercentLabel(discountMinor: number, priceMinor: number): string {
  if (priceMinor <= 0) return "0%";
  return `${Math.round((discountMinor / priceMinor) * 1000) / 10}%`;
}

/** The headline on a paid invoice: money that went back is never "paid in full". */
export function paidInvoiceLabel(amountPaidMinor: number, refundedMinor: number): "Paid in full" | "Refunded" | "Part refunded" {
  if (refundedMinor <= 0) return "Paid in full";
  return refundedMinor >= amountPaidMinor ? "Refunded" : "Part refunded";
}

export function formatInvoiceNumber(n: number): string {
  return `INV-${String(n).padStart(6, "0")}`;
}
