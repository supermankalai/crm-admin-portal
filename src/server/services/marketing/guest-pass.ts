import "server-only";
import { createId } from "@paralleldrive/cuid2";
import { addDays, formatDate, localDateTime, monthBounds, toDateString, type DateString } from "@/domain/dates";
import { currentMembership, membershipStateOn } from "@/domain/membership";
import { normalisePhone } from "@/domain/phone";
import { referralCode } from "@/domain/referral";
import { gymJoinUrl } from "@/lib/gym-url";
import type { GuestPassInput, GuestPassSettingsInput } from "@/lib/validation/guest-freeze";
import { recordAudit, recordMemberAudit } from "@/server/audit/tenant-audit";
import { encryptField, phoneBlindIndex } from "@/server/crypto";
import { getEnv } from "@/server/env";
import { FeatureNotInPlanError, ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, assertWritable, inTenant } from "@/server/tenant/guards";
import { inMember, inMemberAction, type MemberContext } from "@/server/tenant/member";
import type { TenantContext } from "@/server/tenant/types";
import { assertMemberWritable } from "../fitness/common";
import { asRecord, loadMemberships, today } from "../member-app";
import { assertMarketing } from "./shared";

/**
 * Guest passes and referrals (docs/superpowers/specs/2026-12-29-guest-pass-freeze-design.md).
 * A member gives a friend a free visit; the friend becomes a lead through app_guest_pass_create()
 * (members can't write leads) and the member's own WhatsApp carries the invite.
 */

/** A guest pass is for today or a day in the next two weeks. */
export const GUEST_VISIT_DAYS_AHEAD = 14;

export type InviteStatus = "visiting" | "joined" | "enquired" | "closed";

export type MemberReferralsView = {
  /** Guest passes are on at this gym (and in its plan). */
  enabled: boolean;
  gymName: string;
  passesPerMonth: number;
  passesLeft: number;
  rewardDays: number;
  earnedDays: number;
  code: string;
  /** The join page with the member's code; null while the gym's join page is closed. */
  shareUrl: string | null;
  /** Why a pass can't be sent now (null: it can). */
  blocked: string | null;
  invites: { name: string; status: InviteStatus; createdAt: string; visitDate: DateString | null; joinedAt: string | null; rewardDays: number | null }[];
};

type InviteRow = { first_name: string; last_initial: string; stage: string; created_at: Date; visit_date: Date | null; joined_at: Date | null; reward_days: number | null };

const OPEN = new Set(["NEW", "CONTACTED", "TRIAL_BOOKED", "TRIAL_VISITED"]);

function inviteStatus(r: InviteRow, day: DateString): InviteStatus {
  if (r.stage === "JOINED") return "joined";
  if (!OPEN.has(r.stage)) return "closed";
  return r.visit_date && toDateString(r.visit_date) >= day ? "visiting" : "enquired";
}

const marketingOn = (ctx: MemberContext) => Boolean(ctx.plan?.features.marketing);

async function sendBlocked(ctx: MemberContext, day: DateString): Promise<string | null> {
  const { memberships } = await loadMemberships(ctx);
  const current = currentMembership(memberships.map((m) => ({ ...asRecord(m), row: m })), day);
  return current && membershipStateOn(current, day) === "active" ? null : "You can send guest passes while your plan is active.";
}

export async function memberReferrals(ctx: MemberContext): Promise<MemberReferralsView> {
  const day = today(ctx);
  const month = monthBounds(day, ctx.gym.timezone);
  const { gym, member, used, rows } = await inMember(ctx, async (tx) => ({
    gym: await tx.gym.findUniqueOrThrow({ where: { id: ctx.gym.id }, select: { name: true, slug: true, joinFormEnabled: true, guestPassEnabled: true, guestPassesPerMonth: true, referralRewardDays: true } }),
    member: await tx.member.findUniqueOrThrow({ where: { id: ctx.memberId }, select: { firstName: true, memberNumber: true } }),
    used: await tx.guestPass.count({ where: { memberId: ctx.memberId, createdAt: { gte: month.start } } }),
    rows: await tx.$queryRaw<InviteRow[]>`SELECT * FROM app_member_referrals()`,
  }));
  const enabled = marketingOn(ctx) && gym.guestPassEnabled;
  const code = referralCode(member.firstName, member.memberNumber);
  const passesLeft = Math.max(0, gym.guestPassesPerMonth - used);
  const blocked = !enabled ? "Guest passes are off at this gym." : passesLeft === 0 ? "You've used this month's guest passes." : await sendBlocked(ctx, day);
  return {
    enabled,
    gymName: gym.name,
    passesPerMonth: gym.guestPassesPerMonth,
    passesLeft,
    rewardDays: marketingOn(ctx) ? gym.referralRewardDays : 0,
    earnedDays: rows.reduce((sum, r) => sum + (r.reward_days ?? 0), 0),
    code,
    shareUrl: marketingOn(ctx) && gym.joinFormEnabled ? `${gymJoinUrl(gym.slug, getEnv().APP_URL.replace(/\/$/, ""))}?src=referral&ref=${code}` : null,
    blocked,
    invites: rows.map((r) => ({
      name: `${r.first_name}${r.last_initial ? ` ${r.last_initial}` : ""}`,
      status: inviteStatus(r, day),
      createdAt: r.created_at.toISOString(),
      visitDate: r.visit_date ? toDateString(r.visit_date) : null,
      joinedAt: r.joined_at?.toISOString() ?? null,
      rewardDays: r.reward_days,
    })),
  };
}

/** The invite the member sends from their own WhatsApp. */
export function guestPassMessage(friendFirstName: string, gymName: string, visitDay: string, memberFirstName: string) {
  return `Hi ${friendFirstName}! I train at ${gymName} and got you a free guest pass for ${visitDay}. Show this message at the front desk when you come in. See you there! ${memberFirstName}`;
}

export async function sendGuestPass(ctx: MemberContext, input: GuestPassInput, meta: RequestMeta): Promise<{ visitDate: DateString; message: string; whatsappUrl: string }> {
  if (!marketingOn(ctx)) throw new FeatureNotInPlanError("Guest passes aren't available at this gym.");
  assertMemberWritable(ctx);
  const day = today(ctx);
  if (input.visitDate < day) throw new ValidationError("Choose today or a later day.", { visitDate: ["Choose today or later"] });
  if (input.visitDate > addDays(day, GUEST_VISIT_DAYS_AHEAD)) throw new ValidationError(`Choose a day in the next ${GUEST_VISIT_DAYS_AHEAD} days.`, { visitDate: ["Too far ahead"] });
  const blocked = await sendBlocked(ctx, day);
  if (blocked) throw new ValidationError(blocked);
  const phone = normalisePhone(input.phone);
  const bi = phone ? phoneBlindIndex(ctx.gym.id, phone) : null;
  if (!phone || !bi) throw new ValidationError("Enter a valid WhatsApp number", { phone: ["Enter a valid WhatsApp number"] });

  const tz = ctx.gym.timezone;
  const leadId = createId();
  const [first, ...rest] = input.name.trim().split(/\s+/);
  const visitDay = formatDate(input.visitDate, tz);
  return inMemberAction(ctx, async (tx) => {
    const me = await tx.member.findUniqueOrThrow({ where: { id: ctx.memberId }, select: { firstName: true, lastName: true } });
    const gym = await tx.gym.findUniqueOrThrow({ where: { id: ctx.gym.id }, select: { name: true, guestPassesPerMonth: true } });
    const myName = `${me.firstName} ${me.lastName}`.trim();
    const phoneEnc = encryptField(phone, { gymId: ctx.gym.id, model: "Lead", field: "phone", recordId: leadId });
    const [row] = await tx.$queryRaw<{ r: string }[]>`SELECT app_guest_pass_create(${createId()}, ${leadId}, ${first}, ${rest.join(" ")}, ${phoneEnc}, ${bi},
      ${input.visitDate}::date, ${localDateTime(input.visitDate, "10:00", tz)}, ${`Guest of ${myName}: free visit on ${visitDay}`},
      ${monthBounds(day, tz).start}) AS r`;
    if (row.r === "closed") throw new ValidationError("Guest passes are off at this gym.");
    if (row.r === "limit") throw new ValidationError(gym.guestPassesPerMonth === 1 ? "You've used this month's guest pass." : "You've used this month's guest passes.");
    if (row.r === "taken") throw new ValidationError("This number can't get a guest pass. Ask the front desk.", { phone: ["Can't get a guest pass"] });
    await recordMemberAudit(tx, ctx, { action: "guest_pass.send", entityType: "Lead", entityId: leadId, changes: { visitDate: input.visitDate } }, meta);
    const message = guestPassMessage(first, gym.name, visitDay, me.firstName);
    return { visitDate: input.visitDate, message, whatsappUrl: `https://wa.me/${phone.slice(1)}?text=${encodeURIComponent(message)}` };
  });
}

// ─────────────────────────────── Settings (web) ───────────────────────────────

export async function guestPassSettings(ctx: TenantContext): Promise<GuestPassSettingsInput> {
  assertCan(ctx, "leads.view");
  assertMarketing(ctx);
  return inTenant(ctx, (tx) => tx.gym.findUniqueOrThrow({ where: { id: ctx.gym.id }, select: { guestPassEnabled: true, guestPassesPerMonth: true, referralRewardDays: true } }));
}

export async function updateGuestPassSettings(ctx: TenantContext, input: GuestPassSettingsInput, meta: RequestMeta): Promise<void> {
  assertCan(ctx, "marketing.manage");
  assertMarketing(ctx);
  assertWritable(ctx);
  await inTenant(ctx, async (tx) => {
    const before = await tx.gym.findUniqueOrThrow({ where: { id: ctx.gym.id }, select: { guestPassEnabled: true, guestPassesPerMonth: true, referralRewardDays: true } });
    await tx.gym.update({ where: { id: ctx.gym.id }, data: input, select: { id: true } });
    await recordAudit(tx, ctx, { action: "settings.guest_pass", entityType: "Gym", entityId: ctx.gym.id, changes: { before, after: input } }, meta);
  });
}
