import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { addDays, dayBounds, toDateString, type DateString } from "@/domain/dates";
import { CALL_OUTCOME_LABELS, CALL_OUTCOMES, defaultScope, NEW_ENQUIRY_NOTE, OUTCOME_NOTES, outcomesFor, type CallOutcome, type FollowUpDay, type FollowUpScope } from "@/domain/follow-ups";
import { enquiryOf } from "@/domain/lead-automation";
import { formatMemberNumber } from "@/domain/member-search";
import { isOpenStage, LEAD_SOURCE_LABELS, LEAD_STAGE_LABELS, type LeadStage } from "@/domain/marketing";
import { isEnquiryKind, isLeadKind, type WaLeadKind } from "@/domain/whatsapp";
import type { CallOutcomeInput } from "@/lib/validation/marketing";
import { recordAudit } from "@/server/audit/tenant-audit";
import { ValidationError } from "@/server/errors";
import type { Tx } from "@/server/db/context";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, assertWritable, hasPermission, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { localDueDate, markLostInTx, setFollowUpInTx } from "./leads";
import { todayFor } from "../members/shared";
import { addActivity, assertDueAhead, assertMarketing, findLead, fullName, leadCrypto, marketingAvailable, OPEN } from "./shared";
import { bookTrialInTx } from "./trial";
import { applyStop, leadAutomationFacts, leadAutomationSettings } from "../whatsapp/lead-automation";

/**
 * Lead follow-ups on the phone (docs/superpowers/specs/2026-12-27-lead-follow-ups-design.md):
 * what happened on a call and when to call next, saved all at once; the list of who to call.
 */

const ASKS_FOR_NEXT_CALL: readonly CallOutcome[] = ["TALKED", "NO_ANSWER", "BUSY"];

/**
 * Save a call's outcome in one transaction, through the same steps as Mark as lost, Book trial
 * and Set follow-up: if any step refuses (a trial for someone who is already a member, say), the
 * lead stays exactly as it was.
 */
export async function recordCallOutcome(
  ctx: TenantContext,
  input: { leadId: string } & CallOutcomeInput,
  meta: RequestMeta
): Promise<{ outcome: CallOutcome; nextFollowUpAt: Date | null; trialStartDate: DateString | null; lost: boolean }> {
  assertCan(ctx, "leads.manage");
  assertMarketing(ctx);
  assertWritable(ctx);
  const { outcome } = input;
  let dueAt: Date | null = null;
  if (ASKS_FOR_NEXT_CALL.includes(outcome)) {
    if (!input.dueAt) throw new ValidationError("Choose when to call next", { dueAt: ["Choose when to call next"] });
    dueAt = localDueDate(ctx, input.dueAt);
    assertDueAhead(dueAt);
  }
  if (outcome === "TRIAL" && !input.trialDate) throw new ValidationError("Choose the trial day", { trialDate: ["Choose the trial day"] });

  return inTenant(ctx, async (tx) => {
    // One save at a time per lead (the same lock a trial booking takes; it is re-entrant).
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lead:${input.leadId}`}))`;
    const lead = await findLead(tx, input.leadId);
    if (!isOpenStage(lead.stage)) throw new ValidationError("Follow-ups are for open leads.");
    if (!outcomesFor(lead.stage).includes(outcome)) throw new ValidationError("This lead already has a trial. Change it on the web.");

    let stage: LeadStage = lead.stage;
    let trialStartDate: DateString | null = null;
    if (outcome === "NOT_INTERESTED") {
      await markLostInTx(tx, ctx, lead, { reason: "NOT_INTERESTED", note: input.note }, meta);
      stage = "LOST";
    } else if (outcome === "TRIAL") {
      await bookTrialInTx(tx, ctx, { leadId: lead.id, startDate: input.trialDate!, managerOverride: false }, meta, { canPickMember: false });
      stage = "TRIAL_BOOKED";
      trialStartDate = input.trialDate;
    } else {
      // Someone answered: a New lead is now Contacted.
      if (lead.stage === "NEW" && (outcome === "TALKED" || outcome === "BUSY")) {
        stage = "CONTACTED";
        await tx.lead.update({ where: { id: lead.id }, data: { stage }, select: { id: true } });
        await addActivity(tx, ctx.gym.id, lead.id, "STAGE_CHANGED", { staffId: ctx.staffId, body: `${LEAD_STAGE_LABELS.NEW} → ${LEAD_STAGE_LABELS.CONTACTED}` });
      }
      await setFollowUpInTx(tx, ctx, lead.id, dueAt!, input.note ?? OUTCOME_NOTES[outcome as keyof typeof OUTCOME_NOTES], meta);
      // Someone answered the phone: the automatic WhatsApp reminders have done their job.
      if (outcome === "TALKED" || outcome === "BUSY") await applyStop(tx, ctx.gym.id, lead.id, "TALKED", new Date());
    }

    const label = CALL_OUTCOME_LABELS[outcome];
    await addActivity(tx, ctx.gym.id, lead.id, input.fromCall ? "CALL" : "NOTE", { staffId: ctx.staffId, body: input.note ? `${label}: ${input.note}` : label, data: { outcome } });
    await recordAudit(tx, ctx, { action: "lead.call_outcome", entityType: "Lead", entityId: lead.id, changes: { outcome, from: lead.stage, to: stage } }, meta);
    return { outcome, nextFollowUpAt: dueAt, trialStartDate, lost: stage === "LOST" };
  });
}

// ─────────────────────────────── Who to call ───────────────────────────────

/** The app shows follow-ups to staff who work leads, when the plan has Marketing. */
export function followUpsAvailable(ctx: TenantContext): boolean {
  return hasPermission(ctx, "leads.manage") && marketingAvailable(ctx);
}

export type FollowUpLead = {
  id: string;
  name: string;
  firstName: string;
  phone: string;
  stage: LeadStage;
  source: string;
  dueAt: string;
  /** A follow-up date was set (otherwise a New lead, due from when it came in). */
  dated: boolean;
  note: string;
  unassigned: boolean;
  /** The latest call, WhatsApp chat or outcome by staff (automatic messages aren't contact). */
  lastContact: { kind: "CALL" | "WHATSAPP" | "NOTE"; at: string; outcome: CallOutcome | null } | null;
  /** The latest automatic WhatsApp sent to the lead; step and of for enquiry messages ("2 of 3"). */
  autoWhatsApp: { at: string; kind: WaLeadKind; step: number | null; of: number | null } | null;
  /** They replied on WhatsApp since the last outcome staff saved. */
  repliedAt: string | null;
  /** The gym uses its WhatsApp number in the WhatsApp Business app too (coexistence), so staff can read replies there. */
  canReadReplies: boolean;
  /** A member gave them a guest pass: whose guest, for which day, and when it was sent. */
  guestOf: { memberName: string; memberNumber: string; visitDate: DateString; sentAt: string } | null;
};
export type DoneLead = {
  id: string;
  name: string;
  outcome: CallOutcome;
  at: string;
  next: { kind: "followUp"; at: string } | { kind: "trial"; date: DateString } | { kind: "lost" } | null;
};
export type FollowUpList = {
  scope: FollowUpScope;
  day: FollowUpDay;
  today: DateString;
  counts: Record<FollowUpDay, number>;
  progress: { done: number; total: number };
  leads: FollowUpLead[];
  doneToday: DoneLead[];
};

const PAGE = 200;
type Range = { from: Date | null; to: Date };

function outcomeOf(data: unknown): CallOutcome | null {
  const o = (data as { outcome?: unknown } | null)?.outcome;
  return typeof o === "string" && (CALL_OUTCOMES as readonly string[]).includes(o) ? (o as CallOutcome) : null;
}

/**
 * Due = the follow-up date, or, for a New lead nobody has dated, when it came in, unless automatic
 * WhatsApp is following it up (it comes back by the call task, a reply or a stop). The null branch is
 * spelled out: `{ not: "RUNNING" }` alone would drop leads that never had a sequence.
 */
function dueWhere({ from, to }: Range): Prisma.LeadWhereInput {
  const range = from ? { gte: from, lt: to } : { lt: to };
  return {
    OR: [{ nextFollowUpAt: range }, { stage: "NEW", nextFollowUpAt: null, createdAt: range, OR: [{ autoStatus: null }, { autoStatus: { not: "RUNNING" } }] }],
  };
}

/** Mine = assigned to me or to nobody (so join-form and Meta leads aren't missed). */
function scopeWhere(ctx: TenantContext, scope: FollowUpScope): Prisma.LeadWhereInput {
  return scope === "mine" ? { OR: [{ assignedToStaffId: ctx.staffId ?? "__none__" }, { assignedToStaffId: null }] } : {};
}

const openDue = (ctx: TenantContext, scope: FollowUpScope, range: Range): Prisma.LeadWhereInput => ({ AND: [{ stage: OPEN }, scopeWhere(ctx, scope), dueWhere(range)] });
const dueOf = (l: { nextFollowUpAt: Date | null; createdAt: Date }) => l.nextFollowUpAt ?? l.createdAt;

/** Today's figures: counts per day, outcomes saved today, and progress (a lead counts once). */
async function todayFigures(tx: Tx, ctx: TenantContext, scope: FollowUpScope) {
  const today = todayFor(ctx);
  const t = dayBounds(today, ctx.gym.timezone);
  const tm = dayBounds(addDays(today, 1), ctx.gym.timezone);
  const ranges: Record<FollowUpDay, Range> = { overdue: { from: null, to: t.start }, today: { from: t.start, to: t.end }, tomorrow: { from: t.end, to: tm.end } };
  // One query at a time: they share the transaction's connection.
  const counts = { overdue: 0, today: 0, tomorrow: 0 };
  for (const d of ["overdue", "today", "tomorrow"] as const) counts[d] = await tx.lead.count({ where: openDue(ctx, scope, ranges[d]) });

  // Outcomes saved today (latest per lead), for leads in scope.
  const rows = await tx.leadActivity.findMany({
    where: { kind: { in: ["CALL", "NOTE"] }, at: { gte: t.start }, lead: scopeWhere(ctx, scope) },
    select: { leadId: true, data: true, at: true },
    orderBy: { at: "asc" },
  });
  const outcomes = new Map<string, { outcome: CallOutcome; at: Date }>();
  for (const r of rows) {
    const outcome = outcomeOf(r.data);
    if (outcome) outcomes.set(r.leadId, { outcome, at: r.at });
  }
  // Done leads still to call by the end of today count as done, not twice.
  const stillDue = new Set(
    outcomes.size
      ? (await tx.lead.findMany({ where: { id: { in: [...outcomes.keys()] }, ...openDue(ctx, scope, { from: null, to: t.end }) }, select: { id: true } })).map((l) => l.id)
      : []
  );
  const progress = { done: outcomes.size, total: outcomes.size + counts.overdue + counts.today - stillDue.size };
  return { today, ranges, counts, outcomes, stillDue, progress };
}

const LEAD_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  phoneEnc: true,
  stage: true,
  source: true,
  nextFollowUpAt: true,
  nextFollowUpNote: true,
  createdAt: true,
  assignedToStaffId: true,
  waRepliedAt: true,
  guestPass: { select: { visitDate: true, createdAt: true, member: { select: { firstName: true, lastName: true, memberNumber: true } } } },
} satisfies Prisma.LeadSelect;

/**
 * Per lead: the latest automatic WhatsApp sent, with its place in the enquiry sequence: the number
 * of enquiry messages sent so far, so a skipped reminder never reads "3 of 2".
 */
async function autoWhatsAppFor(tx: Tx, ctx: TenantContext, leadIds: string[]): Promise<Map<string, NonNullable<FollowUpLead["autoWhatsApp"]>>> {
  const out = new Map<string, NonNullable<FollowUpLead["autoWhatsApp"]>>();
  if (!leadIds.length) return out;
  const rows = await tx.whatsAppMessage.findMany({
    where: { leadId: { in: leadIds }, sentAt: { not: null } },
    select: { leadId: true, kind: true, sentAt: true },
    orderBy: { sentAt: "desc" },
  });
  const latest = new Map<string, { kind: WaLeadKind; sentAt: Date }>();
  const enquiriesSent = new Map<string, number>();
  for (const r of rows) {
    if (!r.leadId || !isLeadKind(r.kind)) continue;
    if (!latest.has(r.leadId)) latest.set(r.leadId, { kind: r.kind, sentAt: r.sentAt! });
    if (isEnquiryKind(r.kind)) enquiriesSent.set(r.leadId, (enquiriesSent.get(r.leadId) ?? 0) + 1);
  }
  const enquiries = [...latest].filter(([, m]) => isEnquiryKind(m.kind)).map(([id]) => id);
  // One query at a time on the transaction.
  const facts = enquiries.length ? await leadAutomationFacts(tx, ctx.gym.id, enquiries, new Date()) : new Map();
  const settings = enquiries.length ? await leadAutomationSettings(tx, ctx.gym.id) : null;
  for (const [id, m] of latest) {
    const f = facts.get(id);
    const step = isEnquiryKind(m.kind) ? (enquiriesSent.get(id) ?? 1) : null;
    out.set(id, { at: m.sentAt.toISOString(), kind: m.kind, step, of: step && f && settings ? Math.max(step, enquiryOf(f, settings)) : null });
  }
  return out;
}

async function cardsFor(tx: Tx, ctx: TenantContext, leads: Prisma.LeadGetPayload<{ select: typeof LEAD_SELECT }>[]): Promise<FollowUpLead[]> {
  const contacts = leads.length
    ? await tx.leadActivity.findMany({
        where: { leadId: { in: leads.map((l) => l.id) }, kind: { in: ["CALL", "WHATSAPP", "NOTE"] }, automatic: false },
        select: { leadId: true, kind: true, at: true, data: true },
        orderBy: { at: "desc" },
        take: 2000,
      })
    : [];
  const last = new Map<string, FollowUpLead["lastContact"]>();
  const lastOutcomeAt = new Map<string, Date>();
  for (const c of contacts) {
    const outcome = outcomeOf(c.data);
    if (outcome && !lastOutcomeAt.has(c.leadId)) lastOutcomeAt.set(c.leadId, c.at);
    if (last.has(c.leadId)) continue;
    if (c.kind === "NOTE" && !outcome) continue; // other notes ("Enquired again") aren't contact
    last.set(c.leadId, { kind: c.kind as "CALL" | "WHATSAPP" | "NOTE", at: c.at.toISOString(), outcome });
  }
  const auto = await autoWhatsAppFor(tx, ctx, leads.map((l) => l.id));
  const conn = leads.length ? await tx.whatsAppConnection.findUnique({ where: { gymId: ctx.gym.id }, select: { coexistence: true } }) : null;
  const repliedAt = (l: { id: string; waRepliedAt: Date | null }) => {
    const outcomeAt = lastOutcomeAt.get(l.id);
    return l.waRepliedAt && (!outcomeAt || l.waRepliedAt > outcomeAt) ? l.waRepliedAt.toISOString() : null;
  };
  return leads
    .map((l) => ({
      id: l.id,
      name: fullName(l),
      firstName: l.firstName,
      phone: leadCrypto(ctx.gym.id, l.id).decPhone(l.phoneEnc),
      stage: l.stage,
      source: LEAD_SOURCE_LABELS[l.source],
      dueAt: dueOf(l).toISOString(),
      dated: !!l.nextFollowUpAt,
      note: l.nextFollowUpNote ?? (l.nextFollowUpAt ? "" : NEW_ENQUIRY_NOTE),
      unassigned: !l.assignedToStaffId,
      lastContact: last.get(l.id) ?? null,
      autoWhatsApp: auto.get(l.id) ?? null,
      repliedAt: repliedAt(l),
      canReadReplies: conn?.coexistence ?? false,
      guestOf: l.guestPass
        ? { memberName: fullName(l.guestPass.member), memberNumber: formatMemberNumber(l.guestPass.member.memberNumber), visitDate: toDateString(l.guestPass.visitDate), sentAt: l.guestPass.createdAt.toISOString() }
        : null,
    }))
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
}

/** Leads done today that aren't due again today, with what happened and what comes next. */
async function doneTodayOf(tx: Tx, figures: Awaited<ReturnType<typeof todayFigures>>): Promise<DoneLead[]> {
  const ids = [...figures.outcomes.keys()].filter((id) => !figures.stillDue.has(id));
  if (!ids.length) return [];
  const leads = await tx.lead.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true, stage: true, nextFollowUpAt: true, trialMembershipId: true } });
  const trialIds = leads.filter((l) => l.stage === "TRIAL_BOOKED" && l.trialMembershipId).map((l) => l.trialMembershipId!);
  const trials = new Map(
    trialIds.length ? (await tx.membership.findMany({ where: { id: { in: trialIds } }, select: { id: true, startDate: true } })).map((m) => [m.id, toDateString(m.startDate)] as const) : []
  );
  return leads
    .map((l) => {
      const o = figures.outcomes.get(l.id)!;
      const trial = l.trialMembershipId ? trials.get(l.trialMembershipId) : undefined;
      const next: DoneLead["next"] =
        l.stage === "LOST" ? { kind: "lost" } : trial && l.stage === "TRIAL_BOOKED" ? { kind: "trial", date: trial } : isOpenStage(l.stage) && l.nextFollowUpAt ? { kind: "followUp", at: l.nextFollowUpAt.toISOString() } : null;
      return { id: l.id, name: fullName(l), outcome: o.outcome, at: o.at.toISOString(), next };
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}

function guardFollowUps(ctx: TenantContext) {
  assertCan(ctx, "leads.manage");
  assertMarketing(ctx);
}

/**
 * Who to call: counts for Overdue, Today and Tomorrow, today's progress, the chosen day's leads
 * (at most 200; the counts are exact) and, on Today, the leads done today. Reading works on a
 * read-only gym; saving doesn't.
 */
export async function followUpList(ctx: TenantContext, q: { scope?: FollowUpScope; day?: FollowUpDay }): Promise<FollowUpList> {
  guardFollowUps(ctx);
  const scope = q.scope ?? defaultScope(ctx.role);
  return inTenant(ctx, async (tx) => {
    const f = await todayFigures(tx, ctx, scope);
    const day = q.day ?? (f.counts.today === 0 && f.counts.overdue > 0 ? "overdue" : "today");
    const rows = await tx.lead.findMany({
      where: openDue(ctx, scope, f.ranges[day]),
      select: LEAD_SELECT,
      orderBy: [{ nextFollowUpAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
      take: PAGE,
    });
    return {
      scope,
      day,
      today: f.today,
      counts: f.counts,
      progress: f.progress,
      leads: await cardsFor(tx, ctx, rows),
      doneToday: day === "today" ? await doneTodayOf(tx, f) : [],
    };
  });
}

/** The Dashboard card: to call by the end of today, overdue, progress and the next lead. Null when not available. */
export async function followUpSummary(ctx: TenantContext) {
  if (!followUpsAvailable(ctx)) return null;
  const scope = defaultScope(ctx.role);
  return inTenant(ctx, async (tx) => {
    const f = await todayFigures(tx, ctx, scope);
    const first = await tx.lead.findMany({
      where: openDue(ctx, scope, { from: null, to: f.ranges.today.to }),
      select: LEAD_SELECT,
      orderBy: [{ nextFollowUpAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
      take: 50,
    });
    const next = first.sort((a, b) => dueOf(a).getTime() - dueOf(b).getTime())[0];
    // Gym-wide, for everyone who sees the card: automatic messages to leads sent today, and leads who replied today.
    const day = f.ranges.today;
    const sentToday = await tx.whatsAppMessage.count({ where: { leadId: { not: null }, sentAt: { gte: day.from!, lt: day.to } } });
    const repliedToday = await tx.lead.count({ where: { waRepliedAt: { gte: day.from!, lt: day.to } } });
    return {
      scope,
      toCall: f.counts.overdue + f.counts.today,
      overdue: f.counts.overdue,
      done: f.progress.done,
      total: f.progress.total,
      next: next
        ? { id: next.id, name: fullName(next), firstName: next.firstName, stage: next.stage, dated: next.nextFollowUpAt !== null, phone: leadCrypto(ctx.gym.id, next.id).decPhone(next.phoneEnc), dueAt: dueOf(next).toISOString() }
        : null,
      autoWhatsApp: { sentToday, repliedToday },
    };
  });
}
