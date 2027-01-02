import "server-only";
import { toDateString, type DateString } from "@/domain/dates";
import { canExceedDiscountLimit } from "@/domain/billing";
import { formatMoneyFigure } from "@/domain/money";
import { customExtraProblem, customMinimumMinor, NO_MINIMUM_TEXT, extraDays, extraLabel, offerOpen, type ExtraUnit, type OfferAudience, type OfferRecord } from "@/domain/offers";
import type { Tx } from "@/server/db/context";
import { ValidationError } from "@/server/errors";
import type { TenantContext } from "@/server/tenant/types";
import type { ExtraChoice } from "@/lib/validation/payments";
import type { PlanOffer } from "@/generated/prisma/client";

/** Extra time checked and ready to add: from an offer, or custom. */
export type ResolvedExtra = {
  count: number;
  unit: ExtraUnit;
  priceMinor: number;
  offerId: string | null;
  offerName: string | null;
  reason: string | null;
  belowMinimum: boolean;
};

export type ExtraPlan = { id: string; name: string; priceMinor: number; durationDays: number; allowCustomExtend: boolean; extendMinMonthMinor: number };

export function offerRecord(o: PlanOffer): OfferRecord {
  return {
    id: o.id,
    name: o.name,
    extraCount: o.extraCount,
    extraUnit: o.extraUnit,
    extraPriceMinor: o.extraPriceMinor,
    audiences: o.audiences,
    startsOn: o.startsOn ? toDateString(o.startsOn) : null,
    endsOn: o.endsOn ? toDateString(o.endsOn) : null,
    isActive: o.isActive,
  };
}

/** The plan's offers staff can use today for this kind of sale, cheapest first. */
export async function openOffers(tx: Tx, planIds: string[], audience: OfferAudience, today: DateString) {
  if (!planIds.length) return [];
  const rows = await tx.planOffer.findMany({
    where: { planId: { in: planIds }, deletedAt: null, isActive: true, audiences: { has: audience } },
    orderBy: [{ extraPriceMinor: "asc" }, { createdAt: "asc" }],
  });
  return rows.map((o) => ({ ...offerRecord(o), planId: o.planId })).filter((o) => offerOpen(o, audience, today));
}

/** New member (no paid membership here before) or renewal: decides which offers apply to a sale. */
export async function audienceFor(tx: Tx, memberId: string): Promise<OfferAudience> {
  const earlier = await tx.membership.count({ where: { memberId, isTest: false, plan: { type: { not: "TRIAL" } } } });
  return earlier > 0 ? "RENEWALS" : "NEW_MEMBERS";
}

/**
 * Check the extra time chosen for a sale or an extension. `endDate`: the membership's last day
 * before the extra time (to count the days for the lowest price).
 */
export async function resolveExtra(tx: Tx, ctx: TenantContext, plan: ExtraPlan, choice: ExtraChoice, audience: OfferAudience, today: DateString, endDate: DateString): Promise<ResolvedExtra | null> {
  if (choice.kind === "none") return null;
  if (choice.kind === "offer") {
    const row = await tx.planOffer.findFirst({ where: { id: choice.offerId, planId: plan.id, deletedAt: null } });
    if (!row || !offerOpen(offerRecord(row), audience, today)) {
      const text = "This offer can't be used here. Pick another, or custom extra time.";
      throw new ValidationError(text, { offer: [text] });
    }
    return { count: row.extraCount, unit: row.extraUnit, priceMinor: row.extraPriceMinor, offerId: row.id, offerName: row.name, reason: null, belowMinimum: false };
  }
  if (!plan.allowCustomExtend) {
    const text = `${plan.name} doesn't allow custom extra time. Pick one of its offers.`;
    throw new ValidationError(text, { offer: [text] });
  }
  const days = extraDays(endDate, choice.count, choice.unit);
  const canGoBelow = canExceedDiscountLimit(ctx.role);
  const problem = customExtraProblem({ days, priceMinor: choice.priceMinor, minMonthMinor: plan.extendMinMonthMinor, canGoBelow, reason: choice.reason });
  const minimum = formatMoneyFigure(customMinimumMinor(plan.extendMinMonthMinor, days), ctx.gym.currency);
  if (problem === "no_minimum") throw new ValidationError(NO_MINIMUM_TEXT, { offer: [NO_MINIMUM_TEXT] });
  if (problem === "below_minimum") {
    const text = `The lowest price for this extra time is ${minimum} (${formatMoneyFigure(plan.extendMinMonthMinor, ctx.gym.currency)} a month). Raise the price, or ask an owner or manager.`;
    throw new ValidationError(text, { extraPrice: [text] });
  }
  if (problem === "reason_needed") {
    const text = `This is below the lowest price of ${minimum}. Give a reason.`;
    throw new ValidationError(text, { extraReason: [text] });
  }
  return {
    count: choice.count,
    unit: choice.unit,
    priceMinor: choice.priceMinor,
    offerId: null,
    offerName: null,
    reason: choice.reason,
    belowMinimum: choice.priceMinor < customMinimumMinor(plan.extendMinMonthMinor, days),
  };
}

export function resolvedLabel(extra: ResolvedExtra): string {
  return extraLabel(extra.count, extra.unit, extra.offerName);
}

export async function recordExtension(
  tx: Tx,
  ctx: TenantContext,
  a: { membershipId: string; kind: "SALE" | "EXTEND"; extra: ResolvedExtra; days: number; invoiceId: string | null }
) {
  await tx.membershipExtension.create({
    data: {
      gymId: ctx.gym.id,
      membershipId: a.membershipId,
      offerId: a.extra.offerId,
      kind: a.kind,
      days: a.days,
      label: resolvedLabel(a.extra),
      priceMinor: a.extra.priceMinor,
      invoiceId: a.invoiceId,
      reason: a.extra.belowMinimum ? a.extra.reason : null,
      belowMinimum: a.extra.belowMinimum,
      createdById: ctx.staffId ?? null,
    },
    select: { id: true },
  });
}

