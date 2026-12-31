import { discountLimitMinor, discountMinorFromInput } from "@fitcrm/shared/domain/billing";
import { calculateTax } from "@fitcrm/shared/domain/money";
import { MEMBERSHIP_STATE } from "@/components/status-chip";

/**
 * Display rules for selling with a discount, upgrading and transferring on the phone. The server
 * checks the same rules again (the web's services); these only explain them before a tap.
 */

type Tone = (typeof MEMBERSHIP_STATE)[string]["tone"];

/** A membership's chip: one that was upgraded or given away says so instead of "Expired". */
export function membershipLabel(m: { state: string; endReason: "UPGRADED" | "TRANSFERRED" | null }): { label: string; tone: Tone } {
  if (m.endReason === "UPGRADED") return { label: "Upgraded", tone: "zinc" };
  if (m.endReason === "TRANSFERRED") return { label: "Transferred", tone: "zinc" };
  return MEMBERSHIP_STATE[m.state] ?? { label: m.state, tone: "zinc" };
}

export type DiscountCheck = { discountMinor: number | null; blocked: boolean; overLimit: boolean; note: string };

/** The discount typed in rupees against the plan's limit; owners and managers may go above it. */
export function discountCheck(a: { plan: { name: string; priceMinor: number; maxDiscountPct: number }; canExceed: boolean; text: string; money: (minor: number) => string }): DiscountCheck {
  const { plan, money } = a;
  const limit = discountLimitMinor(plan.priceMinor, plan.maxDiscountPct);
  const limitText = `${plan.maxDiscountPct}% (${money(limit)})`;
  const discountMinor = discountMinorFromInput("amount", a.text, plan.priceMinor);
  if (discountMinor === null) return { discountMinor: null, blocked: true, overLimit: false, note: "Enter the discount like 250 or 250.50." };
  if (discountMinor > plan.priceMinor) return { discountMinor, blocked: true, overLimit: false, note: `The discount can't be more than the price (${money(plan.priceMinor)}).` };
  const hint = plan.maxDiscountPct > 0 ? `${plan.name} allows up to ${limitText} off.` : `${plan.name} allows no discount.`;
  if (discountMinor <= limit) return { discountMinor, blocked: false, overLimit: false, note: hint };
  const what = plan.maxDiscountPct > 0 ? `${plan.name}'s limit of ${limitText}` : `what ${plan.name} allows (no discount)`;
  return a.canExceed
    ? { discountMinor, blocked: false, overLimit: true, note: `Above ${what}. You can still give it; the invoice is marked “Above limit”.` }
    : { discountMinor, blocked: true, overLimit: true, note: `More than ${what}. Lower it, or ask an owner or manager to do this sale.` };
}

/** What an upgrade costs now: the new price less the credit and any discount, then tax. */
export function upgradeBill(a: { priceMinor: number; creditMinor: number; discountMinor: number; taxRateBps: number }) {
  const left = Math.max(a.priceMinor - a.creditMinor, 0);
  const tooMuchDiscount = a.discountMinor > left;
  const taxable = Math.max(left - a.discountMinor, 0);
  const taxMinor = calculateTax(taxable, a.taxRateBps);
  return { leftMinor: left, taxMinor, totalMinor: taxable + taxMinor, tooMuchDiscount };
}

/** The transfer fee as invoiced (its own invoice, with tax). */
export function transferFee(feeMinor: number, taxRateBps: number) {
  const taxMinor = calculateTax(feeMinor, taxRateBps);
  return { taxMinor, totalMinor: feeMinor + taxMinor };
}

type UpgradeWay = "UNUSED_DAYS" | "FROM_START" | "FULL";
type SumCurrent = { planName: string; paidMinor: number; startDate: string; endDate: string; paidDays: number; daysLeft: number };

/** The sum behind one upgrade way, for its ⓘ panel: the same figures as the web, shortened for a phone. */
export function upgradeSteps(
  way: UpgradeWay,
  c: SumCurrent,
  plan: { name: string; priceMinor: number; durationDays: number },
  p: { creditMinor: number; startDate: string; endDate: string },
  money: (minor: number) => string,
  date: (day: string) => string
): { steps: [string, string][]; note: string } {
  const used = Math.max(c.paidDays - c.daysLeft, 0);
  const dayCredit = Math.round((c.paidMinor * c.daysLeft) / Math.max(c.paidDays, 1));
  const toPay: [string, string] = ["To pay", `${money(plan.priceMinor)} − ${money(p.creditMinor)} = ${money(Math.max(plan.priceMinor - p.creditMinor, 0))}, before any discount and tax`];
  const newPlan: [string, string] = [`New ${plan.name}`, `${date(p.startDate)} → ${date(p.endDate)} (${plan.durationDays} days)`];
  if (way === "UNUSED_DAYS") {
    // A class pack's credit counts classes, not days: show it plainly rather than a day sum that doesn't add up.
    const byDays = Math.abs(dayCredit - p.creditMinor) <= 1;
    const steps: [string, string][] = byDays
      ? [
          [`Paid for ${c.planName}`, `${money(c.paidMinor)} for ${c.paidDays} days`],
          ["Days not used", `${c.daysLeft} of ${c.paidDays}`],
          ["Credit", `${money(c.paidMinor)} × ${c.daysLeft} ÷ ${c.paidDays} = ${money(p.creditMinor)}`],
        ]
      : [
          [`Paid for ${c.planName}`, money(c.paidMinor)],
          ["Credit", `${money(p.creditMinor)} for what isn't used`],
        ];
    return { steps: [...steps, toPay, newPlan], note: `The member gets ${used + plan.durationDays} days in all (${used} on ${c.planName}, ${plan.durationDays} on ${plan.name}).` };
  }
  if (way === "FROM_START") {
    return {
      steps: [[`${c.planName} is swapped from`, `${date(c.startDate)}, its first day`], ["Credit", `All ${money(p.creditMinor)} paid for ${c.planName}`], toPay, newPlan],
      note: `The member gets ${plan.durationDays} days, the same as buying ${plan.name} on ${date(c.startDate)}.${used > 0 ? ` It ends ${used} days earlier than starting today.` : ""}`,
    };
  }
  const given = p.creditMinor - dayCredit;
  return {
    steps: [["Credit", `All ${money(p.creditMinor)} paid for ${c.planName}`], toPay, newPlan],
    note: `The member gets ${used + plan.durationDays} days.${given > 0 && used > 0 ? ` The gym gives the ${used} used days free: ${money(given)} more credit than “Credit unused days”.` : ""}`,
  };
}
