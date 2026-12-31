import "server-only";
import { addDays, formatDate, fromDateString, toDateString, type DateString } from "@/domain/dates";
import { formatMemberNumber } from "@/domain/member-search";
import { currentMembership, freezeDaysUsed, MembershipRuleError, planFreezeFrom, type MembershipRecord } from "@/domain/membership";
import { dedupeKey, freezeApprovedText, freezeDeclinedText } from "@/domain/notifications";
import { FREEZE_REASON_LABELS, type FreezeReason, type FreezeRequestInput } from "@/lib/validation/guest-freeze";
import { recordAudit, recordMemberAudit } from "@/server/audit/tenant-audit";
import type { Tx } from "@/server/db/context";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { inAppChannel } from "@/server/notifications";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, assertWritable, inTenant } from "@/server/tenant/guards";
import { inMember, inMemberAction, type MemberContext } from "@/server/tenant/member";
import type { TenantContext } from "@/server/tenant/types";
import { assertMemberWritable } from "../fitness/common";
import { today } from "../member-app";
import { loadForChange, rule } from "./memberships";
import { todayFor } from "./shared";

/**
 * Freeze requests (docs/superpowers/specs/2026-12-29-guest-pass-freeze-design.md): a member asks
 * from the app, an owner or manager (members.edit) approves or declines. Approving makes the same
 * freeze staff make by hand, from the asked day (or today, if that day has passed).
 */

const MEMBERSHIP_SELECT = {
  id: true,
  status: true,
  startDate: true,
  endDate: true,
  cancelledAt: true,
  freezeDaysCarried: true,
  plan: { select: { name: true, allowFreeze: true, maxFreezeDays: true } },
  freezes: { select: { startDate: true, endDate: true }, orderBy: { startDate: "asc" as const } },
} as const;

type MembershipRow = {
  id: string;
  status: MembershipRecord["status"];
  startDate: Date;
  endDate: Date;
  cancelledAt: Date | null;
  freezeDaysCarried: number;
  plan: { name: string; allowFreeze: boolean; maxFreezeDays: number };
  freezes: { startDate: Date; endDate: Date }[];
};

const toRecord = (m: MembershipRow): MembershipRecord => ({
  id: m.id,
  status: m.status,
  startDate: toDateString(m.startDate),
  endDate: toDateString(m.endDate),
  cancelledAt: m.cancelledAt,
  freezes: m.freezes.map((f) => ({ startDate: toDateString(f.startDate), endDate: toDateString(f.endDate) })),
  freezeDaysCarried: m.freezeDaysCarried,
});

export type PendingRequestView = { id: string; startDate: DateString; days: number; reason: FreezeReason; note: string | null; newEndDate: DateString; createdAt: string };

export type MemberFreezeInfo = {
  /** The plan the request would be for, or null when there's nothing to freeze. */
  membership: { id: string; planName: string; endDate: DateString; maxDays: number; usedDays: number } | null;
  /** Why a request can't be sent now, in the member's words (null: it can). */
  blocked: string | null;
  pending: PendingRequestView | null;
  /** The freeze happening now or the next one planned. */
  frozen: { from: DateString; to: DateString } | null;
};

const pendingView = (r: { id: string; startDate: Date; days: number; reason: FreezeReason; note: string | null; createdAt: Date }, endDate: DateString): PendingRequestView => ({
  id: r.id,
  startDate: toDateString(r.startDate),
  days: r.days,
  reason: r.reason,
  note: r.note,
  newEndDate: addDays(endDate, r.days),
  createdAt: r.createdAt.toISOString(),
});

/** The member's plan as far as freezing goes: what they may ask for, and what is waiting. */
export async function memberFreezeInfo(ctx: MemberContext): Promise<MemberFreezeInfo> {
  const day = today(ctx);
  return inMember(ctx, async (tx) => {
    const rows = (await tx.membership.findMany({ where: { memberId: ctx.memberId }, orderBy: { startDate: "desc" }, take: 20, select: MEMBERSHIP_SELECT })) as MembershipRow[];
    const current = currentMembership(rows.map((m) => ({ ...toRecord(m), row: m })), day);
    if (!current) return { membership: null, blocked: "You don't have a plan to freeze.", pending: null, frozen: null };
    const m = current.row;
    const pending = await tx.freezeRequest.findFirst({ where: { membershipId: m.id, status: "PENDING" }, select: { id: true, startDate: true, days: true, reason: true, note: true, createdAt: true } });
    const freeze = current.freezes.find((f) => f.startDate <= day && f.endDate >= day) ?? current.freezes.find((f) => f.startDate > day) ?? null;
    const blocked = !m.plan.allowFreeze
      ? "Your plan can't be frozen. Talk to the front desk."
      : current.cancelledAt
        ? "Your plan is ending, so it can't be frozen."
        : pending
          ? "You've already asked. Cancel that request to ask again."
          : null;
    return {
      membership: { id: m.id, planName: m.plan.name, endDate: current.endDate, maxDays: m.plan.maxFreezeDays, usedDays: freezeDaysUsed(current) },
      blocked,
      pending: pending ? pendingView(pending, current.endDate) : null,
      frozen: freeze ? { from: freeze.startDate, to: freeze.endDate } : null,
    };
  });
}

/** Ask for a freeze. Asking for more than the plan's days left is allowed: staff see it and decide. */
export async function requestFreeze(ctx: MemberContext, input: FreezeRequestInput, meta: RequestMeta): Promise<PendingRequestView> {
  assertMemberWritable(ctx);
  const day = today(ctx);
  return inMemberAction(ctx, async (tx) => {
    const rows = (await tx.membership.findMany({ where: { memberId: ctx.memberId }, orderBy: { startDate: "desc" }, take: 20, select: MEMBERSHIP_SELECT })) as MembershipRow[];
    const current = currentMembership(rows.map((m) => ({ ...toRecord(m), row: m })), day);
    if (!current) throw new ValidationError("You don't have a plan to freeze.");
    rule(() => planFreezeFrom(current, current.row.plan, day, input.startDate, input.days, { allowOverLimit: true }));
    if (await tx.freezeRequest.count({ where: { membershipId: current.id, status: "PENDING" } })) {
      throw new ValidationError("You've already asked. Cancel that request to ask again.");
    }
    const r = await tx.freezeRequest.create({
      data: { gymId: ctx.gym.id, memberId: ctx.memberId, membershipId: current.id, startDate: fromDateString(input.startDate), days: input.days, reason: input.reason, note: input.note },
      select: { id: true, startDate: true, days: true, reason: true, note: true, createdAt: true },
    });
    await recordMemberAudit(tx, ctx, { action: "freeze_request.create", entityType: "FreezeRequest", entityId: r.id, changes: { startDate: input.startDate, days: input.days, reason: input.reason } }, meta);
    return pendingView(r, current.endDate);
  });
}

export async function cancelFreezeRequest(ctx: MemberContext, requestId: string, meta: RequestMeta): Promise<{ ok: true }> {
  return inMemberAction(ctx, async (tx) => {
    const r = await tx.freezeRequest.updateMany({ where: { id: requestId, memberId: ctx.memberId, status: "PENDING" }, data: { status: "CANCELLED" } });
    if (!r.count) {
      const exists = await tx.freezeRequest.findFirst({ where: { id: requestId, memberId: ctx.memberId }, select: { status: true } });
      if (!exists) throw new NotFoundError("Request not found.");
      throw new ValidationError(exists.status === "APPROVED" ? "This freeze was already approved. Talk to the front desk." : "This request isn't waiting any more.");
    }
    await recordMemberAudit(tx, ctx, { action: "freeze_request.cancel", entityType: "FreezeRequest", entityId: requestId }, meta);
    return { ok: true as const };
  });
}

// ─────────────────────────────── Staff ───────────────────────────────

export type StaffFreezeRequestView = {
  id: string;
  memberId: string;
  memberName: string;
  memberNumber: string;
  planName: string;
  startDate: DateString;
  days: number;
  reason: FreezeReason;
  reasonLabel: string;
  note: string | null;
  createdAt: string;
  endDate: DateString;
  newEndDate: DateString;
  maxDays: number;
  usedDays: number;
  /** More than the plan's freeze days left: approving still works. */
  overLimit: boolean;
  /** Why approving would fail now (the plan changed, another freeze overlaps…), or null. */
  problem: string | null;
};

/** The freeze as it would be approved today: a start that has passed moves to today. */
function planFor(r: { startDate: Date; days: number }, m: MembershipRecord, policy: { allowFreeze: boolean; maxFreezeDays: number }, day: DateString) {
  const asked = toDateString(r.startDate);
  return planFreezeFrom(m, policy, day, asked < day ? day : asked, r.days, { allowOverLimit: true });
}

/** Waiting requests, oldest first; one member's only when memberId is given. */
export async function pendingFreezeRequests(ctx: TenantContext, memberId?: string): Promise<StaffFreezeRequestView[]> {
  assertCan(ctx, "members.view");
  const day = todayFor(ctx);
  return inTenant(ctx, async (tx) => {
    const rows = await tx.freezeRequest.findMany({
      where: { status: "PENDING", ...(memberId ? { memberId } : {}), member: { deletedAt: null } },
      orderBy: { createdAt: "asc" },
      take: 50,
      select: {
        id: true,
        startDate: true,
        days: true,
        reason: true,
        note: true,
        createdAt: true,
        member: { select: { id: true, firstName: true, lastName: true, memberNumber: true } },
        membership: { select: MEMBERSHIP_SELECT },
      },
    });
    return rows.map((r) => {
      const m = toRecord(r.membership as MembershipRow);
      const policy = r.membership.plan;
      let problem: string | null = null;
      let overLimit = false;
      try {
        overLimit = planFor(r, m, policy, day).overLimit;
      } catch (e) {
        if (!(e instanceof MembershipRuleError)) throw e;
        problem = e.message;
      }
      return {
        id: r.id,
        memberId: r.member.id,
        memberName: `${r.member.firstName} ${r.member.lastName}`.trim(),
        memberNumber: formatMemberNumber(r.member.memberNumber),
        planName: policy.name,
        startDate: toDateString(r.startDate),
        days: r.days,
        reason: r.reason,
        reasonLabel: FREEZE_REASON_LABELS[r.reason],
        note: r.note,
        createdAt: r.createdAt.toISOString(),
        endDate: m.endDate,
        newEndDate: addDays(m.endDate, r.days),
        maxDays: policy.maxFreezeDays,
        usedDays: freezeDaysUsed(m),
        overLimit,
        problem,
      };
    });
  });
}

/** Lock a waiting request; a second click or another manager gets a clear answer. */
async function lockPending(tx: Tx, requestId: string) {
  await tx.$queryRaw`SELECT id FROM "FreezeRequest" WHERE id = ${requestId} FOR UPDATE`;
  const r = await tx.freezeRequest.findUnique({ where: { id: requestId }, select: { id: true, status: true, memberId: true, membershipId: true, startDate: true, days: true, reason: true, note: true } });
  if (!r) throw new NotFoundError("Request not found.");
  if (r.status !== "PENDING") throw new ConflictError(r.status === "CANCELLED" ? "The member cancelled this request." : "This request was already answered.");
  return r;
}

async function notifyMember(tx: Tx, ctx: TenantContext, memberId: string, requestId: string, type: "FREEZE_APPROVED" | "FREEZE_DECLINED", text: { title: string; body: string }) {
  const account = await tx.memberAccount.findFirst({ where: { memberId, status: "ACTIVE" }, select: { userId: true } });
  if (!account) return;
  await inAppChannel.send(tx, [
    { gymId: ctx.gym.id, recipientUserId: account.userId, type, ...text, entityType: "FreezeRequest", entityId: requestId, dedupeKey: dedupeKey(type, `freeze:${requestId}`, account.userId) },
  ]);
}

export async function approveFreezeRequest(ctx: TenantContext, requestId: string, meta: RequestMeta) {
  assertCan(ctx, "members.edit");
  assertWritable(ctx);
  const day = todayFor(ctx);
  return inTenant(ctx, async (tx) => {
    const r = await lockPending(tx, requestId);
    const { m, record } = await loadForChange(tx, r.membershipId);
    const plan = rule(() => planFor(r, record, m.plan, day));
    const freeze = await tx.membershipFreeze.create({
      data: {
        gymId: ctx.gym.id,
        membershipId: r.membershipId,
        startDate: fromDateString(plan.freezeStart),
        endDate: fromDateString(plan.freezeEnd),
        reason: [FREEZE_REASON_LABELS[r.reason], r.note].filter(Boolean).join(": ").slice(0, 200),
      },
      select: { id: true },
    });
    await tx.membership.update({
      where: { id: r.membershipId },
      // Like a freeze made at the desk: FROZEN once it covers today (state comes from the dates anyway).
      data: { endDate: fromDateString(plan.newEndDate), ...(plan.freezeStart === day ? { status: "FROZEN" as const } : {}) },
      select: { id: true },
    });
    await tx.freezeRequest.update({ where: { id: r.id }, data: { status: "APPROVED", decidedAt: new Date(), decidedById: ctx.staffId, freezeId: freeze.id }, select: { id: true } });
    await recordAudit(tx, ctx, {
      action: "freeze_request.approve",
      entityType: "FreezeRequest",
      entityId: r.id,
      changes: { membershipId: r.membershipId, from: plan.freezeStart, until: plan.freezeEnd, overLimit: plan.overLimit, endDate: { from: record.endDate, to: plan.newEndDate } },
    }, meta);
    const tz = ctx.gym.timezone;
    await notifyMember(tx, ctx, r.memberId, r.id, "FREEZE_APPROVED", freezeApprovedText(formatDate(plan.freezeStart, tz), formatDate(plan.freezeEnd, tz), formatDate(plan.newEndDate, tz)));
    return { freezeStart: plan.freezeStart, freezeEnd: plan.freezeEnd, newEndDate: plan.newEndDate, overLimit: plan.overLimit };
  });
}

export async function declineFreezeRequest(ctx: TenantContext, requestId: string, note: string, meta: RequestMeta) {
  assertCan(ctx, "members.edit");
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    const r = await lockPending(tx, requestId);
    await tx.freezeRequest.update({ where: { id: r.id }, data: { status: "DECLINED", decidedAt: new Date(), decidedById: ctx.staffId, declineNote: note }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "freeze_request.decline", entityType: "FreezeRequest", entityId: r.id, changes: { membershipId: r.membershipId } }, meta);
    await notifyMember(tx, ctx, r.memberId, r.id, "FREEZE_DECLINED", freezeDeclinedText(note));
    return { ok: true as const };
  });
}
