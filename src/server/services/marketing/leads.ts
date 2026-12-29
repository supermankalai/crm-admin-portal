import "server-only";
import { createId } from "@paralleldrive/cuid2";
import { formatDateTime, localDateTime } from "@/domain/dates";
import { resumeShiftDays } from "@/domain/lead-automation";
import { canStaffMoveStage, isOpenStage, LEAD_STAGE_LABELS, LOST_REASON_LABELS, type LeadStage, type LostReason } from "@/domain/marketing";
import type { LeadInput, LeadUpdateInput } from "@/lib/validation/marketing";
import { recordAudit } from "@/server/audit/tenant-audit";
import { phoneBlindIndex } from "@/server/crypto";
import type { Tx } from "@/server/db/context";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, assertWritable, hasPermission, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { todayFor } from "../members/shared";
import { applyStop, leadAutomationFacts, leadAutomationSettings } from "../whatsapp/lead-automation";
import { cancelQueued } from "../whatsapp/queue";
import { hasPaidMembership } from "./tracking";
import { addActivity, assertDueAhead, assertMarketing, findLead, fullName, leadCrypto, membersWithPhone, OPEN, whatsappUrl } from "./shared";

/**
 * Leads: add, edit, assign, move, follow up, log, lose, reopen, link, delete (docs/MARKETING.md).
 * Front desk, managers and owners work leads (leads.manage); settings, deleting and handing leads
 * to other people need marketing.manage. Joined and Trial visited are set by tracking.ts only.
 */

function guard(ctx: TenantContext, permission: "leads.manage" | "marketing.manage" = "leads.manage") {
  assertCan(ctx, permission);
  assertMarketing(ctx);
  assertWritable(ctx);
}

/** Staff ticked "Agreed to get WhatsApp messages": the four fields that record it. */
const staffAgreement = (ctx: TenantContext, now: Date) => ({ whatsappUpdates: true, whatsappUpdatesAt: now, whatsappUpdatesSource: "STAFF" as const, whatsappUpdatesById: ctx.staffId ?? null });
const NO_AGREEMENT = { whatsappUpdates: false, whatsappUpdatesAt: null, whatsappUpdatesSource: null, whatsappUpdatesById: null };

const blindIndexOf = (ctx: TenantContext, phone: string) => {
  const bi = phoneBlindIndex(ctx.gym.id, phone);
  if (!bi) throw new ValidationError("Enter a valid phone number", { phone: ["Enter a valid phone number"] });
  return bi;
};

/** A staff member leads can be assigned to: active, and a role that works leads. */
async function assertAssignable(tx: Tx, ctx: TenantContext, staffId: string | null) {
  if (staffId === null) {
    if (!hasPermission(ctx, "marketing.manage")) throw new ForbiddenError("Only owners and managers can leave a lead unassigned.");
    return;
  }
  if (staffId !== ctx.staffId && !hasPermission(ctx, "marketing.manage")) throw new ForbiddenError("You can only take a lead yourself.");
  const staff = await tx.staffMember.findFirst({ where: { id: staffId, status: "ACTIVE", role: { in: ["OWNER", "MANAGER", "FRONT_DESK"] } }, select: { id: true } });
  if (!staff) throw new ValidationError("Choose an owner, manager or front desk member.", { assignedToStaffId: ["Choose someone who works leads"] });
}

async function assertRefs(tx: Tx, input: Pick<LeadInput, "referredByMemberId" | "interestedPlanId">) {
  if (input.referredByMemberId && !(await tx.member.findFirst({ where: { id: input.referredByMemberId, deletedAt: null, prospect: false }, select: { id: true } }))) {
    throw new ValidationError("Choose the member who referred them", { referredByMemberId: ["Member not found"] });
  }
  if (input.interestedPlanId && !(await tx.membershipPlan.findFirst({ where: { id: input.interestedPlanId, deletedAt: null, type: { not: "TRIAL" } }, select: { id: true } }))) {
    throw new ValidationError("Choose a plan", { interestedPlanId: ["Plan not found"] });
  }
}

export async function createLead(ctx: TenantContext, input: LeadInput, meta: RequestMeta): Promise<{ leadId: string; existing: boolean }> {
  guard(ctx);
  const bi = blindIndexOf(ctx, input.phone);
  // The first follow-up (web Add lead): checked before anything is written.
  const followUp = input.followUp ? { dueAt: localDueDate(ctx, input.followUp.dueAt), note: input.followUp.note } : null;
  if (followUp) assertDueAhead(followUp.dueAt);
  return inTenant(ctx, async (tx) => {
    const members = await membersWithPhone(tx, bi);
    // Link only an unambiguous match who isn't a paying member now (a parent's phone isn't the lead).
    const linked = members.length === 1 && !(await hasPaidMembership(tx, members[0].id, todayFor(ctx))) ? members[0] : null;
    const open = await tx.lead.findFirst({
      where: { stage: OPEN, OR: [{ phoneBlindIndex: bi }, ...(linked ? [{ memberId: linked.id }] : [])] },
      select: { id: true },
    });
    if (open) {
      // Tagged so it doesn't count as staff contacting them (lead follow-ups part 2: the sequence may still start).
      await addActivity(tx, ctx.gym.id, open.id, "NOTE", { staffId: ctx.staffId, body: "Enquired again", data: { enquiredAgain: true } });
      // Their agreement goes on the open lead only if it has none (an earlier agreement keeps its time).
      if (input.whatsappAgreed) {
        const r = await tx.lead.updateMany({ where: { id: open.id, whatsappUpdatesAt: null }, data: staffAgreement(ctx, new Date()) });
        if (r.count) await recordAudit(tx, ctx, { action: "lead.whatsapp_agreed", entityType: "Lead", entityId: open.id }, meta);
      }
      if (followUp) await setFollowUpInTx(tx, ctx, open.id, followUp.dueAt, followUp.note, meta);
      return { leadId: open.id, existing: true };
    }

    const assignee = input.assignedToStaffId ?? ctx.staffId ?? null;
    await assertAssignable(tx, ctx, assignee);
    await assertRefs(tx, input);

    const id = createId();
    const c = leadCrypto(ctx.gym.id, id);
    const now = new Date();
    await tx.lead.create({
      data: {
        id,
        gymId: ctx.gym.id,
        firstName: input.firstName,
        lastName: input.lastName,
        phoneEnc: c.encPhone(input.phone),
        phoneBlindIndex: bi,
        email: input.email,
        source: input.source,
        sourceDetail: input.sourceDetail,
        referredByMemberId: input.referredByMemberId,
        goal: input.goal,
        preferredTime: input.preferredTime,
        interestedPlanId: input.interestedPlanId,
        noteEnc: c.encNote(input.note),
        assignedToStaffId: assignee,
        marketingConsent: input.marketingConsent,
        consentAt: input.marketingConsent ? now : null,
        ...(input.whatsappAgreed ? staffAgreement(ctx, now) : {}),
        memberId: linked?.id ?? null,
        // Nobody needs an alert about a lead they just added themselves.
        newNotifiedAt: assignee && assignee === ctx.staffId ? now : null,
        createdById: ctx.staffId,
      },
      select: { id: true },
    });
    await addActivity(tx, ctx.gym.id, id, "CREATED", { staffId: ctx.staffId, body: input.sourceDetail ? `From ${input.sourceDetail}` : null });
    if (linked) await addActivity(tx, ctx.gym.id, id, "MATCHED_MEMBER", { automatic: true, body: `Matched to member #${linked.memberNumber} by phone`, data: { memberId: linked.id } });
    await recordAudit(tx, ctx, { action: "lead.create", entityType: "Lead", entityId: id, changes: { source: input.source, assignedToStaffId: assignee } }, meta);
    if (input.whatsappAgreed) await recordAudit(tx, ctx, { action: "lead.whatsapp_agreed", entityType: "Lead", entityId: id }, meta);
    if (followUp) await setFollowUpInTx(tx, ctx, id, followUp.dueAt, followUp.note, meta);
    return { leadId: id, existing: false };
  });
}

export async function updateLead(ctx: TenantContext, input: LeadUpdateInput, meta: RequestMeta) {
  guard(ctx);
  const bi = blindIndexOf(ctx, input.phone);
  return inTenant(ctx, async (tx) => {
    const lead = await findLead(tx, input.leadId);
    if (bi !== lead.phoneBlindIndex && isOpenStage(lead.stage)) {
      const clash = await tx.lead.findFirst({ where: { stage: OPEN, phoneBlindIndex: bi, id: { not: lead.id } }, select: { id: true } });
      if (clash) throw new ValidationError("Another open lead has this phone number.", { phone: ["Another open lead has this number"] });
    }
    if (input.assignedToStaffId !== lead.assignedToStaffId) await assertAssignable(tx, ctx, input.assignedToStaffId);
    await assertRefs(tx, input);
    const c = leadCrypto(ctx.gym.id, lead.id);
    const consentNow = input.marketingConsent && !lead.marketingConsent;
    // WhatsApp agreement: judged by whatsappUpdatesAt, so an old join-page tick (flag only) is never withdrawn by an edit.
    const agreed = lead.whatsappUpdatesAt !== null;
    const now = new Date();
    const whatsapp = input.whatsappAgreed === true && !agreed ? "agreed" : input.whatsappAgreed === false && agreed ? "withdrawn" : null;
    await tx.lead.update({
      where: { id: lead.id },
      data: {
        firstName: input.firstName,
        lastName: input.lastName,
        phoneEnc: c.encPhone(input.phone),
        phoneBlindIndex: bi,
        email: input.email,
        source: input.source,
        sourceDetail: input.sourceDetail,
        referredByMemberId: input.referredByMemberId,
        goal: input.goal,
        preferredTime: input.preferredTime,
        interestedPlanId: input.interestedPlanId,
        noteEnc: c.encNote(input.note),
        assignedToStaffId: input.assignedToStaffId,
        marketingConsent: input.marketingConsent,
        consentAt: input.marketingConsent ? (consentNow ? new Date() : lead.consentAt) : null,
        ...(whatsapp === "agreed" ? staffAgreement(ctx, now) : whatsapp === "withdrawn" ? NO_AGREEMENT : {}),
      },
      select: { id: true },
    });
    await recordAudit(tx, ctx, { action: "lead.update", entityType: "Lead", entityId: lead.id }, meta);
    if (whatsapp === "withdrawn") {
      await applyStop(tx, ctx.gym.id, lead.id, "NO_CONSENT", now);
      await cancelQueued(tx, ctx.gym.id, { leadId: lead.id }, "no_consent");
    }
    if (whatsapp) await recordAudit(tx, ctx, { action: `lead.whatsapp_${whatsapp}`, entityType: "Lead", entityId: lead.id }, meta);
    return { leadId: lead.id };
  });
}

export async function assignLead(ctx: TenantContext, input: { leadId: string; staffId: string | null }, meta: RequestMeta) {
  guard(ctx);
  return inTenant(ctx, async (tx) => {
    const lead = await findLead(tx, input.leadId);
    if (lead.assignedToStaffId && lead.assignedToStaffId !== ctx.staffId && !hasPermission(ctx, "marketing.manage")) {
      throw new ForbiddenError("This lead belongs to someone else.");
    }
    await assertAssignable(tx, ctx, input.staffId);
    const name = input.staffId ? (await tx.staffMember.findFirst({ where: { id: input.staffId }, select: { user: { select: { name: true } } } }))?.user.name : null;
    // Handing a lead to someone else tells them (the jobs run sends LEAD_NEW while newNotifiedAt is null).
    await tx.lead.update({ where: { id: lead.id }, data: { assignedToStaffId: input.staffId, newNotifiedAt: input.staffId && input.staffId !== ctx.staffId ? null : new Date() }, select: { id: true } });
    await addActivity(tx, ctx.gym.id, lead.id, "ASSIGNED", { staffId: ctx.staffId, body: name ? `Assigned to ${name}` : "Unassigned" });
    await recordAudit(tx, ctx, { action: "lead.assign", entityType: "Lead", entityId: lead.id, changes: { from: lead.assignedToStaffId, to: input.staffId } }, meta);
  });
}

async function reopenInTx(tx: Tx, ctx: TenantContext, lead: { id: string; phoneBlindIndex: string; memberId: string | null }, to: LeadStage) {
  const clash = await tx.lead.findFirst({
    where: { stage: OPEN, id: { not: lead.id }, OR: [{ phoneBlindIndex: lead.phoneBlindIndex }, ...(lead.memberId ? [{ memberId: lead.memberId }] : [])] },
    select: { id: true },
  });
  if (clash) throw new ValidationError("This person has a newer open lead. Work that one instead.");
  await tx.lead.update({ where: { id: lead.id }, data: { stage: to, lostReason: null, lostNote: null }, select: { id: true } });
  await addActivity(tx, ctx.gym.id, lead.id, "REOPENED", { staffId: ctx.staffId, body: `Reopened as ${LEAD_STAGE_LABELS[to]}` });
}

export async function moveStage(ctx: TenantContext, input: { leadId: string; stage: LeadStage }, meta: RequestMeta) {
  guard(ctx);
  if (input.stage === "TRIAL_BOOKED") throw new ValidationError("Use Book trial to give them a free trial.");
  return inTenant(ctx, async (tx) => {
    const lead = await findLead(tx, input.leadId);
    if (!canStaffMoveStage(lead.stage, input.stage)) {
      throw new ValidationError(
        input.stage === "JOINED" ? "A lead becomes Joined when a membership is sold to them." : input.stage === "LOST" ? "Use Mark as lost and give a reason." : "This lead can't be moved there."
      );
    }
    if (lead.stage === "LOST") await reopenInTx(tx, ctx, lead, input.stage);
    else {
      await tx.lead.update({ where: { id: lead.id }, data: { stage: input.stage }, select: { id: true } });
      await addActivity(tx, ctx.gym.id, lead.id, "STAGE_CHANGED", { staffId: ctx.staffId, body: `${LEAD_STAGE_LABELS[lead.stage]} → ${LEAD_STAGE_LABELS[input.stage]}` });
    }
    await recordAudit(tx, ctx, { action: "lead.stage", entityType: "Lead", entityId: lead.id, changes: { from: lead.stage, to: input.stage } }, meta);
  });
}

export async function markLost(ctx: TenantContext, input: { leadId: string; reason: LostReason; note: string | null }, meta: RequestMeta) {
  guard(ctx);
  return inTenant(ctx, async (tx) => markLostInTx(tx, ctx, await findLead(tx, input.leadId), input, meta));
}

/** Mark as lost inside a caller's transaction (also used when a call ends "Not interested"). */
export async function markLostInTx(tx: Tx, ctx: TenantContext, lead: { id: string; stage: LeadStage }, input: { reason: LostReason; note: string | null }, meta: RequestMeta) {
  if (!isOpenStage(lead.stage)) throw new ValidationError("Only an open lead can be marked as lost.");
  await tx.lead.update({
    where: { id: lead.id },
    data: { stage: "LOST", lostReason: input.reason, lostNote: input.note, nextFollowUpAt: null, nextFollowUpNote: null },
    select: { id: true },
  });
  await addActivity(tx, ctx.gym.id, lead.id, "LOST", { staffId: ctx.staffId, body: [LOST_REASON_LABELS[input.reason], input.note].filter(Boolean).join(": ") });
  await applyStop(tx, ctx.gym.id, lead.id, "LOST", new Date());
  await recordAudit(tx, ctx, { action: "lead.lost", entityType: "Lead", entityId: lead.id, changes: { reason: input.reason } }, meta);
}

export async function reopenLead(ctx: TenantContext, input: { leadId: string }, meta: RequestMeta) {
  guard(ctx);
  return inTenant(ctx, async (tx) => {
    const lead = await findLead(tx, input.leadId);
    if (lead.stage !== "LOST") throw new ValidationError("Only a lost lead can be reopened.");
    await reopenInTx(tx, ctx, lead, "CONTACTED");
    await recordAudit(tx, ctx, { action: "lead.reopen", entityType: "Lead", entityId: lead.id }, meta);
  });
}

/**
 * "Stop automatic messages for {name}" on the lead page: nothing automatic goes to this lead until staff
 * turn it back on (a running enquiry sequence stops, queued messages are cancelled).
 */
export async function stopAutomatic(ctx: TenantContext, input: { leadId: string }, meta: RequestMeta) {
  guard(ctx);
  return inTenant(ctx, async (tx) => {
    const lead = await findLead(tx, input.leadId);
    if (lead.autoOffAt) return;
    const now = new Date();
    await tx.lead.update({ where: { id: lead.id }, data: { autoOffAt: now, autoOffById: ctx.staffId ?? null }, select: { id: true } });
    await applyStop(tx, ctx.gym.id, lead.id, "STAFF", now);
    await cancelQueued(tx, ctx.gym.id, { leadId: lead.id }, "stopped");
    await addActivity(tx, ctx.gym.id, lead.id, "AUTO_STOPPED", { staffId: ctx.staffId, body: `Automatic messages stopped by ${ctx.user.name}` });
    await recordAudit(tx, ctx, { action: "lead.auto_stopped", entityType: "Lead", entityId: lead.id }, meta);
  });
}

/**
 * "Turn back on": a sequence that staff stopped resumes from its next step, at that step's next 10:00
 * that isn't in the past (missed steps aren't sent). A sequence that ended for another reason stays ended.
 */
export async function resumeAutomatic(ctx: TenantContext, input: { leadId: string }, meta: RequestMeta) {
  guard(ctx);
  return inTenant(ctx, async (tx) => {
    const lead = await findLead(tx, input.leadId);
    if (!lead.autoOffAt) return;
    const now = new Date();
    const restart = lead.autoStatus === "STOPPED" && lead.autoEndReason === "STAFF" && isOpenStage(lead.stage);
    let autoShiftDays = lead.autoShiftDays;
    if (restart) {
      const [facts, settings] = await Promise.all([leadAutomationFacts(tx, ctx.gym.id, [lead.id], now), leadAutomationSettings(tx, ctx.gym.id)]);
      const f = facts.get(lead.id);
      if (f) autoShiftDays = resumeShiftDays({ ...f, autoOffAt: null }, settings, now, ctx.gym.timezone);
    }
    await tx.lead.update({
      where: { id: lead.id },
      data: { autoOffAt: null, autoOffById: null, ...(restart ? { autoStatus: "RUNNING", autoEndReason: null, autoEndedAt: null, autoShiftDays } : {}) },
      select: { id: true },
    });
    await addActivity(tx, ctx.gym.id, lead.id, "AUTO_STOPPED", { staffId: ctx.staffId, body: "Automatic messages turned back on" });
    await recordAudit(tx, ctx, { action: "lead.auto_resumed", entityType: "Lead", entityId: lead.id, changes: { restarted: restart, autoShiftDays } }, meta);
  });
}

/** A gym-local "YYYY-MM-DDTHH:mm" as an instant. */
export function localDueDate(ctx: TenantContext, dueAt: string): Date {
  const [date, time] = dueAt.split("T");
  return localDateTime(date, time, ctx.gym.timezone);
}

export async function setFollowUp(ctx: TenantContext, input: { leadId: string; dueAt: string; note: string }, meta: RequestMeta) {
  guard(ctx);
  const dueAt = localDueDate(ctx, input.dueAt);
  return inTenant(ctx, async (tx) => {
    const lead = await findLead(tx, input.leadId);
    if (!isOpenStage(lead.stage)) throw new ValidationError("Follow-ups are for open leads.");
    await setFollowUpInTx(tx, ctx, lead.id, dueAt, input.note, meta);
  });
}

/** Set the next follow-up inside a caller's transaction (the lead is known to be open). */
export async function setFollowUpInTx(tx: Tx, ctx: TenantContext, leadId: string, dueAt: Date, note: string, meta: RequestMeta) {
  await tx.lead.update({ where: { id: leadId }, data: { nextFollowUpAt: dueAt, nextFollowUpNote: note, followUpNotifiedAt: null }, select: { id: true } });
  await addActivity(tx, ctx.gym.id, leadId, "FOLLOW_UP_SET", { staffId: ctx.staffId, body: `${formatDateTime(dueAt, ctx.gym.timezone)}: ${note}` });
  await recordAudit(tx, ctx, { action: "lead.follow_up", entityType: "Lead", entityId: leadId }, meta);
}

const LOG_DEFAULTS = { NOTE: "", CALL: "Called", WHATSAPP: "Opened a WhatsApp chat" } as const;

export async function logActivity(ctx: TenantContext, input: { leadId: string; kind: "NOTE" | "CALL" | "WHATSAPP"; body: string }, meta: RequestMeta): Promise<{ waUrl: string | null }> {
  guard(ctx);
  if (input.kind === "NOTE" && !input.body) throw new ValidationError("Write a note", { body: ["Write a note"] });
  return inTenant(ctx, async (tx) => {
    const lead = await findLead(tx, input.leadId);
    await addActivity(tx, ctx.gym.id, lead.id, input.kind, { staffId: ctx.staffId, body: input.body || LOG_DEFAULTS[input.kind] });
    await recordAudit(tx, ctx, { action: `lead.${input.kind.toLowerCase()}`, entityType: "Lead", entityId: lead.id }, meta);
    return { waUrl: input.kind === "WHATSAPP" ? whatsappUrl(leadCrypto(ctx.gym.id, lead.id).decPhone(lead.phoneEnc)) : null };
  });
}

/** Staff pick the member when several share the lead's phone (a family on one number). */
export async function linkMember(ctx: TenantContext, input: { leadId: string; memberId: string }, meta: RequestMeta) {
  guard(ctx);
  return inTenant(ctx, async (tx) => {
    const lead = await findLead(tx, input.leadId);
    if (!isOpenStage(lead.stage)) throw new ValidationError("Only an open lead can be linked.");
    const member = await tx.member.findFirst({ where: { id: input.memberId, deletedAt: null, phoneBlindIndex: lead.phoneBlindIndex }, select: { id: true, memberNumber: true } });
    if (!member) throw new NotFoundError("Choose one of the members with this phone number.");
    const clash = await tx.lead.findFirst({ where: { stage: OPEN, memberId: member.id, id: { not: lead.id } }, select: { id: true } });
    if (clash) throw new ValidationError("That member already has an open lead.");
    await tx.lead.update({ where: { id: lead.id }, data: { memberId: member.id }, select: { id: true } });
    await addActivity(tx, ctx.gym.id, lead.id, "MATCHED_MEMBER", { staffId: ctx.staffId, body: `Linked to member #${member.memberNumber}` });
    await recordAudit(tx, ctx, { action: "lead.link_member", entityType: "Lead", entityId: lead.id, changes: { memberId: member.id } }, meta);
  });
}

/**
 * Delete a lead and its history. With deleteProspect, its trial visitor is removed too, but only
 * while they are still a trial visitor who never paid (docs/MARKETING.md, D15).
 */
export async function deleteLead(ctx: TenantContext, input: { leadId: string; deleteProspect: boolean }, meta: RequestMeta) {
  guard(ctx, "marketing.manage");
  return inTenant(ctx, async (tx) => {
    const lead = await findLead(tx, input.leadId);
    let prospectRemoved = false;
    if (input.deleteProspect && lead.memberId) {
      const member = await tx.member.findFirst({ where: { id: lead.memberId, prospect: true, deletedAt: null }, select: { id: true, _count: { select: { invoices: true } } } });
      if (member && member._count.invoices === 0) {
        await tx.member.update({ where: { id: member.id }, data: { deletedAt: new Date() }, select: { id: true } });
        prospectRemoved = true;
      }
    }
    await tx.lead.delete({ where: { id: lead.id } });
    await recordAudit(tx, ctx, { action: "lead.delete", entityType: "Lead", entityId: lead.id, changes: { name: fullName(lead), prospectRemoved } }, meta);
    return { prospectRemoved };
  });
}
