import "server-only";
import { createId } from "@paralleldrive/cuid2";
import { addDays, diffDays, fromDateString, toDateString, type DateString } from "@/domain/dates";
import { canExceedDiscountLimit, discountLimitMinor, discountProblem } from "@/domain/billing";
import { freezeDaysUsed, membershipStateOn } from "@/domain/membership";
import { formatMoneyFigure, invoiceTotals } from "@/domain/money";
import {
  planTransfer,
  planUpgrade,
  UPGRADE_CREDIT_LABELS,
  UPGRADE_CREDIT_MANAGERS_ONLY,
  UPGRADE_CREDITS,
  upgradeCredit,
  type ChangingMembership,
  type UpgradeCreditWay,
} from "@/domain/plan-change";
import { recordAudit } from "@/server/audit/tenant-audit";
import type { Tx } from "@/server/db/context";
import { NotFoundError, ValidationError } from "@/server/errors";
import { assertWithinLimit } from "@/server/plan/limits";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import type { TransferMembershipInput, UpgradeMembershipInput } from "@/lib/validation/payments";
import { discountProblemText, recordMembershipSale } from "../billing/sell";
import { nextInvoiceNumber, payAtSale } from "../billing/shared";
import { endTrialsBefore, onMembershipSold } from "../marketing/tracking";
import { cancelQueued, reminderKeys } from "../whatsapp/queue";
import { insertMember } from "./commands";
import { rule } from "./memberships";
import { todayFor, visibilityWhere } from "./shared";

/**
 * Upgrading a membership to a plan that costs more, and transferring its days to another person.
 * The old membership ends early with an end reason (UPGRADED / TRANSFERRED), so reports don't
 * count the member as leaving. Each change is one transaction.
 */

const PLAN_SELECT = {
  id: true,
  name: true,
  type: true,
  priceMinor: true,
  classCredits: true,
  allowUpgrade: true,
  allowTransfer: true,
  transferFeeMinor: true,
  transferMinDaysLeft: true,
  maxTransfers: true,
  upgradeCredits: true,
  upgradeDefault: true,
} as const;

/** Load a membership the caller may see, locked for the change. */
async function loadChanging(tx: Tx, ctx: TenantContext, membershipId: string, lock: boolean) {
  if (lock) await tx.$queryRaw`SELECT id FROM "Membership" WHERE id = ${membershipId} FOR UPDATE`;
  const row = await tx.membership.findFirst({
    where: { id: membershipId, member: visibilityWhere(ctx) },
    include: {
      member: { select: { id: true, firstName: true, lastName: true, memberNumber: true } },
      plan: { select: PLAN_SELECT },
      freezes: { select: { startDate: true, endDate: true } },
    },
  });
  if (!row) throw new NotFoundError("Membership not found.");
  const changing: ChangingMembership = {
    id: row.id,
    status: row.status,
    startDate: toDateString(row.startDate),
    endDate: toDateString(row.endDate),
    cancelledAt: row.cancelledAt,
    freezes: row.freezes.map((f) => ({ startDate: toDateString(f.startDate), endDate: toDateString(f.endDate) })),
    freezeDaysCarried: row.freezeDaysCarried,
    priceMinor: row.priceMinor,
    classCreditsRemaining: row.classCreditsRemaining,
    transferCount: row.transferCount,
    plan: row.plan,
  };
  return { row, changing };
}

/** Money still owed on this membership's invoices. */
async function dueOn(tx: Tx, membershipId: string): Promise<number> {
  const open = await tx.invoice.findMany({ where: { membershipId, status: "OPEN", deletedAt: null }, select: { totalMinor: true, amountPaidMinor: true } });
  return open.reduce((sum, i) => sum + Math.max(i.totalMinor - i.amountPaidMinor, 0), 0);
}

/** A renewal already booked after this membership. */
async function bookedAfter(tx: Tx, memberId: string, membershipId: string, today: DateString) {
  const later = await tx.membership.findFirst({
    where: { memberId, id: { not: membershipId }, status: { in: ["ACTIVE", "FROZEN"] }, startDate: { gt: fromDateString(today) }, plan: { type: { not: "TRIAL" } } },
    orderBy: { startDate: "asc" },
    select: { startDate: true, plan: { select: { name: true } } },
  });
  return later ? { planName: later.plan.name, startDate: toDateString(later.startDate) } : null;
}

/** What blocks any change before the plan rules: money owed, or a renewal booked after it. */
async function blockers(tx: Tx, ctx: TenantContext, row: { id: string; memberId: string }, today: DateString): Promise<string | null> {
  const due = await dueOn(tx, row.id);
  if (due > 0) return `${formatMoneyFigure(due, ctx.gym.currency)} is still due on this membership. Collect it first (Money → Pending payments).`;
  const later = await bookedAfter(tx, row.memberId, row.id, today);
  if (later) return `${later.planName} is already booked from ${later.startDate}. Cancel that first.`;
  return null;
}

/**
 * End the old membership early. Used for some days: it ends yesterday (expired, with the reason).
 * Started today, so never used: cancelled, its end date left on its start day (DB constraint).
 */
async function endEarly(tx: Tx, id: string, how: { unused: boolean; endDate: DateString; reason: "UPGRADED" | "TRANSFERRED"; note: string }) {
  await tx.membership.update({
    where: { id },
    data: how.unused
      ? { status: "CANCELLED", cancelledAt: new Date(), cancelReason: how.note, endReason: how.reason }
      : { status: "EXPIRED", endDate: fromDateString(how.endDate), endReason: how.reason },
    select: { id: true },
  });
}

// ─────────────────────────────── Upgrade ───────────────────────────────

/** Full credit gives the used days away: owners and managers only, like a discount over the limit. */
function wayProblem(ctx: TenantContext, way: UpgradeCreditWay): string | null {
  return UPGRADE_CREDIT_MANAGERS_ONLY.includes(way) && !canExceedDiscountLimit(ctx.role) ? `Only owners and managers can use “${UPGRADE_CREDIT_LABELS[way]}”.` : null;
}

type TargetPlan = { id: string; priceMinor: number; type: string; durationDays: number; classCredits: number | null };

/** What one way gives for one plan, or why it can't be used. */
function previewWay(ctx: TenantContext, changing: ChangingMembership, target: TargetPlan, today: DateString, way: UpgradeCreditWay) {
  try {
    const r = rule(() => planUpgrade(changing, { ...target, isActive: true }, today, way));
    return { creditMinor: r.creditMinor, startDate: r.startDate, endDate: r.endDate, classCredits: r.classCredits, problem: wayProblem(ctx, way) };
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    return { creditMinor: 0, startDate: today, endDate: today, classCredits: null, problem: error.message };
  }
}

/** For the upgrade page: the membership, the ways its plan allows, and what each gives for each plan. */
export async function upgradeOptions(ctx: TenantContext, membershipId: string) {
  assertCan(ctx, "payments.record");
  const today = todayFor(ctx);
  return inTenant(ctx, async (tx) => {
    const { row, changing } = await loadChanging(tx, ctx, membershipId, false);
    const plans = await tx.membershipPlan.findMany({
      where: { deletedAt: null, isActive: true, type: { not: "TRIAL" }, priceMinor: { gt: row.plan.priceMinor } },
      orderBy: { priceMinor: "asc" },
      select: { id: true, name: true, type: true, priceMinor: true, durationDays: true, classCredits: true, maxDiscountPct: true },
    });
    const ways = UPGRADE_CREDITS.filter((w) => row.plan.upgradeCredits.includes(w));
    let blocked = await blockers(tx, ctx, row, today);
    if (!blocked) {
      try {
        // Any plan and way would do: these checks are about the membership itself.
        rule(() => planUpgrade(changing, { id: "", priceMinor: Number.MAX_SAFE_INTEGER, type: "MONTHLY", isActive: true, durationDays: 36_500, classCredits: null }, today, ways[0]));
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error;
        blocked = error.message;
      }
    }
    if (!blocked && plans.length === 0) blocked = `No plan on sale costs more than ${row.plan.name}.`;
    const usable = ways.filter((w) => !wayProblem(ctx, w));
    if (!blocked && usable.length === 0) blocked = `${row.plan.name} only allows upgrades an owner or manager can give.`;
    const unused = upgradeCredit(changing, today);
    return {
      today,
      member: { id: row.member.id, name: `${row.member.firstName} ${row.member.lastName}`, firstName: row.member.firstName },
      current: {
        id: row.id,
        planName: row.plan.name,
        planPriceMinor: row.plan.priceMinor,
        paidMinor: row.priceMinor,
        startDate: changing.startDate,
        endDate: changing.endDate,
        /** Days paid for: the whole length less any freeze days (those were free). */
        paidDays: diffDays(changing.startDate, changing.endDate) + 1 - freezeDaysUsed({ freezes: changing.freezes }),
        classCredits: row.plan.classCredits,
        classesLeft: row.classCreditsRemaining,
        ...unused,
      },
      ways: ways.map((way) => ({ way, label: UPGRADE_CREDIT_LABELS[way], managersOnly: UPGRADE_CREDIT_MANAGERS_ONLY.includes(way) })),
      defaultWay: usable.includes(row.plan.upgradeDefault) ? row.plan.upgradeDefault : (usable[0] ?? ways[0]),
      plans: plans.map((p) => ({ ...p, ways: Object.fromEntries(ways.map((w) => [w, previewWay(ctx, changing, p, today, w)])) as Record<UpgradeCreditWay, ReturnType<typeof previewWay>> })),
      blocked,
    };
  });
}

export async function upgradeMembership(ctx: TenantContext, input: UpgradeMembershipInput, meta: RequestMeta) {
  assertCan(ctx, "payments.record");
  if (!ctx.staffId) throw new ValidationError("Only staff can upgrade memberships.");
  const staffId = ctx.staffId;
  const today = todayFor(ctx);
  const way = input.credit;
  const notAllowed = wayProblem(ctx, way);
  if (notAllowed) throw new ValidationError(notAllowed, { credit: [notAllowed] });
  return inTenant(ctx, async (tx) => {
    const { row, changing } = await loadChanging(tx, ctx, input.membershipId, true);
    const target = await tx.membershipPlan.findFirst({ where: { id: input.planId, deletedAt: null } });
    if (!target) throw new ValidationError("Choose a plan that is on sale.", { planId: ["Choose a plan that is on sale."] });
    const plan = rule(() => planUpgrade(changing, target, today, way));
    const blocked = await blockers(tx, ctx, row, today);
    if (blocked) throw new ValidationError(blocked);

    const discountMinor = input.discountMinor ?? 0;
    const problem = discountProblem({ priceMinor: target.priceMinor, discountMinor, maxDiscountPct: target.maxDiscountPct, canExceed: canExceedDiscountLimit(ctx.role) });
    if (problem) {
      const text = discountProblemText(problem, target, ctx.gym.currency);
      throw new ValidationError(text, { discount: [text] });
    }
    if (discountMinor + plan.creditMinor > target.priceMinor) {
      const text = "The discount can't be more than what's left to pay after the credit.";
      throw new ValidationError(text, { discount: [text] });
    }

    const note = way === "FROM_START" ? `Upgraded to ${target.name} from its first day` : `Upgraded to ${target.name}`;
    await endEarly(tx, row.id, { unused: plan.oldUnused, endDate: plan.oldEndDate, reason: "UPGRADED", note });
    await cancelQueued(tx, ctx.gym.id, { dedupePrefix: reminderKeys(row.id) }, "upgraded");
    const discount = discountMinor > 0 ? { minor: discountMinor, reason: input.discountReason ?? null, aboveLimit: discountMinor > discountLimitMinor(target.priceMinor, target.maxDiscountPct) } : undefined;
    const sale = await recordMembershipSale(
      tx,
      ctx,
      {
        memberId: row.memberId,
        plan: target,
        startDate: plan.startDate,
        today,
        discount,
        upgrade: { creditMinor: plan.creditMinor, fromMembershipId: row.id, fromPlanName: row.plan.name, way, classCredits: plan.classCredits },
        pay: { ...input, recordedById: staffId },
      },
      meta
    );
    await recordAudit(tx, ctx, {
      action: "membership.upgrade",
      entityType: "Membership",
      entityId: row.id,
      changes: {
        from: row.plan.name,
        to: target.name,
        way,
        newMembershipId: sale.membershipId,
        creditMinor: plan.creditMinor,
        creditBasis: plan.basis,
        endDate: { from: changing.endDate, to: plan.oldEndDate },
      },
    }, meta);
    return { ...sale, memberId: row.memberId, creditMinor: plan.creditMinor };
  });
}

// ─────────────────────────────── Transfer ───────────────────────────────

/** For the transfer page: the membership, what moves, the fee, and why it can't be transferred (if so). */
export async function transferOptions(ctx: TenantContext, membershipId: string) {
  assertCan(ctx, "members.edit");
  const today = todayFor(ctx);
  return inTenant(ctx, async (tx) => {
    const { row, changing } = await loadChanging(tx, ctx, membershipId, false);
    let blocked = await blockers(tx, ctx, row, today);
    let plan: ReturnType<typeof planTransfer> | null = null;
    try {
      plan = rule(() => planTransfer(changing, today));
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      blocked ??= error.message;
    }
    const freezePolicy = await tx.membershipPlan.findUniqueOrThrow({ where: { id: row.planId }, select: { allowFreeze: true, maxFreezeDays: true } });
    return {
      today,
      member: { id: row.member.id, name: `${row.member.firstName} ${row.member.lastName}`, firstName: row.member.firstName },
      current: {
        id: row.id,
        planName: row.plan.name,
        startDate: changing.startDate,
        endDate: changing.endDate,
        daysLeft: plan?.daysLeft ?? null,
        classCredits: changing.classCreditsRemaining,
        freezeDaysLeft: freezePolicy.allowFreeze ? Math.max(freezePolicy.maxFreezeDays - (plan?.freezeDaysUsed ?? 0), 0) : null,
        maxFreezeDays: freezePolicy.allowFreeze ? freezePolicy.maxFreezeDays : null,
      },
      rules: { feeMinor: row.plan.transferFeeMinor, minDaysLeft: row.plan.transferMinDaysLeft, maxTransfers: row.plan.maxTransfers, transfersSoFar: row.transferCount },
      blocked,
    };
  });
}

export async function transferMembership(ctx: TenantContext, input: TransferMembershipInput, meta: RequestMeta) {
  assertCan(ctx, "members.edit");
  assertCan(ctx, "payments.record");
  if (!ctx.staffId) throw new ValidationError("Only staff can transfer memberships.");
  const staffId = ctx.staffId;
  const today = todayFor(ctx);
  return inTenant(ctx, async (tx) => {
    const { row, changing } = await loadChanging(tx, ctx, input.membershipId, true);
    const plan = rule(() => planTransfer(changing, today));
    const blocked = await blockers(tx, ctx, row, today);
    if (blocked) throw new ValidationError(blocked);

    const receiver = input.to.kind === "member" ? await existingReceiver(tx, ctx, input.to.memberId, row.memberId, today) : await newReceiver(tx, ctx, input.to, meta);
    await endTrialsBefore(tx, receiver.id, today);

    await endEarly(tx, row.id, { unused: plan.giverUnused, endDate: plan.giverEndDate, reason: "TRANSFERRED", note: `Transferred to ${receiver.name}` });
    await cancelQueued(tx, ctx.gym.id, { dedupePrefix: reminderKeys(row.id) }, "transferred");

    const newMembershipId = createId();
    await tx.membership.create({
      data: {
        id: newMembershipId,
        gymId: ctx.gym.id,
        memberId: receiver.id,
        planId: row.planId,
        startDate: fromDateString(plan.receiverStart),
        endDate: fromDateString(plan.receiverEnd),
        // Given, not bought: nothing to credit on a later upgrade.
        priceMinor: 0,
        classCreditsRemaining: plan.classCredits,
        changedFromId: row.id,
        transferCount: plan.transferCount,
        freezeDaysCarried: plan.freezeDaysUsed,
      },
      select: { id: true },
    });

    let fee: { invoiceId: string; number: number; totalMinor: number; paidMinor: number } | null = null;
    if (plan.feeMinor > 0) {
      const payerId = input.feePaidBy === "giver" ? row.memberId : receiver.id;
      const totals = invoiceTotals(plan.feeMinor, ctx.gym.taxRateBps);
      const number = await nextInvoiceNumber(tx, ctx);
      const dueDate = addDays(today, 7);
      const invoice = await tx.invoice.create({
        data: {
          gymId: ctx.gym.id,
          number,
          description: `Transfer fee — ${row.plan.name}`,
          memberId: payerId,
          membershipId: input.feePaidBy === "giver" ? row.id : newMembershipId,
          currency: ctx.gym.currency,
          ...totals,
          issuedAt: new Date(),
          dueDate: fromDateString(dueDate),
        },
        select: { id: true },
      });
      const paidMinor = await payAtSale(tx, ctx, staffId, { id: invoice.id, memberId: payerId, totalMinor: totals.totalMinor, dueDate }, input, meta);
      fee = { invoiceId: invoice.id, number, totalMinor: totals.totalMinor, paidMinor };
    }

    // The person getting the days is now a member: a trial visitor flips, an open lead is marked joined.
    await onMembershipSold(tx, ctx, {
      memberId: receiver.id,
      membershipId: newMembershipId,
      invoiceId: input.feePaidBy === "receiver" ? (fee?.invoiceId ?? null) : null,
      totalMinor: input.feePaidBy === "receiver" ? (fee?.totalMinor ?? 0) : 0,
      planType: row.plan.type,
      planName: row.plan.name,
    });

    await recordAudit(tx, ctx, {
      action: "membership.transfer",
      entityType: "Membership",
      entityId: row.id,
      changes: {
        toMemberId: receiver.id,
        newMember: receiver.created,
        newMembershipId,
        daysLeft: plan.daysLeft,
        endDate: { from: changing.endDate, to: plan.giverEndDate },
        feeMinor: plan.feeMinor,
        feePaidBy: plan.feeMinor > 0 ? input.feePaidBy : null,
        feeInvoiceNumber: fee?.number ?? null,
      },
    }, meta);
    return { giverId: row.memberId, newMembershipId, receiverId: receiver.id, receiverName: receiver.name, daysLeft: plan.daysLeft, endDate: plan.receiverEnd, fee };
  });
}

/** An existing member taking the days: someone else, visible to the caller, with no membership of their own now or booked. */
async function existingReceiver(tx: Tx, ctx: TenantContext, memberId: string, giverId: string, today: DateString) {
  if (memberId === giverId) throw new ValidationError("Pick someone other than the member giving the days.", { to: ["Pick someone else"] });
  const m = await tx.member.findFirst({ where: { id: memberId, ...visibilityWhere(ctx) }, select: { id: true, firstName: true, lastName: true, prospect: true } });
  if (!m) throw new NotFoundError("Member not found.");
  const name = `${m.firstName} ${m.lastName}`;
  const theirs = await tx.membership.findMany({
    where: { memberId: m.id, status: { in: ["ACTIVE", "FROZEN"] }, endDate: { gte: fromDateString(today) }, plan: { type: { not: "TRIAL" } } },
    select: { id: true, status: true, startDate: true, endDate: true, cancelledAt: true, freezes: { select: { startDate: true, endDate: true } } },
  });
  const current = theirs
    .map((s) => ({ ...s, startDate: toDateString(s.startDate), endDate: toDateString(s.endDate), freezes: s.freezes.map((f) => ({ startDate: toDateString(f.startDate), endDate: toDateString(f.endDate) })) }))
    .filter((s) => membershipStateOn(s, today) !== "cancelled");
  if (current.length) {
    const until = current.map((s) => s.endDate).sort().at(-1)!;
    throw new ValidationError(`${name} already has a membership until ${until}. Only someone without one can take a transfer.`, { to: ["Already has a membership"] });
  }
  // A trial visitor becomes a member: they need a place under the plan's member limit.
  if (m.prospect) await assertWithinLimit(ctx, tx, "members");
  return { id: m.id, name, created: false };
}

/** A new person taking the days: added as a member in the same transaction. */
async function newReceiver(tx: Tx, ctx: TenantContext, to: Extract<TransferMembershipInput["to"], { kind: "new" }>, meta: RequestMeta) {
  assertCan(ctx, "members.create");
  const created = await insertMember(
    tx,
    ctx,
    { firstName: to.firstName, lastName: to.lastName, phone: to.phone, email: null, address: null, emergencyContact: { name: null, phone: null, relation: null }, dateOfBirth: null, healthNotes: null, gender: null, whatsappOptIn: to.whatsappOptIn },
    meta
  );
  return { id: created.id, name: `${to.firstName} ${to.lastName}`, created: true };
}
