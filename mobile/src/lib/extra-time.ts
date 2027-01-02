import { parseMajorToMinor } from "@fitcrm/shared/domain/money";
import { customExtraProblem, customMinimumMinor, EXTRA_MAX, NO_MINIMUM_TEXT, extendEndDate, extraDays, extraLabel, type ExtraUnit } from "@fitcrm/shared/domain/offers";

/** Extra time on a sale or an extension, worked out the way the server does. Pure, no I/O. */

export type ExtraOffer = { id: string; name: string; extraCount: number; extraUnit: ExtraUnit; extraPriceMinor: number; endsOn: string | null };
export type ExtraPlan = { name: string; priceMinor: number; durationDays: number; allowCustomExtend: boolean; extendMinMonthMinor: number };
export type ExtraValue = { offer: string; extraCount: string; extraUnit: ExtraUnit; extraPrice: string; extraReason: string };

export const NO_EXTRA: ExtraValue = { offer: "", extraCount: "1", extraUnit: "MONTHS", extraPrice: "0", extraReason: "" };

export type ExtraSummary = {
  days: number;
  priceMinor: number;
  newEnd: string | null;
  label: string | null;
  belowMinimum: boolean;
  minimumMinor: number;
  /** Why it can't go ahead as it is. */
  problem: string | null;
};

export function extraSummary(value: ExtraValue, offers: ExtraOffer[], plan: ExtraPlan | undefined, endDate: string | null, canGoBelow: boolean, money: (minor: number) => string): ExtraSummary {
  const none: ExtraSummary = { days: 0, priceMinor: 0, newEnd: endDate, label: null, belowMinimum: false, minimumMinor: 0, problem: null };
  if (!plan || value.offer === "") return none;
  if (value.offer !== "custom") {
    const o = offers.find((x) => x.id === value.offer);
    if (!o) return { ...none, problem: "Pick an offer." };
    return {
      ...none,
      days: endDate ? extraDays(endDate, o.extraCount, o.extraUnit) : 0,
      priceMinor: o.extraPriceMinor,
      newEnd: endDate ? extendEndDate(endDate, o.extraCount, o.extraUnit) : null,
      label: extraLabel(o.extraCount, o.extraUnit, o.name),
    };
  }
  const count = Number(value.extraCount);
  if (!Number.isInteger(count) || count < 1 || count > EXTRA_MAX[value.extraUnit]) return { ...none, problem: `Enter 1 to ${EXTRA_MAX[value.extraUnit]}.` };
  const price = parseMajorToMinor(value.extraPrice.trim() === "" ? "0" : value.extraPrice);
  if (price === null) return { ...none, problem: "Enter the price like 500, or 0 for free." };
  const days = endDate ? extraDays(endDate, count, value.extraUnit) : count * (value.extraUnit === "DAYS" ? 1 : value.extraUnit === "WEEKS" ? 7 : 30);
  const minimumMinor = customMinimumMinor(plan.extendMinMonthMinor, days);
  const belowMinimum = price < minimumMinor;
  const code = customExtraProblem({ days, priceMinor: price, minMonthMinor: plan.extendMinMonthMinor, canGoBelow, reason: value.extraReason });
  let problem: string | null = null;
  if (code === "no_minimum") problem = NO_MINIMUM_TEXT;
  else if (code === "below_minimum") problem = `The lowest price for this is ${money(minimumMinor)}. Raise it, or ask an owner or manager.`;
  else if (code === "reason_needed") problem = "Give a reason for going below the lowest price.";
  return { days, priceMinor: price, newEnd: endDate ? extendEndDate(endDate, count, value.extraUnit) : null, label: extraLabel(count, value.extraUnit, null), belowMinimum, minimumMinor, problem };
}
