import "server-only";
import { STUDIO_GROUPS, studioAccess, type StudioGroup, type StudioSet } from "@/domain/studio";
import { toDateString } from "@/domain/dates";
import { today } from "@/server/services/member-app";
import { AppError, FeatureNotInPlanError, NotFoundError } from "@/server/errors";
import { signedStudioPath } from "@/server/mobile/files";
import { inMember, inMemberAction, type MemberContext } from "@/server/tenant/member";
import { CLIP_ID, thumbPath } from "./files";

/**
 * GymPilot Studio for members (docs/superpowers/specs/2026-12-23-studio-design.md). Visible when the
 * gym's GymPilot plan has Studio, the gym switched it on, and the catalogue has clips. Unlocked by a
 * running or upcoming membership on a plan ticked "Includes Studio"; otherwise one free clip per group.
 */

export type StudioClipView = { id: string; set: StudioSet; group: StudioGroup; name: string; durationMs: number; free: boolean; locked: boolean; thumbUrl: string };
export type StudioCatalog = { unlocked: boolean; until: string | null; planName: string | null; gymName: string; clips: StudioClipView[] };

const UNAVAILABLE = "Studio isn't available at this gym.";

export async function memberStudioVisible(ctx: MemberContext): Promise<boolean> {
  if (!ctx.plan?.features.studio) return false;
  return inMember(ctx, async (tx) => {
    const settings = await tx.gymStudioSettings.findUnique({ where: { gymId: ctx.gym.id }, select: { enabled: true } });
    if (!settings?.enabled) return false;
    return (await tx.studioClip.count({ where: { isHidden: false }, take: 1 })) > 0;
  });
}

async function assertVisible(ctx: MemberContext) {
  if (!(await memberStudioVisible(ctx))) throw new FeatureNotInPlanError(UNAVAILABLE);
}

async function access(ctx: MemberContext) {
  const rows = await inMember(ctx, (tx) =>
    tx.membership.findMany({
      where: { memberId: ctx.memberId, status: { in: ["ACTIVE", "FROZEN"] } },
      select: { id: true, status: true, startDate: true, endDate: true, cancelledAt: true, plan: { select: { name: true, includesStudio: true } }, freezes: { select: { startDate: true, endDate: true } } },
    })
  );
  return studioAccess(
    rows.map((m) => ({
      id: m.id,
      status: m.status,
      startDate: toDateString(m.startDate),
      endDate: toDateString(m.endDate),
      cancelledAt: m.cancelledAt,
      freezes: m.freezes.map((f) => ({ startDate: toDateString(f.startDate), endDate: toDateString(f.endDate) })),
      includesStudio: m.plan.includesStudio,
      planName: m.plan.name,
    })),
    today(ctx)
  );
}

export async function memberStudioCatalog(ctx: MemberContext): Promise<StudioCatalog> {
  await assertVisible(ctx);
  const a = await access(ctx);
  const rows = await inMember(ctx, (tx) =>
    tx.studioClip.findMany({ where: { isHidden: false }, select: { id: true, set: true, group: true, name: true, durationMs: true, isFree: true, position: true }, orderBy: [{ position: "asc" }, { name: "asc" }] })
  );
  const order = (g: StudioGroup) => STUDIO_GROUPS.indexOf(g);
  const clips = [...rows]
    .sort((x, y) => order(x.group) - order(y.group) || x.position - y.position || x.name.localeCompare(y.name))
    .map((c) => ({ id: c.id, set: c.set, group: c.group, name: c.name, durationMs: c.durationMs, free: c.isFree, locked: !a.unlocked && !c.isFree, thumbUrl: thumbPath(c.id) }));
  return { unlocked: a.unlocked, until: a.until, planName: a.planName, gymName: ctx.gym.name, clips };
}

export async function memberStudioPlay(ctx: MemberContext, clipId: string): Promise<{ url: string }> {
  await assertVisible(ctx);
  if (!CLIP_ID.test(clipId)) throw new NotFoundError();
  const clip = await inMember(ctx, (tx) => tx.studioClip.findFirst({ where: { id: clipId, isHidden: false }, select: { id: true, isFree: true } }));
  if (!clip) throw new NotFoundError();
  if (!clip.isFree && !(await access(ctx)).unlocked) throw new AppError(`Included with longer plans at ${ctx.gym.name}.`, "studio_locked", 403);
  // createMany: members can't read play rows back (no RETURNING).
  await inMemberAction(ctx, (tx) => tx.studioPlay.createMany({ data: [{ gymId: ctx.gym.id, memberId: ctx.memberId, clipId: clip.id }] }));
  return { url: signedStudioPath(clip.id, ctx.user.id, ctx.gym.id) };
}
