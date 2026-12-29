import "server-only";
import { addDays, formatDate, fromDateString, localTime, toDateString, type DateString } from "@/domain/dates";
import { stageAfterTrialVisit } from "@/domain/marketing";
import { formatMoney } from "@/domain/money";
import type { Tx } from "@/server/db/context";
import type { TenantContext } from "@/server/tenant/types";
import { todayFor } from "../members/shared";
import { leadConsentSource, optInFromLead } from "../whatsapp/consent";
import { applyStop } from "../whatsapp/lead-automation";
import { cancelQueued, queueMessage } from "../whatsapp/queue";
import { addActivity, OPEN } from "./shared";

/** A current or upcoming paid (non-trial) membership: they're already a member, so not a new join. */
export async function hasPaidMembership(tx: Tx, memberId: string, today: DateString, exceptMembershipId?: string): Promise<boolean> {
  const n = await tx.membership.count({
    where: { memberId, status: { in: ["ACTIVE", "FROZEN"] }, endDate: { gte: fromDateString(today) }, plan: { type: { not: "TRIAL" } }, ...(exceptMembershipId ? { id: { not: exceptMembershipId } } : {}) },
  });
  return n > 0;
}

/**
 * The open lead for this member: linked to them, or (e.g. from the join page) unlinked with their
 * phone number when no one else shares it — then it's linked now.
 */
async function openLeadFor(tx: Tx, ctx: TenantContext, memberId: string) {
  const linked = await tx.lead.findFirst({ where: { memberId, stage: OPEN }, select: { id: true, stage: true } });
  if (linked) return linked;
  const member = await tx.member.findUnique({ where: { id: memberId }, select: { phoneBlindIndex: true, memberNumber: true } });
  if (!member?.phoneBlindIndex) return null;
  if ((await tx.member.count({ where: { phoneBlindIndex: member.phoneBlindIndex, deletedAt: null } })) !== 1) return null;
  const lead = await tx.lead.findFirst({ where: { phoneBlindIndex: member.phoneBlindIndex, memberId: null, stage: OPEN }, select: { id: true, stage: true } });
  if (!lead) return null;
  await tx.lead.update({ where: { id: lead.id }, data: { memberId }, select: { id: true } });
  await addActivity(tx, ctx.gym.id, lead.id, "MATCHED_MEMBER", { automatic: true, body: `Matched to member #${member.memberNumber} by phone`, data: { memberId } });
  return lead;
}

/**
 * Automatic tracking (docs/MARKETING.md D6–D9, D18). Called inside the transactions that record a
 * check-in, a fingerprint punch, a sale, a voided invoice, or a member's phone. They run whether or
 * not the gym's plan includes marketing, so turning the feature on later shows true history.
 *
 * onCheckIn also runs in device context (an /iclock punch): it may read and move the lead and add
 * automatic history, nothing else (see the device_* policies in the marketing migration).
 */

const METHOD_LABELS = { BIOMETRIC: "fingerprint", QR: "QR code", MEMBER_ID: "member number", NAME_SEARCH: "front desk" } as const;

export async function onCheckIn(
  tx: Tx,
  gymId: string,
  memberId: string,
  info: { method: keyof typeof METHOD_LABELS; at: Date; timeZone: string; locationName?: string }
): Promise<void> {
  const lead = await tx.lead.findFirst({ where: { memberId, stage: OPEN }, select: { id: true, stage: true, trialVisitedAt: true } });
  if (!lead) return;
  const next = stageAfterTrialVisit(lead.stage);
  if (!next) return;
  await tx.lead.updateMany({
    where: { id: lead.id },
    data: { stage: next, trialVisitedAt: lead.trialVisitedAt ?? info.at, nextFollowUpAt: null, nextFollowUpNote: null, followUpNotifiedAt: null },
  });
  const where = info.locationName ? ` at ${info.locationName}` : "";
  await addActivity(tx, gymId, lead.id, "TRIAL_VISIT", {
    automatic: true,
    body: `Checked in by ${METHOD_LABELS[info.method]}${where}, ${formatDate(info.at, info.timeZone)} ${localTime(info.at, info.timeZone)}`,
  });
}

/**
 * Trial memberships that overlap a paid membership starting on `startDate` end the day before it
 * (or are cancelled when they hadn't started). Called by the sale before its overlap check.
 */
export async function endTrialsBefore(tx: Tx, memberId: string, startDate: DateString): Promise<void> {
  const trials = await tx.membership.findMany({
    where: { memberId, plan: { type: "TRIAL" }, status: { in: ["ACTIVE", "FROZEN"] }, endDate: { gte: fromDateString(startDate) } },
    select: { id: true, startDate: true },
  });
  for (const t of trials) {
    const lastDay = addDays(startDate, -1);
    if (toDateString(t.startDate) <= lastDay) await tx.membership.update({ where: { id: t.id }, data: { endDate: fromDateString(lastDay) }, select: { id: true } });
    else await tx.membership.update({ where: { id: t.id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: "Joined" }, select: { id: true } });
  }
}

export async function onMembershipSold(
  tx: Tx,
  ctx: TenantContext,
  sale: { memberId: string; membershipId: string; invoiceId: string; totalMinor: number; planType: string; planName: string }
): Promise<void> {
  if (sale.planType === "TRIAL") return;
  const flipped = await tx.member.updateMany({ where: { id: sale.memberId, prospect: true }, data: { prospect: false } });
  // WhatsApp: reminders about an earlier membership are moot once the next one is sold.
  await cancelQueued(tx, ctx.gym.id, { memberId: sale.memberId, kinds: ["EXPIRING", "EXPIRED"] }, "renewed");
  if (flipped.count > 0) {
    // A trial visitor became a member: their lead's WhatsApp agreement carries over, then the welcome.
    const agreed = await tx.lead.findFirst({ where: { memberId: sale.memberId, whatsappUpdates: true }, select: { whatsappUpdatesSource: true } });
    if (agreed) await optInFromLead(tx, sale.memberId, leadConsentSource(agreed.whatsappUpdatesSource));
    await queueMessage(tx, ctx.gym.id, { memberId: sale.memberId, kind: "WELCOME", dedupeKey: `welcome:${sale.memberId}`, values: {} });
  }
  // A renewal by someone who is already a member isn't a new join.
  if (await hasPaidMembership(tx, sale.memberId, todayFor(ctx), sale.membershipId)) return;
  const lead = await openLeadFor(tx, ctx, sale.memberId);
  if (!lead) return;
  await tx.lead.update({
    where: { id: lead.id },
    data: {
      stageBeforeJoin: lead.stage,
      stage: "JOINED",
      joinedAt: new Date(),
      joinedInvoiceId: sale.invoiceId,
      joinedAmountMinor: sale.totalMinor,
      nextFollowUpAt: null,
      nextFollowUpNote: null,
      followUpNotifiedAt: null,
    },
    select: { id: true },
  });
  await addActivity(tx, ctx.gym.id, lead.id, "JOINED", { automatic: true, body: `${sale.planName}, ${formatMoney(sale.totalMinor, ctx.gym.currency)}`, data: { invoiceId: sale.invoiceId, wasProspect: flipped.count > 0 } });
  await applyStop(tx, ctx.gym.id, lead.id, "JOINED", new Date());
}

export async function onInvoiceVoided(tx: Tx, ctx: TenantContext, invoiceId: string): Promise<void> {
  const lead = await tx.lead.findFirst({ where: { joinedInvoiceId: invoiceId }, select: { id: true, stageBeforeJoin: true, memberId: true, phoneBlindIndex: true } });
  if (lead) {
    // Reopening must not clash with a newer open lead for the same person (partial unique indexes).
    const clash = await tx.lead.findFirst({
      where: { stage: OPEN, id: { not: lead.id }, OR: [{ phoneBlindIndex: lead.phoneBlindIndex }, ...(lead.memberId ? [{ memberId: lead.memberId }] : [])] },
      select: { id: true },
    });
    const back = clash ? "LOST" : (lead.stageBeforeJoin ?? "TRIAL_VISITED");
    await tx.lead.update({
      where: { id: lead.id },
      data: {
        stage: back,
        ...(back === "LOST" ? { lostReason: "OTHER", lostNote: "Joining invoice voided" } : {}),
        stageBeforeJoin: null,
        joinedAt: null,
        joinedInvoiceId: null,
        joinedAmountMinor: null,
      },
      select: { id: true },
    });
    await addActivity(tx, ctx.gym.id, lead.id, "JOIN_REVERSED", { automatic: true, body: "Joining invoice voided" });
  }
  // The member is a trial visitor again if they were one before this sale and it was their only paid membership.
  const invoice = await tx.invoice.findUnique({ where: { id: invoiceId }, select: { memberId: true } });
  if (!invoice?.memberId || !lead) return;
  const joined = await tx.leadActivity.findMany({ where: { leadId: lead.id, kind: "JOINED" }, select: { data: true }, orderBy: { at: "desc" } });
  const wasProspect = joined.some((a) => (a.data as { invoiceId?: string; wasProspect?: boolean } | null)?.invoiceId === invoiceId && (a.data as { wasProspect?: boolean }).wasProspect === true);
  if (!wasProspect) return;
  const paid = await tx.membership.count({ where: { memberId: invoice.memberId, status: { not: "CANCELLED" }, plan: { type: { not: "TRIAL" } } } });
  if (paid === 0) await tx.member.update({ where: { id: invoice.memberId }, data: { prospect: true }, select: { id: true } });
}

/** A member was added or got a new phone: link the open, unlinked lead with that phone (if unambiguous). */
export async function linkLeadByPhone(tx: Tx, ctx: TenantContext, memberId: string, blindIndex: string | null): Promise<void> {
  if (!blindIndex) return;
  const sharing = await tx.member.count({ where: { phoneBlindIndex: blindIndex, deletedAt: null } });
  if (sharing !== 1) return;
  if (await tx.lead.findFirst({ where: { memberId, stage: OPEN }, select: { id: true } })) return;
  // A paying member's phone (e.g. a parent enquiring for their child) isn't the lead.
  if (await hasPaidMembership(tx, memberId, todayFor(ctx))) return;
  const lead = await tx.lead.findFirst({ where: { phoneBlindIndex: blindIndex, memberId: null, stage: OPEN }, select: { id: true } });
  if (!lead) return;
  const member = await tx.member.findUniqueOrThrow({ where: { id: memberId }, select: { memberNumber: true } });
  await tx.lead.update({ where: { id: lead.id }, data: { memberId }, select: { id: true } });
  await addActivity(tx, ctx.gym.id, lead.id, "MATCHED_MEMBER", { automatic: true, body: `Matched to member #${member.memberNumber} by phone`, data: { memberId } });
}
