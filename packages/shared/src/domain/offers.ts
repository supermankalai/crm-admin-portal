import { addDays, diffDays, isDateString, type DateString } from "./dates";

/**
 * Extra time on a membership: a plan's offers (free, or a small extra price) and custom extra time
 * staff add on a sale or later. Pure functions â€” no I/O.
 */

export const EXTRA_UNITS = ["DAYS", "WEEKS", "MONTHS"] as const;
export type ExtraUnit = (typeof EXTRA_UNITS)[number];

export const OFFER_AUDIENCES = ["NEW_MEMBERS", "RENEWALS", "EXTENDING"] as const;
export type OfferAudience = (typeof OFFER_AUDIENCES)[number];
export const OFFER_AUDIENCE_LABELS: Record<OfferAudience, string> = { NEW_MEMBERS: "New members", RENEWALS: "Renewals", EXTENDING: "Extending" };

/** Most of each unit at once (matches the database check). */
export const EXTRA_MAX: Record<ExtraUnit, number> = { DAYS: 366, WEEKS: 52, MONTHS: 12 };

/** "15 days", "1 week", "2 months". */
export function extraTimeLabel(count: number, unit: ExtraUnit): string {
  const word = unit === "DAYS" ? "day" : unit === "WEEKS" ? "week" : "month";
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function daysInMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

/**
 * The new last day after adding extra time to a membership ending on `endDate` (its last day).
 * Months are calendar months, kept inside the month: 31 Jan + 1 month = 28 Feb (29 in a leap year).
 */
export function extendEndDate(endDate: DateString, count: number, unit: ExtraUnit): DateString {
  if (unit === "DAYS") return addDays(endDate, count);
  if (unit === "WEEKS") return addDays(endDate, count * 7);
  const [y, m, d] = endDate.split("-").map(Number) as [number, number, number];
  const total = m - 1 + count;
  const year = y + Math.floor(total / 12);
  const month0 = total % 12;
  const day = Math.min(d, daysInMonth(year, month0));
  return `${year}-${String(month0 + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** How many days the extra time adds to a membership ending on `endDate`. */
export function extraDays(endDate: DateString, count: number, unit: ExtraUnit): number {
  return diffDays(endDate, extendEndDate(endDate, count, unit));
}

/** The lowest price for custom extra time: the plan's lowest monthly price, per day (a month = 30 days). */
export function customMinimumMinor(minMonthMinor: number, days: number): number {
  return Math.round((minMonthMinor * days) / 30);
}

/** The plan's own rate for that many days (its price over its length). */
export function planRateMinor(plan: { priceMinor: number; durationDays: number }, days: number): number {
  return Math.round((plan.priceMinor * days) / Math.max(plan.durationDays, 1));
}

export type CustomExtraProblem = "no_minimum" | "below_minimum" | "reason_needed";

/** Shown to front desk when the plan has no lowest price for extra time. */
export const NO_MINIMUM_TEXT = "Custom extra time needs a lowest price on this plan first. Pick an offer, or ask an owner or manager (Setup → Membership plans).";

/**
 * Custom extra time below the plan's lowest price: front desk and trainers can't, owners and
 * managers can with a reason. With no lowest price set, front desk can't give custom time at all
 * (it would mean free months with no reason); owners and managers still can.
 */
export function customExtraProblem(a: { days: number; priceMinor: number; minMonthMinor: number; canGoBelow: boolean; reason: string | null }): CustomExtraProblem | null {
  if (!a.canGoBelow && a.minMonthMinor <= 0) return "no_minimum";
  if (a.priceMinor >= customMinimumMinor(a.minMonthMinor, a.days)) return null;
  if (!a.canGoBelow) return "below_minimum";
  return a.reason && a.reason.trim().length >= 3 ? null : "reason_needed";
}

export type OfferRecord = {
  id: string;
  name: string;
  extraCount: number;
  extraUnit: ExtraUnit;
  extraPriceMinor: number;
  audiences: OfferAudience[];
  startsOn: DateString | null;
  endsOn: DateString | null;
  isActive: boolean;
};

/** Whether staff can use the offer today for this kind of sale. */
export function offerOpen(offer: OfferRecord, audience: OfferAudience, today: DateString): boolean {
  if (!offer.isActive || !offer.audiences.includes(audience)) return false;
  if (offer.startsOn && today < offer.startsOn) return false;
  if (offer.endsOn && today > offer.endsOn) return false;
  return true;
}

/** On, Ended (its last day has passed), Not started yet, or Off. */
export function offerStatus(offer: OfferRecord, today: DateString): "on" | "ended" | "upcoming" | "off" {
  if (!offer.isActive) return "off";
  if (offer.endsOn && today > offer.endsOn) return "ended";
  if (offer.startsOn && today < offer.startsOn) return "upcoming";
  return "on";
}

/** The money part of an offer: "free" or the extra price, formatted by the caller. */
export function offerSummary(offer: Pick<OfferRecord, "extraCount" | "extraUnit" | "extraPriceMinor">, money: (minor: number) => string): string {
  const time = `+${extraTimeLabel(offer.extraCount, offer.extraUnit)}`;
  return offer.extraPriceMinor === 0 ? `${time} free` : `${time} for ${money(offer.extraPriceMinor)} more`;
}

/** The invoice and history line: "+1 month (New year offer)" or "+10 days extra time". */
export function extraLabel(count: number, unit: ExtraUnit, offerName: string | null): string {
  const time = `+${extraTimeLabel(count, unit)}`;
  return offerName ? `${time} (${offerName})` : `${time} extra time`;
}

/** New member: no paid membership before at this gym. Otherwise it's a renewal. */
export function saleAudience(hasEarlierMembership: boolean): OfferAudience {
  return hasEarlierMembership ? "RENEWALS" : "NEW_MEMBERS";
}

export const OFFER_PRESET_KEYS = ["join_bonus", "pay_little_more", "renew_early", "long_plan"] as const;
export type OfferPresetKey = (typeof OFFER_PRESET_KEYS)[number];

export type OfferPreset = { key: OfferPresetKey; name: string; extraCount: number; extraUnit: ExtraUnit; extraPriceMinor: number; audiences: OfferAudience[]; why: string };

/** A month's price at the plan's rate (30 days). */
function monthPriceMinor(plan: { priceMinor: number; durationDays: number }) {
  return planRateMinor(plan, 30);
}

/**
 * Ready-made offers most gyms use: a join bonus, "pay a little more for a month", a renew-early
 * bonus, and two extra months on a yearly plan. "Pay a little more" is a third of a month at the
 * plan's rate, rounded to â‚¹100.
 */
export function offerPresets(plan: { priceMinor: number; durationDays: number }): OfferPreset[] {
  const third = Math.max(Math.round(monthPriceMinor(plan) / 3 / 10000) * 10000, 10000);
  const presets: OfferPreset[] = [
    { key: "join_bonus", name: "Join bonus", extraCount: 15, extraUnit: "DAYS", extraPriceMinor: 0, audiences: ["NEW_MEMBERS"], why: "New members get 15 days free when they join." },
    { key: "pay_little_more", name: "Pay a little more", extraCount: 1, extraUnit: "MONTHS", extraPriceMinor: third, audiences: ["NEW_MEMBERS", "RENEWALS"], why: "A month more for about a third of a month's price." },
    { key: "renew_early", name: "Renew early", extraCount: 7, extraUnit: "DAYS", extraPriceMinor: 0, audiences: ["RENEWALS"], why: "Members who renew get a week free." },
  ];
  if (plan.durationDays >= 300) {
    presets.push({ key: "long_plan", name: "Long plan bonus", extraCount: 2, extraUnit: "MONTHS", extraPriceMinor: 0, audiences: ["NEW_MEMBERS", "RENEWALS"], why: "Pay for 12 months, get 14." });
  }
  return presets;
}

export function isOptionalDate(v: string): boolean {
  return v === "" || isDateString(v);
}
