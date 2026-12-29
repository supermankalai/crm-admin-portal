import "server-only";
import { addDays, formatDateTime, fromDateString, localDate, toDateString } from "@/domain/dates";
import { LEAD_NOTES, planLeadAutomation, type LeadAutoEndReason, type LeadAutoFacts, type LeadAutoSettings, type OutboxFact } from "@/domain/lead-automation";
import type { LeadStage } from "@/domain/marketing";
import { WA_ENQUIRY_KINDS, WA_LEAD_KINDS, type WaLeadKind } from "@/domain/whatsapp";
import type { Tx } from "@/server/db/context";
import type { OwnerClient } from "@/server/db/owner";
import { logger } from "@/server/logger";
import { addActivity } from "../marketing/shared";
import { cancelQueued, queueLeadMessage } from "./queue";

/**
 * The jobs worker's step for automatic lead messages (docs/superpowers/specs/2026-12-29-lead-follow-ups-part-2-design.md,
 * "The planner"). Every minute, per gym: gather each candidate lead's facts, ask planLeadAutomation what
 * to do, and apply it in one transaction per lead.
 */

const HOUR = 3_600_000;
const MAX_LEADS = 500;
const SAME_PHONE_DAYS = 30;
const TALKED_OUTCOMES = new Set(["TALKED", "BUSY"]);

export type LeadAutoRun = { started: number; queued: number; finished: number; stopped: number };

/**
 * The gym's connection and its seven lead messages, as the planner sees them. Connected means the
 * sender will use it: CONNECTED, or PAYMENT_NEEDED (paused for a while, then retried). A connection
 * that needs reconnecting starts nothing, and running sequences stop, so leads go back to Follow-ups.
 */
export async function leadAutomationSettings(tx: Tx, gymId: string): Promise<LeadAutoSettings> {
  const [conn, rows] = await Promise.all([
    tx.whatsAppConnection.findUnique({ where: { gymId }, select: { status: true } }),
    tx.whatsAppTemplate.findMany({ where: { gymId, kind: { in: [...WA_LEAD_KINDS] } }, select: { kind: true, enabled: true, liveName: true, liveBlocked: true, enabledAt: true } }),
  ]);
  const byKind = new Map(rows.map((r) => [r.kind, r]));
  const kinds = Object.fromEntries(
    WA_LEAD_KINDS.map((k) => {
      const r = byKind.get(k);
      return [k, { on: !!r?.enabled, live: !!r?.liveName && !r.liveBlocked, enabledAt: r?.enabledAt ?? null }];
    })
  ) as LeadAutoSettings["kinds"];
  return { connected: conn?.status === "CONNECTED" || conn?.status === "PAYMENT_NEEDED", kinds };
}

/** The dedupe key each lead kind's row has for this lead and its current trial. */
function keyFor(kind: WaLeadKind, leadId: string, trial: { membershipId: string; startDate: string } | null): string | null {
  switch (kind) {
    case "LEAD_FIRST":
      return `lead-first:${leadId}`;
    case "LEAD_REMINDER_1":
      return `lead-r1:${leadId}`;
    case "LEAD_REMINDER_2":
      return `lead-r2:${leadId}`;
    case "TRIAL_BOOKED":
      return trial && `trial-booked:${trial.membershipId}`;
    case "TRIAL_TOMORROW":
      return trial && `trial-tomorrow:${trial.membershipId}:${trial.startDate}`;
    case "TRIAL_AFTER":
      return trial && `trial-after:${trial.membershipId}`;
    case "TRIAL_MISSED":
      return trial && `trial-missed:${trial.membershipId}`;
  }
}

const latest = (a: Date | null, b: Date | null) => (!a ? b : !b ? a : a.getTime() >= b.getTime() ? a : b);

/** Everything the planner needs about these leads, read in a handful of queries. */
export async function leadAutomationFacts(tx: Tx, gymId: string, leadIds: string[], now: Date): Promise<Map<string, LeadAutoFacts>> {
  const out = new Map<string, LeadAutoFacts>();
  if (!leadIds.length) return out;
  const leads = await tx.lead.findMany({
    where: { gymId, id: { in: leadIds } },
    select: {
      id: true,
      stage: true,
      phoneBlindIndex: true,
      whatsappUpdates: true,
      whatsappUpdatesAt: true,
      autoOffAt: true,
      autoStatus: true,
      autoStartedAt: true,
      autoShiftDays: true,
      waRepliedAt: true,
      nextFollowUpAt: true,
      trialMembershipId: true,
      trialVisitedAt: true,
    },
  });
  const phones = [...new Set(leads.map((l) => l.phoneBlindIndex))];
  const trialIds = leads.flatMap((l) => (l.trialMembershipId ? [l.trialMembershipId] : []));
  const [leadStops, memberStops, busy, messages, activities, trials] = await Promise.all([
    tx.lead.groupBy({ by: ["phoneBlindIndex"], where: { gymId, phoneBlindIndex: { in: phones }, waOptOutAt: { not: null } }, _max: { waOptOutAt: true } }),
    tx.member.groupBy({ by: ["phoneBlindIndex"], where: { gymId, phoneBlindIndex: { in: phones }, whatsappOptOutAt: { not: null } }, _max: { whatsappOptOutAt: true } }),
    tx.lead.findMany({
      where: {
        gymId,
        phoneBlindIndex: { in: phones },
        OR: [{ autoStatus: "RUNNING" }, { waMessages: { some: { kind: "LEAD_FIRST", createdAt: { gte: new Date(now.getTime() - SAME_PHONE_DAYS * 24 * HOUR) } } } }],
      },
      select: { id: true, phoneBlindIndex: true },
    }),
    tx.whatsAppMessage.findMany({ where: { gymId, leadId: { in: leadIds } }, select: { leadId: true, kind: true, dedupeKey: true, status: true, createdAt: true, sentAt: true, errorCode: true } }),
    tx.leadActivity.findMany({
      where: { gymId, leadId: { in: leadIds }, OR: [{ kind: { in: ["CALL", "WHATSAPP", "NOTE"] }, automatic: false }, { kind: "TRIAL_BOOKED" }] },
      select: { leadId: true, kind: true, at: true, data: true },
    }),
    tx.membership.findMany({ where: { gymId, id: { in: trialIds } }, select: { id: true, startDate: true, endDate: true, createdAt: true } }),
  ]);

  const stopByPhone = new Map<string, Date | null>();
  for (const s of leadStops) stopByPhone.set(s.phoneBlindIndex, latest(stopByPhone.get(s.phoneBlindIndex) ?? null, s._max.waOptOutAt));
  for (const s of memberStops) if (s.phoneBlindIndex) stopByPhone.set(s.phoneBlindIndex, latest(stopByPhone.get(s.phoneBlindIndex) ?? null, s._max.whatsappOptOutAt));
  const trialById = new Map(trials.map((t) => [t.id, t]));

  for (const l of leads) {
    const acts = activities.filter((a) => a.leadId === l.id);
    let staffContactAt: Date | null = null;
    let talkedAt: Date | null = null;
    let bookedAt: Date | null = null;
    for (const a of acts) {
      if (a.kind === "TRIAL_BOOKED") {
        bookedAt = latest(bookedAt, a.at);
        continue;
      }
      const data = a.data as { outcome?: string; enquiredAgain?: boolean } | null;
      if (data?.enquiredAgain) continue; // logged by Add enquiry, not staff talking to them
      staffContactAt = latest(staffContactAt, a.at);
      const outcome = data?.outcome;
      if ((a.kind === "CALL" || a.kind === "NOTE") && outcome && TALKED_OUTCOMES.has(outcome)) talkedAt = latest(talkedAt, a.at);
    }
    const ms = l.trialMembershipId ? trialById.get(l.trialMembershipId) : undefined;
    const trial = ms
      ? { membershipId: ms.id, bookedAt: bookedAt ?? ms.createdAt, startDate: toDateString(ms.startDate), endDate: toDateString(ms.endDate), visitedAt: l.trialVisitedAt }
      : null;
    const outbox: Partial<Record<WaLeadKind, OutboxFact>> = {};
    for (const kind of WA_LEAD_KINDS) {
      const key = keyFor(kind, l.id, trial);
      const m = key ? messages.find((x) => x.leadId === l.id && x.dedupeKey === key) : undefined;
      if (m) outbox[kind] = { status: m.status, createdAt: m.createdAt, sentAt: m.sentAt, errorCode: m.errorCode };
    }
    out.set(l.id, {
      id: l.id,
      stage: l.stage as LeadStage,
      agreed: l.whatsappUpdates,
      agreedAt: l.whatsappUpdatesAt,
      latestOptOutAt: stopByPhone.get(l.phoneBlindIndex) ?? null,
      autoOffAt: l.autoOffAt,
      autoStatus: l.autoStatus,
      autoStartedAt: l.autoStartedAt,
      autoShiftDays: l.autoShiftDays,
      repliedAt: l.waRepliedAt,
      staffContactAt,
      talkedAt,
      hasFollowUp: !!l.nextFollowUpAt,
      phoneTaken: busy.some((b) => b.phoneBlindIndex === l.phoneBlindIndex && b.id !== l.id),
      outbox,
      trial,
    });
  }
  return out;
}

/**
 * Set the follow-up to now with a note, unless an earlier one is already set (design, Replies: a
 * later follow-up moves earlier; an earlier or overdue one stays). Returns whether it was set.
 */
export async function followUpNow(
  tx: Tx,
  gymId: string,
  leadId: string,
  note: string,
  now: Date,
  opts: { onlyIfNone?: boolean; data?: Record<string, unknown> } = {}
): Promise<boolean> {
  const r = await tx.lead.updateMany({
    where: { id: leadId, gymId, OR: opts.onlyIfNone ? [{ nextFollowUpAt: null }] : [{ nextFollowUpAt: null }, { nextFollowUpAt: { gt: now } }] },
    data: { nextFollowUpAt: now, nextFollowUpNote: note, followUpNotifiedAt: null },
  });
  if (!r.count) return false;
  const gym = await tx.gym.findUniqueOrThrow({ where: { id: gymId }, select: { timezone: true } });
  await addActivity(tx, gymId, leadId, "FOLLOW_UP_SET", { automatic: true, body: `${formatDateTime(now, gym.timezone)}: ${note}`, data: opts.data });
  return true;
}

/**
 * End a running enquiry sequence and cancel its queued messages. With a note, the follow-up is set
 * to now (see followUpNow). Returns whether a running sequence was stopped.
 */
export async function applyStop(tx: Tx, gymId: string, leadId: string, reason: LeadAutoEndReason, now: Date, followUpNote?: string | null): Promise<boolean> {
  const r = await tx.lead.updateMany({ where: { id: leadId, gymId, autoStatus: "RUNNING" }, data: { autoStatus: "STOPPED", autoEndReason: reason, autoEndedAt: now } });
  await cancelQueued(tx, gymId, { leadId, kinds: [...WA_ENQUIRY_KINDS] }, "sequence_over");
  if (r.count && followUpNote) await followUpNow(tx, gymId, leadId, followUpNote, now);
  return r.count > 0;
}

/** The leads worth looking at now, oldest agreement first (one sequence per phone: the oldest wins). */
async function candidates(db: OwnerClient, gymId: string, now: Date, timeZone: string): Promise<{ id: string; phoneBlindIndex: string }[]> {
  const select = { id: true, phoneBlindIndex: true, whatsappUpdatesAt: true, trialMembershipId: true } as const;
  const [enquiries, trials] = await Promise.all([
    db.lead.findMany({
      where: { gymId, OR: [{ autoStatus: "RUNNING" }, { autoStatus: null, stage: "NEW", whatsappUpdatesAt: { gte: new Date(now.getTime() - 24 * HOUR) } }] },
      select,
    }),
    db.lead.findMany({ where: { gymId, stage: { in: ["TRIAL_BOOKED", "TRIAL_VISITED"] }, whatsappUpdatesAt: { not: null }, trialMembershipId: { not: null } }, select }),
  ]);
  // Only trials not long over: Missed the trial goes the day after the end, and nothing after that.
  const live = trials.length
    ? new Set(
        (
          await db.membership.findMany({
            where: { gymId, id: { in: trials.map((t) => t.trialMembershipId!) }, endDate: { gte: fromDateString(addDays(localDate(now, timeZone), -2)) } },
            select: { id: true },
          })
        ).map((m) => m.id)
      )
    : new Set<string>();
  const all = new Map<string, (typeof enquiries)[number]>();
  for (const l of [...enquiries, ...trials.filter((t) => live.has(t.trialMembershipId!))]) all.set(l.id, l);
  return [...all.values()]
    .sort((a, b) => (a.whatsappUpdatesAt?.getTime() ?? 0) - (b.whatsappUpdatesAt?.getTime() ?? 0))
    .slice(0, MAX_LEADS)
    .map(({ id, phoneBlindIndex }) => ({ id, phoneBlindIndex }));
}

/** One gym's run: start, queue, finish and stop, one transaction per lead. */
export async function runLeadAutomation(db: OwnerClient, gymId: string, now: Date): Promise<LeadAutoRun> {
  const counts: LeadAutoRun = { started: 0, queued: 0, finished: 0, stopped: 0 };
  const gym = await db.gym.findUnique({ where: { id: gymId }, select: { timezone: true } });
  if (!gym) return counts;
  const tz = gym.timezone;
  const list = await candidates(db, gymId, now, tz);
  if (!list.length) return counts;
  const settings = await leadAutomationSettings(db, gymId);
  const facts = await leadAutomationFacts(db, gymId, list.map((l) => l.id), now);

  // A trial whose start date moved: its old "tomorrow" message no longer fits (design: "Dedupe keys").
  const tomorrow = await db.whatsAppMessage.findMany({ where: { gymId, kind: "TRIAL_TOMORROW", status: "QUEUED", leadId: { in: list.map((l) => l.id) } }, select: { id: true, leadId: true, dedupeKey: true } });
  const stale = tomorrow.filter((m) => {
    const t = facts.get(m.leadId!)?.trial;
    return t && m.dedupeKey !== `trial-tomorrow:${t.membershipId}:${t.startDate}`;
  });
  if (stale.length) await db.whatsAppMessage.updateMany({ where: { id: { in: stale.map((m) => m.id) }, status: "QUEUED" }, data: { status: "CANCELLED", statusReason: "trial_moved" } });

  const startedPhones = new Set<string>();
  for (const { id, phoneBlindIndex } of list) {
    const f = facts.get(id);
    if (!f) continue;
    if (startedPhones.has(phoneBlindIndex)) f.phoneTaken = true;
    const { actions } = planLeadAutomation(f, settings, now, tz);
    if (!actions.length) continue;
    try {
      const done = await db.$transaction(async (tx) => {
        const d: LeadAutoRun = { started: 0, queued: 0, finished: 0, stopped: 0 };
        for (const a of actions) {
          if (a.type === "start") {
            const r = await tx.lead.updateMany({ where: { id, gymId, autoStatus: null }, data: { autoStatus: "RUNNING", autoStartedAt: now, autoEndedAt: null, autoEndReason: null } });
            if (!r.count) return d; // another run got here first
            d.started++;
          } else if (a.type === "queue") {
            if ((await queueLeadMessage(tx, gymId, { leadId: id, kind: a.kind, dedupeKey: a.dedupeKey, notAfter: a.notAfter, now })) === "queued") d.queued++;
          } else if (a.type === "finish") {
            const r = await tx.lead.updateMany({ where: { id, gymId, autoStatus: "RUNNING" }, data: { autoStatus: "FINISHED", autoEndReason: "CALL_TASK", autoEndedAt: now } });
            if (!r.count) continue;
            d.finished++;
            if (a.setFollowUp) await followUpNow(tx, gymId, id, LEAD_NOTES.noReply(a.sent), now, { onlyIfNone: true });
          } else if (await applyStop(tx, gymId, id, a.reason, now, a.followUpNote)) {
            d.stopped++;
          }
        }
        return d;
      });
      if (done.started) startedPhones.add(phoneBlindIndex);
      counts.started += done.started;
      counts.queued += done.queued;
      counts.finished += done.finished;
      counts.stopped += done.stopped;
    } catch (error) {
      logger.error("lead automation failed", { gymId, leadId: id, error: error instanceof Error ? error.message : "unknown" });
    }
  }
  return counts;
}
