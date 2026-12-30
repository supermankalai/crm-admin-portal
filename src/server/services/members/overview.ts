import "server-only";
import { addDays, dayBounds, diffDays, fromDateString, localDate, localTime, toDateString } from "@/domain/dates";
import { enrolledMemberIds, fingerprintFilterAvailable } from "@/server/services/biometric/enrolled";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import type { MemberStatusFilter } from "@/lib/validation/members";
import { assertMemberVisible, membershipFilters, statusWhere, todayFor, visibilityWhere } from "./shared";

/** nofinger is null when the gym has no biometric device; dues is null for staff who can't see payments (the chip isn't shown). */
export type FilterCounts = Record<"all" | "active" | "ending" | "expired" | "frozen" | "none" | "trial", number> & { nofinger: number | null; dues: number | null };

/**
 * One count per filter chip on the members list, built from the same filters as the list itself
 * (so a chip's number is exactly the rows it shows). Trainers count only their own clients.
 */
export async function memberFilterCounts(ctx: TenantContext): Promise<FilterCounts> {
  assertCan(ctx, "members.view");
  const today = todayFor(ctx);
  return inTenant(ctx, async (tx) => {
    const count = (status: MemberStatusFilter | undefined) =>
      tx.member.count({ where: { AND: [visibilityWhere(ctx), status === "dues" ? {} : { prospect: status === "trial" }, statusWhere(status, today)] } });
    // One after another: a transaction runs one query at a time.
    const all = await count(undefined);
    const active = await count("active");
    const ending = await count("ending");
    const expired = await count("expired");
    const frozen = await count("frozen");
    const none = await count("none");
    const trial = await count("trial");
    const nofinger = (await fingerprintFilterAvailable(ctx, tx))
      ? await tx.member.count({
          where: { AND: [visibilityWhere(ctx), { prospect: false }, statusWhere("nofinger", today), { id: { notIn: await enrolledMemberIds(tx, ctx.gym.id) } }] },
        })
      : null;
    const dues = ctx.permissions.has("payments.view") ? await count("dues") : null;
    return { all, active, ending, expired, frozen, none, trial, nofinger, dues };
  });
}

/**
 * The members page with no member open: who to renew this week (soonest first) and who joined
 * most recently. Read-only views of existing data.
 */
export async function membersOverview(ctx: TenantContext) {
  assertCan(ctx, "members.view");
  const today = todayFor(ctx);
  const { current } = membershipFilters(today);
  return inTenant(ctx, async (tx) => {
    const ending = await tx.member.findMany({
      where: { AND: [visibilityWhere(ctx), { prospect: false }, statusWhere("ending", today)] },
      take: 200,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        photoFileId: true,
        memberships: { where: current, orderBy: { endDate: "asc" }, take: 1, select: { endDate: true, plan: { select: { name: true } } } },
      },
    });
    const joined = await tx.member.findMany({
      where: { AND: [visibilityWhere(ctx), { prospect: false }] },
      orderBy: [{ joinedAt: "desc" }, { memberNumber: "desc" }],
      take: 5,
      select: { id: true, firstName: true, lastName: true, photoFileId: true, joinedAt: true },
    });
    return {
      ending: ending
        .filter((m) => m.memberships.length)
        .map((m) => {
          const endDate = toDateString(m.memberships[0].endDate);
          return { id: m.id, name: `${m.firstName} ${m.lastName}`, photoFileId: m.photoFileId, planName: m.memberships[0].plan.name, endDate, daysLeft: diffDays(today, endDate) + 1 };
        })
        .sort((a, b) => a.endDate.localeCompare(b.endDate) || a.name.localeCompare(b.name))
        .slice(0, 8),
      joined: joined.map((m) => ({ id: m.id, name: `${m.firstName} ${m.lastName}`, photoFileId: m.photoFileId, joinedAt: m.joinedAt })),
    };
  });
}

/** Days shown on a member's visit calendar (26 weeks). */
export const VISIT_CALENDAR_DAYS = 182;

/** A member's visits for the calendar: local dates (oldest first, once each) and arrival hours. */
export async function memberVisitDays(ctx: TenantContext, memberId: string): Promise<{ days: string[]; hours: number[] }> {
  assertCan(ctx, "members.view");
  const today = todayFor(ctx);
  const tz = ctx.gym.timezone;
  return inTenant(ctx, async (tx) => {
    await assertMemberVisible(tx, ctx, memberId);
    const since = dayBounds(addDays(today, -(VISIT_CALENDAR_DAYS - 1)), tz).start;
    const rows = await tx.checkIn.findMany({
      where: { memberId, result: "ALLOWED", checkedInAt: { gte: since } },
      orderBy: { checkedInAt: "asc" },
      select: { checkedInAt: true },
    });
    const days = [...new Set(rows.map((r) => localDate(r.checkedInAt, tz)))].filter((d) => fromDateString(d) <= fromDateString(today));
    return { days, hours: rows.map((r) => Number(localTime(r.checkedInAt, tz).slice(0, 2))) };
  });
}

/** The members list's Filter panel: plans by name, and trainers for staff who see every member. */
export async function memberFilterOptions(ctx: TenantContext): Promise<{ plans: { id: string; name: string }[]; trainers: { id: string; name: string }[] }> {
  assertCan(ctx, "members.view");
  return inTenant(ctx, async (tx) => {
    const plans = await tx.membershipPlan.findMany({ where: { deletedAt: null, type: { not: "TRIAL" } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
    const trainers = ctx.permissions.has("members.viewAll")
      ? (await tx.staffMember.findMany({ where: { status: "ACTIVE", role: "TRAINER" }, select: { id: true, user: { select: { name: true } } } }))
          .map((t) => ({ id: t.id, name: t.user.name }))
          .sort((a, b) => a.name.localeCompare(b.name))
      : [];
    return { plans, trainers };
  });
}
