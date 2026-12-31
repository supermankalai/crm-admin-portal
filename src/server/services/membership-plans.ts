import "server-only";
import { fromDateString, localDate } from "@/domain/dates";
import { recordAudit } from "@/server/audit/tenant-audit";
import { NotFoundError, ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import type { MembershipPlanInput } from "@/lib/validation/plans";
import { SELL_ONLINE_PROBLEM_TEXT, sellOnlineProblem } from "@/domain/online-pay";
import { UPGRADE_CREDITS, type UpgradeCreditWay } from "@/domain/plan-change";

const NAME_TAKEN = "A plan with this name already exists.";

export async function listMembershipPlans(ctx: TenantContext, { includeArchived = false } = {}) {
  assertCan(ctx, "plans.view");
  return inTenant(ctx, async (tx) => {
    const plans = await tx.membershipPlan.findMany({
      // The built-in free trial (docs/MARKETING.md) is managed from Marketing, never sold or edited here.
      where: includeArchived ? { type: { not: "TRIAL" } } : { deletedAt: null, type: { not: "TRIAL" } },
      orderBy: [{ deletedAt: { sort: "desc", nulls: "first" } }, { isActive: "desc" }, { priceMinor: "asc" }],
    });
    const today = fromDateString(localDate(new Date(), ctx.gym.timezone));
    const usage = await tx.membership.groupBy({
      by: ["planId"],
      where: { endDate: { gte: today }, status: { in: ["ACTIVE", "FROZEN"] } },
      _count: { _all: true },
    });
    const activeByPlan = new Map(usage.map((u) => [u.planId, u._count._all]));
    return plans.map((p) => ({ ...p, activeMemberships: activeByPlan.get(p.id) ?? 0 }));
  });
}

/**
 * Whether the plan is ticked "Sell online" after this save. Left out (older callers), the plan keeps
 * its tick. Inactive plans are never sold online, so they're saved unticked; any other reason a
 * ticked plan can't be sold online is refused.
 */
function sellOnlineFor(ctx: TenantContext, input: MembershipPlanInput, current: boolean): boolean {
  const wanted = input.sellOnline ?? current;
  if (!wanted || !input.isActive) return false;
  const problem = sellOnlineProblem({ type: input.type, isActive: input.isActive, priceMinor: input.price }, ctx.gym.taxRateBps, ctx.gym.currency);
  if (!problem) return true;
  if (input.sellOnline === undefined) return false;
  throw new ValidationError(SELL_ONLINE_PROBLEM_TEXT[problem], { sellOnline: [SELL_ONLINE_PROBLEM_TEXT[problem]] });
}

type KeptSettings = {
  maxDiscountPct: number;
  allowUpgrade: boolean;
  allowTransfer: boolean;
  transferFeeMinor: number;
  transferMinDaysLeft: number;
  maxTransfers: number;
  upgradeCredits: UpgradeCreditWay[];
  upgradeDefault: UpgradeCreditWay;
  allowCustomExtend: boolean;
  extendMinMonthMinor: number;
};
/** A new plan's settings for the fields a caller may leave out (the database defaults). */
const NEW_PLAN: KeptSettings = {
  maxDiscountPct: 0,
  allowUpgrade: true,
  allowTransfer: false,
  transferFeeMinor: 0,
  transferMinDaysLeft: 30,
  maxTransfers: 1,
  upgradeCredits: ["UNUSED_DAYS", "FROM_START"],
  upgradeDefault: "UNUSED_DAYS",
  allowCustomExtend: true,
  extendMinMonthMinor: 0,
};

/**
 * The ways kept consistent when only one is sent: the default must be one of the ways, so a list
 * without the current default moves it to the list's first.
 */
function upgradeWays(input: MembershipPlanInput, current: KeptSettings) {
  const upgradeCredits = input.upgradeCredits ? UPGRADE_CREDITS.filter((w) => input.upgradeCredits!.includes(w)) : current.upgradeCredits;
  const wanted = input.upgradeDefault ?? current.upgradeDefault;
  if (input.upgradeDefault && !upgradeCredits.includes(input.upgradeDefault)) {
    throw new ValidationError("Tick this way too, or pick another to start with", { upgradeDefault: ["Tick this way too, or pick another to start with"] });
  }
  return { upgradeCredits, upgradeDefault: upgradeCredits.includes(wanted) ? wanted : upgradeCredits[0] };
}

/** `current`: the plan's settings today (defaults for a new plan), kept for any field the caller leaves out. */
function planData(input: MembershipPlanInput, current: KeptSettings) {
  return {
    name: input.name,
    description: input.description,
    type: input.type,
    priceMinor: input.price,
    durationDays: input.durationDays,
    classCredits: input.classCredits,
    allowFreeze: input.allowFreeze,
    maxFreezeDays: input.maxFreezeDays,
    cancellationNoticeDays: input.cancellationNoticeDays,
    cancellationFeeMinor: input.cancellationFee,
    maxDiscountPct: input.maxDiscountPct ?? current.maxDiscountPct,
    allowUpgrade: input.allowUpgrade ?? current.allowUpgrade,
    allowTransfer: input.allowTransfer ?? current.allowTransfer,
    transferFeeMinor: input.transferFee ?? current.transferFeeMinor,
    transferMinDaysLeft: input.transferMinDaysLeft ?? current.transferMinDaysLeft,
    maxTransfers: input.maxTransfers ?? current.maxTransfers,
    ...upgradeWays(input, current),
    allowCustomExtend: input.allowCustomExtend ?? current.allowCustomExtend,
    extendMinMonthMinor: input.extendMinMonth ?? current.extendMinMonthMinor,
    isActive: input.isActive,
  };
}

function mapNameConflict(error: unknown): never {
  if (error instanceof Error && error.message.includes("nameKey")) throw new ValidationError(NAME_TAKEN, { name: [NAME_TAKEN] });
  throw error;
}

export async function createMembershipPlan(ctx: TenantContext, input: MembershipPlanInput, meta: RequestMeta) {
  assertCan(ctx, "plans.manage");
  try {
    return await inTenant(ctx, async (tx) => {
      const data = { ...planData(input, NEW_PLAN), sellOnline: sellOnlineFor(ctx, input, false) };
      const plan = await tx.membershipPlan.create({ data: { gymId: ctx.gym.id, ...data }, select: { id: true } });
      await recordAudit(tx, ctx, { action: "plan.create", entityType: "MembershipPlan", entityId: plan.id, changes: data }, meta);
      return plan;
    });
  } catch (error) {
    mapNameConflict(error);
  }
}

/**
 * Editing a plan changes it for future sales only: existing memberships keep the price they
 * were sold at (Membership.priceMinor is a snapshot).
 */
export async function updateMembershipPlan(ctx: TenantContext, planId: string, input: MembershipPlanInput, meta: RequestMeta) {
  assertCan(ctx, "plans.manage");
  try {
    return await inTenant(ctx, async (tx) => {
      const before = await tx.membershipPlan.findFirst({ where: { id: planId, deletedAt: null, type: { not: "TRIAL" } } });
      if (!before) throw new NotFoundError("Plan not found.");
      const data = { ...planData(input, before), sellOnline: sellOnlineFor(ctx, input, before.sellOnline) };
      await tx.membershipPlan.update({ where: { id: planId }, data, select: { id: true } });
      const changes = Object.fromEntries(
        (Object.keys(data) as (keyof typeof data)[]).filter((k) => before[k] !== data[k]).map((k) => [k, { from: before[k], to: data[k] }])
      );
      await recordAudit(tx, ctx, { action: "plan.update", entityType: "MembershipPlan", entityId: planId, changes }, meta);
      return { id: planId };
    });
  } catch (error) {
    mapNameConflict(error);
  }
}

/** Archive (soft delete). Existing memberships on the plan are unaffected. */
export async function archiveMembershipPlan(ctx: TenantContext, planId: string, meta: RequestMeta) {
  assertCan(ctx, "plans.manage");
  return inTenant(ctx, async (tx) => {
    const plan = await tx.membershipPlan.findFirst({ where: { id: planId, deletedAt: null, type: { not: "TRIAL" } }, select: { id: true, name: true } });
    if (!plan) throw new NotFoundError("Plan not found.");
    await tx.membershipPlan.update({ where: { id: planId }, data: { deletedAt: new Date(), isActive: false, sellOnline: false }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "plan.archive", entityType: "MembershipPlan", entityId: planId, changes: { name: plan.name } }, meta);
  });
}
