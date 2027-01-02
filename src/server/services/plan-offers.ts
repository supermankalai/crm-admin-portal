import "server-only";
import { fromDateString, localDate } from "@/domain/dates";
import { offerPresets, offerStatus, type OfferPresetKey } from "@/domain/offers";
import { recordAudit } from "@/server/audit/tenant-audit";
import { NotFoundError, ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import type { PlanOfferInput } from "@/lib/validation/plans";
import { offerRecord } from "./members/extra-time";

/** Every plan's offers (not archived), with how many times each was used. */
export async function listPlanOffers(ctx: TenantContext) {
  assertCan(ctx, "plans.view");
  const today = localDate(new Date(), ctx.gym.timezone);
  return inTenant(ctx, async (tx) => {
    const offers = await tx.planOffer.findMany({
      where: { deletedAt: null, plan: { deletedAt: null } },
      include: { plan: { select: { id: true, name: true } } },
      orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
    });
    const used = await tx.membershipExtension.groupBy({ by: ["offerId"], where: { offerId: { in: offers.map((o) => o.id) } }, _count: { _all: true } });
    const usedBy = new Map(used.map((u) => [u.offerId, u._count._all]));
    return offers.map((o) => {
      const rec = offerRecord(o);
      return { ...rec, planId: o.planId, planName: o.plan.name, used: usedBy.get(o.id) ?? 0, status: offerStatus(rec, today) };
    });
  });
}

function offerData(input: PlanOfferInput) {
  return {
    planId: input.planId,
    name: input.name,
    extraCount: input.extraCount,
    extraUnit: input.extraUnit,
    extraPriceMinor: input.extraPrice,
    audiences: input.audiences,
    startsOn: input.startsOn ? fromDateString(input.startsOn) : null,
    endsOn: input.endsOn ? fromDateString(input.endsOn) : null,
    isActive: input.isActive,
  };
}

export async function savePlanOffer(ctx: TenantContext, input: PlanOfferInput, meta: RequestMeta) {
  assertCan(ctx, "plans.manage");
  return inTenant(ctx, async (tx) => {
    const plan = await tx.membershipPlan.findFirst({ where: { id: input.planId, deletedAt: null, type: { not: "TRIAL" } }, select: { id: true } });
    if (!plan) throw new ValidationError("Choose a plan.", { planId: ["Choose a plan."] });
    const data = offerData(input);
    if (input.offerId) {
      const before = await tx.planOffer.findFirst({ where: { id: input.offerId, deletedAt: null } });
      if (!before) throw new NotFoundError("Offer not found.");
      await tx.planOffer.update({ where: { id: before.id }, data, select: { id: true } });
      await recordAudit(tx, ctx, { action: "plan_offer.update", entityType: "PlanOffer", entityId: before.id, changes: { ...data, startsOn: input.startsOn, endsOn: input.endsOn } }, meta);
      return { id: before.id };
    }
    const created = await tx.planOffer.create({ data: { gymId: ctx.gym.id, ...data }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "plan_offer.create", entityType: "PlanOffer", entityId: created.id, changes: { ...data, startsOn: input.startsOn, endsOn: input.endsOn } }, meta);
    return created;
  });
}

/** Add one of the ready-made offers to a plan, priced for that plan. */
export async function addPresetOffer(ctx: TenantContext, planId: string, key: OfferPresetKey, meta: RequestMeta) {
  assertCan(ctx, "plans.manage");
  return inTenant(ctx, async (tx) => {
    const plan = await tx.membershipPlan.findFirst({ where: { id: planId, deletedAt: null, type: { not: "TRIAL" } }, select: { id: true, priceMinor: true, durationDays: true } });
    if (!plan) throw new NotFoundError("Plan not found.");
    const preset = offerPresets(plan).find((p) => p.key === key);
    if (!preset) throw new ValidationError("This ready-made offer doesn't fit this plan.");
    const created = await tx.planOffer.create({
      data: { gymId: ctx.gym.id, planId: plan.id, name: preset.name, extraCount: preset.extraCount, extraUnit: preset.extraUnit, extraPriceMinor: preset.extraPriceMinor, audiences: preset.audiences },
      select: { id: true },
    });
    await recordAudit(tx, ctx, { action: "plan_offer.create", entityType: "PlanOffer", entityId: created.id, changes: { preset: key, planId: plan.id } }, meta);
    return created;
  });
}

export async function setPlanOfferActive(ctx: TenantContext, offerId: string, isActive: boolean, meta: RequestMeta) {
  assertCan(ctx, "plans.manage");
  return inTenant(ctx, async (tx) => {
    const offer = await tx.planOffer.findFirst({ where: { id: offerId, deletedAt: null }, select: { id: true, isActive: true } });
    if (!offer) throw new NotFoundError("Offer not found.");
    await tx.planOffer.update({ where: { id: offer.id }, data: { isActive }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "plan_offer.update", entityType: "PlanOffer", entityId: offer.id, changes: { isActive: { from: offer.isActive, to: isActive } } }, meta);
  });
}

/** Archive: it disappears from Setup and sales; memberships that used it keep their days. */
export async function archivePlanOffer(ctx: TenantContext, offerId: string, meta: RequestMeta) {
  assertCan(ctx, "plans.manage");
  return inTenant(ctx, async (tx) => {
    const offer = await tx.planOffer.findFirst({ where: { id: offerId, deletedAt: null }, select: { id: true, name: true } });
    if (!offer) throw new NotFoundError("Offer not found.");
    await tx.planOffer.update({ where: { id: offer.id }, data: { deletedAt: new Date(), isActive: false }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "plan_offer.archive", entityType: "PlanOffer", entityId: offer.id, changes: { name: offer.name } }, meta);
  });
}

