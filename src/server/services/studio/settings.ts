import "server-only";
import { localDate, localDateTime, toDateString } from "@/domain/dates";
import { STUDIO_LIMITS, studioAccess, type StudioGroup, type StudioSet } from "@/domain/studio";
import { recordAudit } from "@/server/audit/tenant-audit";
import { FeatureNotInPlanError, NotFoundError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, assertWritable, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";

/**
 * The gym's Studio page (owners and managers: plans.manage). The switch, which plans include
 * Studio, and this month's numbers. Spec: docs/superpowers/specs/2026-12-23-studio-design.md.
 */

export type StudioSettingsView = {
  enabled: boolean;
  clipCount: number;
  plans: Array<{ id: string; name: string; durationDays: number; isActive: boolean; includesStudio: boolean }>;
  stats: { membersWithStudio: number; playsThisMonth: number; top: Array<{ clipId: string; name: string; group: StudioGroup; set: StudioSet; plays: number }> };
};

export function studioAvailable(ctx: TenantContext): boolean {
  return Boolean(ctx.plan?.features.studio);
}

function assertStudio(ctx: TenantContext) {
  assertCan(ctx, "plans.manage");
  if (!studioAvailable(ctx)) throw new FeatureNotInPlanError("Studio is part of a higher GymPilot plan.");
}

export async function getStudioSettings(ctx: TenantContext, now = new Date()): Promise<StudioSettingsView> {
  assertStudio(ctx);
  const tz = ctx.gym.timezone;
  const today = localDate(now, tz);
  const monthStart = localDateTime(`${today.slice(0, 7)}-01`, "00:00", tz);
  return inTenant(ctx, async (tx) => {
    const settings = await tx.gymStudioSettings.findUnique({ where: { gymId: ctx.gym.id }, select: { enabled: true } });
    const clipCount = await tx.studioClip.count({ where: { isHidden: false } });
    const plans = await tx.membershipPlan.findMany({
      where: { deletedAt: null, type: { not: "TRIAL" } },
      select: { id: true, name: true, durationDays: true, isActive: true, includesStudio: true },
      orderBy: [{ isActive: "desc" }, { durationDays: "asc" }, { name: "asc" }],
    });
    const memberships = await tx.membership.findMany({
      where: { status: { in: ["ACTIVE", "FROZEN"] }, endDate: { gte: new Date(`${today}T00:00:00Z`) }, plan: { includesStudio: true } },
      select: { id: true, memberId: true, status: true, startDate: true, endDate: true, cancelledAt: true, plan: { select: { name: true } }, freezes: { select: { startDate: true, endDate: true } } },
    });
    const byMember = new Map<string, typeof memberships>();
    for (const m of memberships) byMember.set(m.memberId, [...(byMember.get(m.memberId) ?? []), m]);
    let membersWithStudio = 0;
    for (const list of byMember.values()) {
      const records = list.map((m) => ({
        id: m.id,
        status: m.status,
        startDate: toDateString(m.startDate),
        endDate: toDateString(m.endDate),
        cancelledAt: m.cancelledAt,
        freezes: m.freezes.map((f) => ({ startDate: toDateString(f.startDate), endDate: toDateString(f.endDate) })),
        includesStudio: true,
        planName: m.plan.name,
      }));
      if (studioAccess(records, today).unlocked) membersWithStudio++;
    }
    const playsThisMonth = await tx.studioPlay.count({ where: { playedAt: { gte: monthStart, lte: now } } });
    const grouped = await tx.studioPlay.groupBy({
      by: ["clipId"],
      where: { playedAt: { gte: monthStart, lte: now } },
      _count: { _all: true },
      orderBy: [{ _count: { clipId: "desc" } }, { clipId: "asc" }],
      take: STUDIO_LIMITS.topClips,
    });
    const clips = await tx.studioClip.findMany({ where: { id: { in: grouped.map((g) => g.clipId) } }, select: { id: true, name: true, group: true, set: true } });
    const byId = new Map(clips.map((c) => [c.id, c]));
    const top = grouped.flatMap((g) => {
      const c = byId.get(g.clipId);
      return c ? [{ clipId: c.id, name: c.name, group: c.group, set: c.set, plays: g._count._all }] : [];
    });
    return { enabled: !!settings?.enabled, clipCount, plans, stats: { membersWithStudio, playsThisMonth, top } };
  });
}

export async function setStudioEnabled(ctx: TenantContext, enabled: boolean, meta: RequestMeta): Promise<void> {
  assertStudio(ctx);
  assertWritable(ctx);
  await inTenant(ctx, async (tx) => {
    const existing = await tx.gymStudioSettings.findUnique({ where: { gymId: ctx.gym.id }, select: { id: true } });
    if (existing) {
      await tx.gymStudioSettings.update({ where: { gymId: ctx.gym.id }, data: { enabled, updatedById: ctx.staffId }, select: { id: true } });
    } else {
      await tx.gymStudioSettings.create({ data: { gymId: ctx.gym.id, enabled, updatedById: ctx.staffId }, select: { id: true } });
      // First time: suggest the longer plans (6 months and up). Owners change the ticks after.
      if (enabled) {
        await tx.membershipPlan.updateMany({
          where: { deletedAt: null, isActive: true, type: { not: "TRIAL" }, durationDays: { gte: STUDIO_LIMITS.defaultTickMinDays } },
          data: { includesStudio: true },
        });
      }
    }
    await recordAudit(tx, ctx, { action: enabled ? "studio.enabled" : "studio.disabled", entityType: "GymStudioSettings", entityId: ctx.gym.id, changes: { enabled } }, meta);
  });
}

export async function setPlanIncludesStudio(ctx: TenantContext, planId: string, included: boolean, meta: RequestMeta): Promise<void> {
  assertStudio(ctx);
  assertWritable(ctx);
  await inTenant(ctx, async (tx) => {
    const plan = await tx.membershipPlan.findFirst({ where: { id: planId, deletedAt: null, type: { not: "TRIAL" } }, select: { id: true, name: true } });
    if (!plan) throw new NotFoundError("Plan not found.");
    await tx.membershipPlan.update({ where: { id: plan.id }, data: { includesStudio: included }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "studio.plan_ticked", entityType: "MembershipPlan", entityId: plan.id, changes: { plan: plan.name, includesStudio: included } }, meta);
  });
}
