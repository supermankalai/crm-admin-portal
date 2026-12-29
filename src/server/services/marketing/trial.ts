import "server-only";
import { createId } from "@paralleldrive/cuid2";
import { addDays, formatDate, fromDateString, localDateTime, type DateString } from "@/domain/dates";
import { isOpenStage, TRIAL_DAYS } from "@/domain/marketing";
import { recordAudit } from "@/server/audit/tenant-audit";
import type { Tx } from "@/server/db/context";
import { ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, assertWritable, hasPermission, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { newCheckInCode } from "../members/commands";
import { memberCrypto, todayFor } from "../members/shared";
import { leadConsentSource, optInFromLead } from "../whatsapp/consent";
import { applyStop } from "../whatsapp/lead-automation";
import { addActivity, assertMarketing, findLead, leadCrypto, membersWithPhone } from "./shared";

/**
 * Free trials (docs/MARKETING.md D3–D5). A trial is an ordinary membership on the gym's hidden
 * TRIAL plan, held by a "prospect" member, so every check-in path (desk, QR, fingerprint) works
 * unchanged and the visit is tracked like any other. Prospects don't count toward the plan's
 * member limit; they become members when a membership is sold to them.
 */

const TRIAL_PLAN_NAME = "Free trial";

/** The gym's TRIAL plan, created on first use. Inactive, so no sale screen offers it. */
export async function ensureTrialPlan(tx: Tx, gymId: string): Promise<string> {
  const found = await tx.membershipPlan.findFirst({ where: { type: "TRIAL", deletedAt: null }, select: { id: true } });
  if (found) return found.id;
  const gym = await tx.gym.findUniqueOrThrow({ where: { id: gymId }, select: { trialDays: true } });
  // Plan names are unique per gym; don't collide with a plan the gym already calls "Free trial".
  const clash = await tx.membershipPlan.findFirst({ where: { name: { equals: TRIAL_PLAN_NAME, mode: "insensitive" }, deletedAt: null }, select: { id: true } });
  const plan = await tx.membershipPlan.create({
    data: { gymId, name: clash ? `${TRIAL_PLAN_NAME} (leads)` : TRIAL_PLAN_NAME, type: "TRIAL", priceMinor: 0, durationDays: gym.trialDays, isActive: false },
    select: { id: true },
  });
  return plan.id;
}

const ALREADY_MEMBER = "Already a member — sell a membership instead.";
const HAD_TRIAL = "This person has had a free trial.";
const EX_MEMBER = "This person was a member before — sell a membership instead.";

export async function bookTrial(
  ctx: TenantContext,
  input: { leadId: string; startDate: DateString; memberId?: string | null; managerOverride: boolean },
  meta: RequestMeta
): Promise<{ memberId: string; membershipId: string; endDate: DateString }> {
  assertCan(ctx, "leads.manage");
  assertMarketing(ctx);
  assertWritable(ctx);
  return inTenant(ctx, (tx) => bookTrialInTx(tx, ctx, input, meta));
}

/** The app has no way to choose between members who share a phone, so it sends staff to the web. */
export const SHARED_PHONE_USE_WEB = "Book this trial on the web, where you can pick who it's for.";

/**
 * Book a free trial inside a caller's transaction (also used when a call ends "Booked a free trial").
 * `canPickMember: false` (the app) turns "choose who" into "book it on the web".
 */
export async function bookTrialInTx(
  tx: Tx,
  ctx: TenantContext,
  input: { leadId: string; startDate: DateString; memberId?: string | null; managerOverride: boolean },
  meta: RequestMeta,
  opts: { canPickMember: boolean } = { canPickMember: true }
): Promise<{ memberId: string; membershipId: string; endDate: DateString }> {
  const today = todayFor(ctx);
  if (input.startDate < today) throw new ValidationError("A trial can't start in the past.", { startDate: ["Choose today or later"] });
  if (input.startDate > addDays(today, 60)) throw new ValidationError("Book the trial within the next 60 days.", { startDate: ["Too far ahead"] });
  const override = input.managerOverride && hasPermission(ctx, "marketing.manage");
  // One booking at a time per lead (a double click must not create two trial visitors).
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lead:${input.leadId}`}))`;
  const lead = await findLead(tx, input.leadId);
  if (!isOpenStage(lead.stage)) throw new ValidationError("Reopen the lead before booking a trial.");
  if (lead.trialMembershipId && lead.stage === "TRIAL_BOOKED") throw new ValidationError("A trial is already booked for this lead.");

  // Who takes the trial: the linked member, the one staff picked, the only phone match, or someone new.
  let memberId = lead.memberId;
  if (!memberId) {
    const matches = await membersWithPhone(tx, lead.phoneBlindIndex);
    if (input.memberId) {
      if (!matches.some((m) => m.id === input.memberId)) throw new ValidationError("Choose one of the members with this phone number.");
      memberId = input.memberId;
    } else if (matches.length === 1) memberId = matches[0].id;
    else if (matches.length > 1) throw new ValidationError(opts.canPickMember ? "Several members share this phone number. Choose who is taking the trial." : SHARED_PHONE_USE_WEB);
  }

  if (memberId) {
    const memberships = await tx.membership.findMany({
      where: { memberId },
      select: { status: true, endDate: true, plan: { select: { type: true } } },
    });
    const todayDate = fromDateString(today);
    // Any trial counts, even one cancelled when they joined; a cancelled paid membership doesn't.
    const paid = memberships.filter((m) => m.plan.type !== "TRIAL" && m.status !== "CANCELLED");
    if (paid.some((m) => (m.status === "ACTIVE" || m.status === "FROZEN") && m.endDate >= todayDate)) throw new ValidationError(ALREADY_MEMBER);
    if (memberships.some((m) => m.plan.type === "TRIAL") && !override) throw new ValidationError(HAD_TRIAL);
    if (paid.length && !override) throw new ValidationError(EX_MEMBER);
  }
  if (!override) {
    const earlier = await tx.lead.findFirst({ where: { phoneBlindIndex: lead.phoneBlindIndex, trialMembershipId: { not: null }, id: { not: lead.id } }, select: { id: true } });
    if (earlier) throw new ValidationError(HAD_TRIAL);
  }

  if (!memberId) memberId = await createProspect(tx, ctx, lead);
  // The lead's WhatsApp agreement, with where it came from; no welcome while they are only a trial visitor.
  if (lead.whatsappUpdates) await optInFromLead(tx, memberId, leadConsentSource(lead.whatsappUpdatesSource));
  // A booked trial ends the enquiry reminders (the trial messages take over).
  await applyStop(tx, ctx.gym.id, lead.id, "TRIAL_BOOKED", new Date());

  const gym = await tx.gym.findUniqueOrThrow({ where: { id: ctx.gym.id }, select: { trialDays: true } });
  const planId = await ensureTrialPlan(tx, ctx.gym.id);
  const endDate = addDays(input.startDate, Math.min(TRIAL_DAYS.max, Math.max(TRIAL_DAYS.min, gym.trialDays)) - 1);
  const membershipId = createId();
  await tx.membership.create({
    data: { id: membershipId, gymId: ctx.gym.id, memberId, planId, startDate: fromDateString(input.startDate), endDate: fromDateString(endDate), priceMinor: 0 },
    select: { id: true },
  });

  const when = formatDate(input.startDate, ctx.gym.timezone);
  await tx.lead.update({
    where: { id: lead.id },
    data: {
      stage: "TRIAL_BOOKED",
      memberId,
      trialMembershipId: membershipId,
      trialVisitedAt: null,
      nextFollowUpAt: localDateTime(input.startDate, "10:00", ctx.gym.timezone),
      nextFollowUpNote: `Trial on ${when}`,
      followUpNotifiedAt: null,
    },
    select: { id: true },
  });
  await addActivity(tx, ctx.gym.id, lead.id, "TRIAL_BOOKED", {
    staffId: ctx.staffId,
    body: `Free trial ${when} – ${formatDate(endDate, ctx.gym.timezone)}${override && input.managerOverride ? " (allowed by a manager)" : ""}`,
    data: { membershipId, memberId },
  });
  await recordAudit(tx, ctx, { action: "lead.trial_booked", entityType: "Lead", entityId: lead.id, changes: { memberId, membershipId, startDate: input.startDate, endDate, override } }, meta);
  return { memberId, membershipId, endDate };
}

/** A new trial visitor. Deliberately no member-limit check: prospects don't count (D4). */
async function createProspect(tx: Tx, ctx: TenantContext, lead: { id: string; firstName: string; lastName: string; email: string | null; phoneEnc: string; phoneBlindIndex: string }) {
  const id = createId();
  const counter = await tx.gymCounter.upsert({
    where: { gymId_key: { gymId: ctx.gym.id, key: "member" } },
    update: { value: { increment: 1 } },
    create: { gymId: ctx.gym.id, key: "member", value: ((await tx.member.aggregate({ _max: { memberNumber: true } }))._max.memberNumber ?? 0) + 1 },
    select: { value: true },
  });
  // Member emails are unique per gym; leave it off rather than fail if someone already uses it.
  const emailFree = lead.email ? !(await tx.member.findFirst({ where: { email: { equals: lead.email, mode: "insensitive" }, deletedAt: null }, select: { id: true } })) : false;
  const phone = leadCrypto(ctx.gym.id, lead.id).decPhone(lead.phoneEnc);
  await tx.member.create({
    data: {
      id,
      gymId: ctx.gym.id,
      memberNumber: counter.value,
      firstName: lead.firstName,
      lastName: lead.lastName,
      email: emailFree ? lead.email : null,
      phoneEnc: memberCrypto(ctx.gym.id, id).enc("phone", phone),
      phoneBlindIndex: lead.phoneBlindIndex,
      checkInCode: newCheckInCode(),
      prospect: true,
    },
    select: { id: true },
  });
  await addActivity(tx, ctx.gym.id, lead.id, "MATCHED_MEMBER", { automatic: true, body: `Added as trial visitor #${counter.value}`, data: { memberId: id } });
  return id;
}

export async function getMarketingSettings(ctx: TenantContext) {
  assertCan(ctx, "leads.view");
  assertMarketing(ctx);
  return inTenant(ctx, (tx) => tx.gym.findUniqueOrThrow({ where: { id: ctx.gym.id }, select: { joinFormEnabled: true, trialDays: true, slug: true, name: true } }));
}

export async function updateMarketingSettings(ctx: TenantContext, input: { joinFormEnabled: boolean; trialDays: number }, meta: RequestMeta) {
  assertCan(ctx, "marketing.manage");
  assertMarketing(ctx);
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    const before = await tx.gym.findUniqueOrThrow({ where: { id: ctx.gym.id }, select: { joinFormEnabled: true, trialDays: true } });
    await tx.gym.update({ where: { id: ctx.gym.id }, data: { joinFormEnabled: input.joinFormEnabled, trialDays: input.trialDays }, select: { id: true } });
    const planId = await ensureTrialPlan(tx, ctx.gym.id);
    // Only new trials get the new length; booked trials keep their dates.
    await tx.membershipPlan.update({ where: { id: planId }, data: { durationDays: input.trialDays }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "settings.marketing", entityType: "Gym", entityId: ctx.gym.id, changes: { before, after: input } }, meta);
  });
}
