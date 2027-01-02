import "server-only";
import { createId } from "@paralleldrive/cuid2";
import { addDays, diffDays, fromDateString, toDateString } from "@/domain/dates";
import { canExceedDiscountLimit, discountLimitMinor, discountPercentLabel, discountProblem, priceMembershipSale, renewalStartDate, type DiscountProblem } from "@/domain/billing";
import { formatMoneyFigure } from "@/domain/money";
import { membershipStateOn } from "@/domain/membership";
import type { UpgradeCreditWay } from "@/domain/plan-change";
import { recordAudit } from "@/server/audit/tenant-audit";
import { NotFoundError, ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import type { SellMembershipInput } from "@/lib/validation/payments";
import { assertWithinLimit } from "@/server/plan/limits";
import { todayFor, visibilityWhere } from "../members/shared";
import { endTrialsBefore, onMembershipSold } from "../marketing/tracking";
import { extendEndDate } from "@/domain/offers";
import { audienceFor, recordExtension, resolveExtra, resolvedLabel, type ResolvedExtra } from "../members/extra-time";
import { nextInvoiceNumber, payAtSale, type PayAtSale } from "./shared";
import type { Tx } from "@/server/db/context";
import type { DateString } from "@/domain/dates";
import type { PlanType } from "@/generated/prisma/client";

/** Default start for a new sale: today, or the day after the member's current membership ends. */
export async function suggestedStartDate(ctx: TenantContext, memberId: string) {
  const today = todayFor(ctx);
  return inTenant(ctx, async (tx) => {
    const latest = await tx.membership.findFirst({
      where: { memberId, status: { in: ["ACTIVE", "FROZEN"] }, endDate: { gte: fromDateString(today) } },
      orderBy: { endDate: "desc" },
      select: { endDate: true },
    });
    return renewalStartDate(today, latest ? toDateString(latest.endDate) : null);
  });
}

/** New member or renewal, for the offers a sale to this member can use. */
export async function saleAudience(ctx: TenantContext, memberId: string) {
  assertCan(ctx, "payments.record");
  return inTenant(ctx, async (tx) => {
    const member = await tx.member.findFirst({ where: { id: memberId, ...visibilityWhere(ctx) }, select: { id: true } });
    if (!member) throw new NotFoundError("Member not found.");
    return audienceFor(tx, member.id);
  });
}

/**
 * Sell a membership: membership + invoice (+ optional payment) in ONE transaction, so a member
 * never ends up with an active membership and no invoice, or a payment without its membership.
 */
export async function sellMembership(ctx: TenantContext, input: SellMembershipInput, meta: RequestMeta) {
  assertCan(ctx, "payments.record");
  if (!ctx.staffId) throw new ValidationError("Only staff can sell memberships.");
  const staffId = ctx.staffId;
  const today = todayFor(ctx);
  if (input.startDate < addDays(today, -7) || input.startDate > addDays(today, 90)) {
    throw new ValidationError("Choose a start date between a week ago and 90 days from now.", { startDate: ["Start date out of range"] });
  }

  return inTenant(ctx, async (tx) => {
    const member = await tx.member.findFirst({ where: { id: input.memberId, ...visibilityWhere(ctx) }, select: { id: true, memberNumber: true, prospect: true } });
    if (!member) throw new NotFoundError("Member not found.");
    // A trial visitor becomes a member with this sale: they need a place under the plan's limit.
    if (member.prospect) await assertWithinLimit(ctx, tx, "members");
    const plan = await tx.membershipPlan.findFirst({ where: { id: input.planId, deletedAt: null } });
    if (!plan || !plan.isActive) throw new ValidationError("Choose a plan that is on sale.", { planId: ["Choose a plan that is on sale."] });
    const discountMinor = input.discountMinor ?? 0;
    const canExceed = canExceedDiscountLimit(ctx.role);
    const problem = discountProblem({ priceMinor: plan.priceMinor, discountMinor, maxDiscountPct: plan.maxDiscountPct, canExceed });
    if (problem) {
      const text = discountProblemText(problem, plan, ctx.gym.currency);
      throw new ValidationError(text, { discount: [text] });
    }
    const discount = discountMinor > 0 ? { minor: discountMinor, reason: input.discountReason ?? null, aboveLimit: discountMinor > discountLimitMinor(plan.priceMinor, plan.maxDiscountPct) } : undefined;
    const choice = input.extra ?? { kind: "none" as const };
    if (choice.kind !== "none" && plan.type === "TRIAL") {
      const text = "A free trial can't get extra time. Sell a plan instead.";
      throw new ValidationError(text, { offer: [text] });
    }
    const extra =
      choice.kind === "none" ? undefined : ((await resolveExtra(tx, ctx, plan, choice, await audienceFor(tx, member.id), today, addDays(input.startDate, plan.durationDays - 1))) ?? undefined);
    return recordMembershipSale(tx, ctx, { memberId: member.id, plan, startDate: input.startDate, today, discount, extra, pay: { ...input, recordedById: staffId } }, meta);
  });
}

export function discountProblemText(problem: DiscountProblem, plan: { name: string; priceMinor: number; maxDiscountPct: number }, currency: string): string {
  if (problem === "negative") return "The discount can't be below zero.";
  if (problem === "more_than_price") return "The discount can't be more than the plan's price.";
  if (plan.maxDiscountPct === 0) return `${plan.name} allows no discount. Ask an owner or manager to sell this one.`;
  const limit = formatMoneyFigure(discountLimitMinor(plan.priceMinor, plan.maxDiscountPct), currency);
  return `${plan.name} allows up to ${plan.maxDiscountPct}% (${limit}) off. Lower the discount, or ask an owner or manager to sell this one.`;
}

function upgradeDescription(planName: string, upgrade: NonNullable<SaleArgs["upgrade"]>, startDate: DateString, credit: string) {
  if (upgrade.way === "FROM_START") return `${planName} membership from ${startDate}, upgraded from ${upgrade.fromPlanName} (${credit} paid counted)`;
  if (upgrade.way === "FULL") return `${planName} membership, upgraded from ${upgrade.fromPlanName} (${credit} full credit)`;
  return `${planName} membership, upgraded from ${upgrade.fromPlanName} (${credit} credit)`;
}

type SalePlan = { id: string; name: string; type: PlanType; priceMinor: number; durationDays: number; classCredits: number | null };

export type SaleArgs = {
  memberId: string;
  plan: SalePlan;
  startDate: DateString;
  today: DateString;
  /** A price fixed earlier (online purchases keep the price shown when the member tapped Pay). */
  priced?: { subtotalMinor: number; taxMinor: number; totalMinor: number };
  /** Taken off the plan's price before tax; already checked against the plan's limit. */
  discount?: { minor: number; reason: string | null; aboveLimit: boolean };
  pay: PayAtSale & { recordedById: string | null };
  /** Created by a payment made with Razorpay test keys. */
  isTest?: boolean;
  /** Start after the member's latest membership instead of refusing an overlap (the member has paid). */
  shiftOverlap?: boolean;
  /**
   * An upgrade: the credit for the old membership is taken off before tax. `classCredits` set:
   * the classes the new membership starts with (classes already used counted).
   */
  upgrade?: { creditMinor: number; fromMembershipId: string; fromPlanName: string; way: UpgradeCreditWay; classCredits?: number | null };
  /** Extra time on top of the plan (an offer or custom), already checked; its price is added before tax. */
  extra?: ResolvedExtra;
};

/**
 * The sale itself, inside the caller's transaction: membership + invoice + payment, trial ending,
 * marketing tracking and the audit row. Shared by the desk sale and online plan payments.
 */
export async function recordMembershipSale(tx: Tx, ctx: TenantContext, args: SaleArgs, meta: RequestMeta) {
  const { plan, today } = args;
  const discountMinor = args.discount?.minor ?? 0;
  const creditMinor = args.upgrade?.creditMinor ?? 0;
  const extra = args.extra;
  const extraPriceMinor = extra?.priceMinor ?? 0;
  // The extra time goes on after the plan's own days, wherever the membership ends up starting.
  const withExtra = <T extends { endDate: DateString }>(s: T): T => (extra ? { ...s, endDate: extendEndDate(s.endDate, extra.count, extra.unit) } : s);
  let sale = withExtra(priceMembershipSale({ ...plan, priceMinor: plan.priceMinor - discountMinor - creditMinor + extraPriceMinor }, ctx.gym.taxRateBps, args.startDate, today));
  if (args.priced) sale = { ...sale, ...args.priced };

  // A free trial ends when the paid membership starts (it never blocks the sale).
  if (plan.type !== "TRIAL") await endTrialsBefore(tx, args.memberId, sale.startDate);
  // No overlapping access periods: renewals start after the current membership ends.
  const overlapping = await overlappingMemberships(tx, args.memberId, sale.startDate, sale.endDate, today);
  if (overlapping.length) {
    const next = addDays(overlapping.map((m) => m.endDate).sort().at(-1)!, 1);
    if (!args.shiftOverlap) {
      throw new ValidationError(`This overlaps the member's current membership. Start it on ${next} instead.`, { startDate: [`Start on ${next} or later`] });
    }
    const shifted = withExtra(priceMembershipSale(plan, ctx.gym.taxRateBps, next, today));
    sale = { ...sale, startDate: shifted.startDate, endDate: shifted.endDate };
    // Memberships starting after the shifted one would overlap it too; start after the very last.
    const later = await overlappingMemberships(tx, args.memberId, sale.startDate, "9999-12-31", today);
    if (later.length) {
      const last = addDays(later.map((m) => m.endDate).sort().at(-1)!, 1);
      const again = withExtra(priceMembershipSale(plan, ctx.gym.taxRateBps, last, today));
      sale = { ...sale, startDate: again.startDate, endDate: again.endDate };
    }
  }

  const membershipId = createId();
  const bonusDays = extra ? diffDays(addDays(sale.startDate, plan.durationDays - 1), sale.endDate) : 0;
  await tx.membership.create({
    data: {
      id: membershipId,
      gymId: ctx.gym.id,
      memberId: args.memberId,
      planId: plan.id,
      startDate: fromDateString(sale.startDate),
      endDate: fromDateString(sale.endDate),
      // What this membership is worth (an upgrade's credit is part of it), for any later upgrade credit.
      priceMinor: args.priced ? args.priced.subtotalMinor : plan.priceMinor - discountMinor + extraPriceMinor,
      bonusDays,
      classCreditsRemaining: args.upgrade && args.upgrade.classCredits !== undefined ? args.upgrade.classCredits : sale.classCredits,
      isTest: !!args.isTest,
      changedFromId: args.upgrade?.fromMembershipId ?? null,
    },
    select: { id: true },
  });

  const invoiceNumber = await nextInvoiceNumber(tx, ctx);
  const invoice = await tx.invoice.create({
    data: {
      gymId: ctx.gym.id,
      number: invoiceNumber,
      description:
        (args.upgrade ? upgradeDescription(plan.name, args.upgrade, sale.startDate, formatMoneyFigure(creditMinor, ctx.gym.currency)) : `${plan.name} membership`) +
        (extra ? ` ${resolvedLabel(extra)}` : ""),
      memberId: args.memberId,
      membershipId,
      currency: ctx.gym.currency,
      subtotalMinor: sale.subtotalMinor,
      discountMinor,
      discountReason: args.discount?.reason ?? null,
      taxMinor: sale.taxMinor,
      totalMinor: sale.totalMinor,
      issuedAt: new Date(),
      dueDate: fromDateString(sale.dueDate),
      isTest: !!args.isTest,
      // A free sale (a 100% discount, or a ₹0 plan) has nothing to collect: paid as it is issued.
      ...(sale.totalMinor === 0 ? { status: "PAID" as const, paidAt: new Date() } : {}),
    },
    select: { id: true },
  });

  if (extra) await recordExtension(tx, ctx, { membershipId, kind: "SALE", extra, days: bonusDays, invoiceId: invoice.id });

  await onMembershipSold(tx, ctx, { memberId: args.memberId, membershipId, invoiceId: invoice.id, totalMinor: sale.totalMinor, planType: plan.type, planName: plan.name });

  const paidMinor = sale.totalMinor === 0 ? 0 : await payAtSale(tx, ctx, args.pay.recordedById, { id: invoice.id, memberId: args.memberId, totalMinor: sale.totalMinor, dueDate: sale.dueDate }, args.pay, meta, !!args.isTest);

  await recordAudit(tx, ctx, {
    action: "membership.sell",
    entityType: "Membership",
    entityId: membershipId,
    changes: {
      plan: plan.name,
      startDate: sale.startDate,
      endDate: sale.endDate,
      invoiceNumber,
      totalMinor: sale.totalMinor,
      paidMinor,
      ...(args.pay.method === "ONLINE" ? { via: "online" } : {}),
      ...(args.upgrade ? { upgradedFrom: args.upgrade.fromMembershipId, creditMinor, upgradeWay: args.upgrade.way } : {}),
      ...(extra ? { extra: resolvedLabel(extra), bonusDays, extraPriceMinor, ...(extra.belowMinimum ? { extraBelowMinimum: true, extraReason: extra.reason } : {}) } : {}),
      ...(args.discount
        ? { discountMinor, discountPercent: discountPercentLabel(discountMinor, plan.priceMinor), discountAboveLimit: args.discount.aboveLimit, discountReason: args.discount.reason }
        : {}),
    },
  }, meta);

  return { membershipId, invoiceId: invoice.id, invoiceNumber, totalMinor: sale.totalMinor, paidMinor, startDate: sale.startDate, endDate: sale.endDate, bonusDays };
}

/** The member's ACTIVE/FROZEN memberships (not cancelled by now) overlapping [start, end]. */
async function overlappingMemberships(tx: Tx, memberId: string, start: DateString, end: DateString, today: DateString) {
  const existing = await tx.membership.findMany({
    where: { memberId, status: { in: ["ACTIVE", "FROZEN"] }, endDate: { gte: fromDateString(start) } },
    include: { freezes: { select: { startDate: true, endDate: true } } },
  });
  return existing
    .map((m) => ({ ...m, startDate: toDateString(m.startDate), endDate: toDateString(m.endDate), freezes: m.freezes.map((f) => ({ startDate: toDateString(f.startDate), endDate: toDateString(f.endDate) })) }))
    .filter((rec) => membershipStateOn(rec, today) !== "cancelled" && rec.startDate <= end && rec.endDate >= start);
}
