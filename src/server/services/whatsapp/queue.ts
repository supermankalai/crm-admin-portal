import "server-only";
import { createId } from "@paralleldrive/cuid2";
import { addDays, formatDate, fromDateString, localDate, localTime, toDateString, type DateString } from "@/domain/dates";
import { formatMoney } from "@/domain/money";
import type { LeadStage } from "@/domain/marketing";
import { isEnquiryKind, notAfterFor, type WaKind, type WaLeadKind, type WaTrialKind } from "@/domain/whatsapp";
import type { Tx } from "@/server/db/context";
import type { OwnerClient } from "@/server/db/owner";
import { messageCrypto } from "./shared";

/**
 * The outbox: every automatic message is a row queued in the same transaction as the event that
 * causes it (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md, "Sending").
 * The jobs worker sends them; the unique (gymId, dedupeKey) means one message per event, ever.
 */

/** Plans whose members get expiring/expired reminders (never free trials). */
const REMINDER_PLAN_TYPES = ["MONTHLY", "QUARTERLY", "YEARLY", "CLASS_PACK"] as const;

/** Why a message may not go to this member now, or null when it may. Checked when queueing and again before sending. */
export async function cannotMessage(tx: Tx, gymId: string, memberId: string, kind: WaKind): Promise<string | null> {
  const conn = await tx.whatsAppConnection.findUnique({ where: { gymId }, select: { status: true } });
  if (!conn || conn.status === "DISCONNECTED") return "not_connected";
  const t = await tx.whatsAppTemplate.findUnique({ where: { gymId_kind: { gymId, kind } }, select: { enabled: true, liveName: true, liveBlocked: true } });
  if (!t?.enabled) return "switched_off";
  if (!t.liveName || t.liveBlocked) return "no_wording";
  const m = await tx.member.findFirst({
    where: { id: memberId, gymId },
    select: { phoneEnc: true, whatsappOptIn: true, whatsappOptOutAt: true, deletedAt: true, prospect: true },
  });
  if (!m || m.deletedAt) return "member_removed";
  if (m.prospect) return "trial_visitor";
  if (!m.whatsappOptIn || m.whatsappOptOutAt) return "no_consent";
  if (!m.phoneEnc) return "no_phone";
  return null;
}

/**
 * The latest STOP for this phone number in the gym, on any lead or member (design, Consent: "STOP and
 * agreement share one phone number").
 */
export async function latestOptOutAt(tx: Tx, gymId: string, phoneBlindIndex: string): Promise<Date | null> {
  const [lead, member] = await Promise.all([
    tx.lead.aggregate({ where: { gymId, phoneBlindIndex, waOptOutAt: { not: null } }, _max: { waOptOutAt: true } }),
    tx.member.aggregate({ where: { gymId, phoneBlindIndex, whatsappOptOutAt: { not: null } }, _max: { whatsappOptOutAt: true } }),
  ]);
  const times = [lead._max.waOptOutAt, member._max.whatsappOptOutAt].filter((d): d is Date => !!d);
  return times.length ? new Date(Math.max(...times.map((d) => d.getTime()))) : null;
}

/** The stage each trial message is for; past it, the message no longer fits. */
const TRIAL_STAGE: Record<WaTrialKind, LeadStage> = { TRIAL_BOOKED: "TRIAL_BOOKED", TRIAL_TOMORROW: "TRIAL_BOOKED", TRIAL_MISSED: "TRIAL_BOOKED", TRIAL_AFTER: "TRIAL_VISITED" };

/**
 * Why a message may not go to this lead now, or null when it may (design: "Consent", "Sending").
 * Checked when queueing and again before sending.
 */
export async function cannotMessageLead(tx: Tx, gymId: string, leadId: string, kind: WaLeadKind): Promise<string | null> {
  const conn = await tx.whatsAppConnection.findUnique({ where: { gymId }, select: { status: true } });
  if (!conn || conn.status === "DISCONNECTED") return "not_connected";
  const t = await tx.whatsAppTemplate.findUnique({ where: { gymId_kind: { gymId, kind } }, select: { enabled: true, liveName: true, liveBlocked: true } });
  if (!t?.enabled) return "switched_off";
  if (!t.liveName || t.liveBlocked) return "no_wording";
  const lead = await tx.lead.findFirst({
    where: { id: leadId, gymId },
    select: { stage: true, phoneBlindIndex: true, whatsappUpdatesAt: true, autoOffAt: true, autoStatus: true, trialMembershipId: true },
  });
  if (!lead) return "lead_removed";
  if (!lead.whatsappUpdatesAt) return "no_consent";
  const stop = await latestOptOutAt(tx, gymId, lead.phoneBlindIndex);
  if (stop && stop.getTime() >= lead.whatsappUpdatesAt.getTime()) return "opted_out";
  if (lead.autoOffAt) return "stopped";
  if (lead.stage === "LOST" || lead.stage === "JOINED") return "closed";
  if (isEnquiryKind(kind)) return lead.autoStatus === "RUNNING" ? null : "sequence_over";
  if (!lead.trialMembershipId || lead.stage !== TRIAL_STAGE[kind as WaTrialKind]) return "trial_over";
  return null;
}

/**
 * Queue one message to a lead if every rule allows it. `name` (first name) and `gym` are added here,
 * and Trial booked's `date` (the trial's start, in the gym's date format). Repeating a dedupeKey is a no-op.
 */
export async function queueLeadMessage(
  tx: Tx,
  gymId: string,
  input: { leadId: string; kind: WaLeadKind; dedupeKey: string; values?: Record<string, string>; notAfter: Date; now?: Date }
): Promise<"queued" | "skipped"> {
  if (await cannotMessageLead(tx, gymId, input.leadId, input.kind)) return "skipped";
  const [gym, lead] = await Promise.all([
    tx.gym.findUniqueOrThrow({ where: { id: gymId }, select: { name: true, timezone: true } }),
    tx.lead.findFirstOrThrow({ where: { id: input.leadId, gymId }, select: { firstName: true, trialMembershipId: true } }),
  ]);
  const values: Record<string, string> = { name: lead.firstName, gym: gym.name, ...input.values };
  if (input.kind === "TRIAL_BOOKED" && !values.date && lead.trialMembershipId) {
    const trial = await tx.membership.findFirst({ where: { id: lead.trialMembershipId, gymId }, select: { startDate: true } });
    if (trial) values.date = formatDate(toDateString(trial.startDate), gym.timezone);
  }
  const now = input.now ?? new Date();
  const id = createId();
  const r = await tx.whatsAppMessage.createMany({
    data: [{ id, gymId, leadId: input.leadId, kind: input.kind, dedupeKey: input.dedupeKey, paramsEnc: messageCrypto(gymId, id).encParams(values), nextTryAt: now, notAfter: input.notAfter, createdAt: now }],
    skipDuplicates: true,
  });
  return r.count > 0 ? "queued" : "skipped";
}

/**
 * Queue one message if every rule allows it. `values` are the kind's own details; `name` (first name)
 * and `gym` are added here. Repeating the same dedupeKey is a no-op.
 */
export async function queueMessage(
  tx: Tx,
  gymId: string,
  input: { memberId: string; kind: WaKind; dedupeKey: string; values: Record<string, string>; endDate?: DateString | null; now?: Date }
): Promise<"queued" | "skipped"> {
  if (await cannotMessage(tx, gymId, input.memberId, input.kind)) return "skipped";
  const [gym, member] = await Promise.all([
    tx.gym.findUniqueOrThrow({ where: { id: gymId }, select: { name: true, timezone: true } }),
    tx.member.findFirstOrThrow({ where: { id: input.memberId, gymId }, select: { firstName: true } }),
  ]);
  const now = input.now ?? new Date();
  const id = createId();
  const values = { name: member.firstName, gym: gym.name, ...input.values };
  const r = await tx.whatsAppMessage.createMany({
    data: [
      {
        id,
        gymId,
        memberId: input.memberId,
        kind: input.kind,
        dedupeKey: input.dedupeKey,
        paramsEnc: messageCrypto(gymId, id).encParams(values),
        nextTryAt: now,
        notAfter: notAfterFor(input.kind, now, input.endDate ?? null, gym.timezone),
        createdAt: now,
      },
    ],
    skipDuplicates: true,
  });
  return r.count > 0 ? "queued" : "skipped";
}

/** Cancel messages still waiting to be sent. Returns how many. */
export async function cancelQueued(tx: Tx, gymId: string, where: { memberId?: string; leadId?: string; kinds?: WaKind[]; dedupePrefix?: string | string[] }, reason: string): Promise<number> {
  const prefixes = where.dedupePrefix === undefined ? [] : Array.isArray(where.dedupePrefix) ? where.dedupePrefix : [where.dedupePrefix];
  const r = await tx.whatsAppMessage.updateMany({
    where: {
      gymId,
      status: "QUEUED",
      ...(where.memberId ? { memberId: where.memberId } : {}),
      ...(where.leadId ? { leadId: where.leadId } : {}),
      ...(where.kinds ? { kind: { in: where.kinds } } : {}),
      ...(prefixes.length ? { OR: prefixes.map((p) => ({ dedupeKey: { startsWith: p } })) } : {}),
    },
    data: { status: "CANCELLED", statusReason: reason },
  });
  return r.count;
}

/** A payment's message: the amount and the date it was received. */
export async function queuePayment(tx: Tx, gymId: string, p: { paymentId: string; memberId: string; amountMinor: number; currency: string; receivedAt: Date; timeZone: string }) {
  if (p.amountMinor <= 0) return "skipped" as const;
  return queueMessage(tx, gymId, {
    memberId: p.memberId,
    kind: "PAYMENT",
    dedupeKey: `payment:${p.paymentId}`,
    values: { amount: formatMoney(p.amountMinor, p.currency), paid_on: formatDate(localDate(p.receivedAt, p.timeZone), p.timeZone) },
  });
}

/** Message keys of one membership's reminders (for cancelling them). */
export const reminderKeys = (membershipId: string) => [`expiring:${membershipId}:`, `expired:${membershipId}:`];

/**
 * Daily: queue "expiring" (X days before the end) and "expired" (the day after) from 9am gym time.
 * Runs every minute in the jobs worker; the dedupe key keeps it to one message per membership end.
 */
export async function queueDailyReminders(db: OwnerClient, gymId: string, now: Date): Promise<{ expiring: number; expired: number }> {
  const none = { expiring: 0, expired: 0 };
  const gym = await db.gym.findUnique({ where: { id: gymId }, select: { timezone: true } });
  if (!gym || localTime(now, gym.timezone) < "09:00") return none;
  const conn = await db.whatsAppConnection.findUnique({ where: { gymId }, select: { status: true } });
  if (!conn || conn.status === "DISCONNECTED") return none;
  const templates = await db.whatsAppTemplate.findMany({ where: { gymId, kind: { in: ["EXPIRING", "EXPIRED"] }, enabled: true }, select: { kind: true, daysBefore: true } });
  const today = localDate(now, gym.timezone);
  const counts = { ...none };

  for (const t of templates) {
    const kind = t.kind as "EXPIRING" | "EXPIRED";
    const end = kind === "EXPIRING" ? addDays(today, t.daysBefore) : addDays(today, -1);
    const memberships = await db.membership.findMany({
      where: {
        gymId,
        endDate: fromDateString(end),
        status: kind === "EXPIRING" ? "ACTIVE" : { in: ["ACTIVE", "EXPIRED"] },
        // Upgraded or transferred: it ended early on purpose, not a membership running out.
        endReason: null,
        plan: { type: { in: [...REMINDER_PLAN_TYPES] } },
        member: { deletedAt: null, prospect: false, whatsappOptIn: true, whatsappOptOutAt: null },
      },
      select: { id: true, memberId: true, endDate: true, plan: { select: { name: true } } },
    });
    for (const m of memberships) {
      const renewed = await db.membership.findFirst({
        where: { gymId, memberId: m.memberId, id: { not: m.id }, startDate: { gt: m.endDate }, status: { not: "CANCELLED" }, plan: { type: { not: "TRIAL" } } },
        select: { id: true },
      });
      if (renewed) continue;
      const endDate = toDateString(m.endDate);
      const r = await db.$transaction((tx) =>
        queueMessage(tx, gymId, {
          memberId: m.memberId,
          kind,
          dedupeKey: `${kind.toLowerCase()}:${m.id}:${endDate}`,
          values: { plan: m.plan.name, end_date: formatDate(endDate, gym.timezone) },
          endDate,
          now,
        })
      );
      if (r === "queued") counts[kind === "EXPIRING" ? "expiring" : "expired"] += 1;
    }
  }
  return counts;
}
