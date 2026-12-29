import { addDays, diffDays, localDate, localDateTime, localTime, type DateString } from "./dates";
import type { LeadStage } from "./marketing";
import { classifyWaError, WA_KIND_LABEL, type WaLeadKind } from "./whatsapp";

/**
 * Automatic WhatsApp to enquiries and trials (docs/superpowers/specs/2026-12-29-lead-follow-ups-part-2-design.md).
 * One pure function decides, from a lead's facts, the gym's settings and "now", what to do next and what
 * is coming. The jobs worker applies the actions; the lead page shows `upcoming` and `blocked`.
 */

export type LeadAutoStatus = "RUNNING" | "STOPPED" | "FINISHED";
export type LeadAutoEndReason =
  | "REPLIED"
  | "TRIAL_BOOKED"
  | "TALKED"
  | "JOINED"
  | "LOST"
  | "OPTED_OUT"
  | "NO_CONSENT"
  | "STAFF"
  | "NO_WHATSAPP"
  | "DISCONNECTED"
  | "FIRST_NOT_SENT"
  | "CALL_TASK"
  /** A member's guest: the member sent the invite, so First reply and its reminders don't go. */
  | "GUEST_PASS";

export type OutboxFact = { status: string; createdAt: Date; sentAt: Date | null; errorCode: number | null };

export type LeadAutoFacts = {
  id: string;
  stage: LeadStage;
  /** `whatsappUpdates` and `whatsappUpdatesAt`: the agreement for lead messages. */
  agreed: boolean;
  agreedAt: Date | null;
  /** The latest STOP for this phone in the gym, on any lead or member. */
  latestOptOutAt: Date | null;
  autoOffAt: Date | null;
  autoStatus: LeadAutoStatus | null;
  autoStartedAt: Date | null;
  autoShiftDays: number;
  repliedAt: Date | null;
  /** The latest CALL, WHATSAPP or NOTE a person logged. */
  staffContactAt: Date | null;
  /** The latest call outcome Talked or Busy (the app's sheet). */
  talkedAt: Date | null;
  hasFollowUp: boolean;
  /** Another lead with this phone is being messaged, or had a First reply in the last 30 days. */
  phoneTaken: boolean;
  /** Outbox rows by kind: the enquiry ones, and the current trial's. */
  outbox: Partial<Record<WaLeadKind, OutboxFact>>;
  trial: { membershipId: string; bookedAt: Date; startDate: DateString; endDate: DateString; visitedAt: Date | null } | null;
};

export type LeadAutoSettings = {
  connected: boolean;
  kinds: Record<WaLeadKind, { on: boolean; live: boolean; enabledAt: Date | null }>;
};

export type LeadAutoAction =
  | { type: "start" }
  | { type: "queue"; kind: WaLeadKind; dedupeKey: string; notAfter: Date }
  | { type: "finish"; sent: number; setFollowUp: boolean }
  | { type: "stop"; reason: LeadAutoEndReason; followUpNote: string | null };

export type PlannedStep = { at: Date; label: string };

export const LEAD_NOTES = {
  noReply: (n: number) => `No reply to ${n} WhatsApp message${n === 1 ? "" : "s"}`,
  replied: "Replied on WhatsApp",
  unreachable: "WhatsApp didn't reach them — call them",
  cameForTrial: "Came for the trial, not joined yet",
} as const;

const HOUR = 3_600_000;
const START_WINDOW = 24 * HOUR;
const REMINDERS = [
  { kind: "LEAD_REMINDER_1", offset: 1, key: "lead-r1" },
  { kind: "LEAD_REMINDER_2", offset: 3, key: "lead-r2" },
] as const;
/** Rows that will go, or went: everything except the ones that never reached the person. */
const GONE = new Set(["FAILED", "CANCELLED", "EXPIRED"]);
const DELIVERED = new Set(["SENT", "DELIVERED", "READ"]);

const live = (s: LeadAutoSettings, kind: WaLeadKind) => s.kinds[kind].on && s.kinds[kind].live;
const after = (a: Date | null, b: Date | null) => !!a && (!b || a.getTime() > b.getTime());
const isOptedOut = (f: LeadAutoFacts) => !!f.latestOptOutAt && !after(f.agreedAt, f.latestOptOutAt);
const hasAgreement = (f: LeadAutoFacts) => f.agreed && !!f.agreedAt && !isOptedOut(f);

/** Why nothing can be sent to this lead now, or null. */
function blockedReason(f: LeadAutoFacts, s: LeadAutoSettings): string | null {
  if (isOptedOut(f)) return "They replied STOP";
  if (!hasAgreement(f)) return "No WhatsApp agreement yet";
  if (!s.connected) return "WhatsApp isn't connected";
  if (f.autoOffAt) return "Automatic messages are stopped for this lead";
  return null;
}

/** The day First reply reached WhatsApp, once it has. */
function firstDay(f: LeadAutoFacts, tz: string): DateString | null {
  const first = f.outbox.LEAD_FIRST;
  return first && DELIVERED.has(first.status) && first.sentAt ? localDate(first.sentAt, tz) : null;
}

/** A reminder counts when it has a row that didn't fail, or it is on and will go. */
function reminderCounts(f: LeadAutoFacts, s: LeadAutoSettings, kind: WaLeadKind): boolean {
  const r = f.outbox[kind];
  return r ? !GONE.has(r.status) || !!r.sentAt : live(s, kind);
}

/** How many enquiry messages this lead gets in all: First reply and the reminders that will go. */
export function enquiryOf(f: LeadAutoFacts, s: LeadAutoSettings): number {
  return 1 + REMINDERS.filter((r) => reminderCounts(f, s, r.kind)).length;
}

/** The call task's day: the day after the last step that was scheduled. */
function callTaskDay(f: LeadAutoFacts, s: LeadAutoSettings, first: DateString): DateString {
  const last = Math.max(0, ...REMINDERS.filter((r) => !!f.outbox[r.kind] || live(s, r.kind)).map((r) => r.offset));
  return addDays(first, last + 1 + f.autoShiftDays);
}

/** The first check that ends a running sequence, in the design's order. */
function stopReason(f: LeadAutoFacts, s: LeadAutoSettings): { reason: LeadAutoEndReason; followUpNote: string | null } | null {
  const stop = (reason: LeadAutoEndReason, followUpNote: string | null = null) => ({ reason, followUpNote });
  if (isOptedOut(f)) return stop("OPTED_OUT");
  if (!hasAgreement(f)) return stop("NO_CONSENT");
  if (f.autoOffAt) return stop("STAFF");
  if (f.stage === "LOST") return stop("LOST");
  if (f.stage === "JOINED") return stop("JOINED");
  if (f.stage === "TRIAL_BOOKED" || f.stage === "TRIAL_VISITED") return stop("TRIAL_BOOKED");
  if (after(f.repliedAt, f.autoStartedAt)) return stop("REPLIED");
  if (after(f.talkedAt, f.autoStartedAt)) return stop("TALKED");
  if (!s.connected) return stop("DISCONNECTED");
  const first = f.outbox.LEAD_FIRST;
  if (!first) return stop("FIRST_NOT_SENT");
  if (first.status === "FAILED" && classifyWaError(first.errorCode) === "permanent") return stop("NO_WHATSAPP", LEAD_NOTES.unreachable);
  if (GONE.has(first.status)) return stop("FIRST_NOT_SENT");
  return null;
}

function planEnquiry(f: LeadAutoFacts, s: LeadAutoSettings, now: Date, tz: string, actions: LeadAutoAction[], upcoming: PlannedStep[]) {
  if (f.autoStatus === null) {
    const first = s.kinds.LEAD_FIRST;
    const canStart =
      f.stage === "NEW" &&
      hasAgreement(f) &&
      !f.autoOffAt &&
      !f.staffContactAt &&
      !f.phoneTaken &&
      s.connected &&
      live(s, "LEAD_FIRST") &&
      !!first.enabledAt &&
      f.agreedAt!.getTime() >= first.enabledAt.getTime() &&
      now.getTime() - f.agreedAt!.getTime() <= START_WINDOW;
    if (canStart) {
      actions.push({ type: "start" }, { type: "queue", kind: "LEAD_FIRST", dedupeKey: `lead-first:${f.id}`, notAfter: new Date(now.getTime() + START_WINDOW) });
    }
    return;
  }
  if (f.autoStatus !== "RUNNING") return;

  const stop = stopReason(f, s);
  if (stop) {
    actions.push({ type: "stop", ...stop });
    return;
  }
  const first = firstDay(f, tz);
  if (!first) {
    upcoming.push({ at: now, label: `WhatsApp: ${WA_KIND_LABEL.LEAD_FIRST}` });
    return;
  }

  const callDay = callTaskDay(f, s, first);
  const callAt = localDateTime(callDay, "10:00", tz);
  if (now.getTime() >= callAt.getTime()) {
    const sent = (["LEAD_FIRST", "LEAD_REMINDER_1", "LEAD_REMINDER_2"] as const).filter((k) => !!f.outbox[k]?.sentAt).length;
    actions.push({ type: "finish", sent, setFollowUp: !f.hasFollowUp });
    return;
  }

  let coming = (["LEAD_FIRST", "LEAD_REMINDER_1", "LEAD_REMINDER_2"] as const).filter((k) => {
    const r = f.outbox[k];
    return !!r && (!GONE.has(r.status) || !!r.sentAt);
  }).length;
  for (const r of REMINDERS) {
    if (f.outbox[r.kind] || !live(s, r.kind)) continue;
    const date = addDays(first, r.offset + f.autoShiftDays);
    const from = localDateTime(date, "10:00", tz);
    const until = localDateTime(date, "21:00", tz);
    if (now.getTime() >= until.getTime()) continue; // its day has passed: skipped, never late
    if (now.getTime() >= from.getTime()) {
      actions.push({ type: "queue", kind: r.kind, dedupeKey: `${r.key}:${f.id}`, notAfter: until });
    } else {
      upcoming.push({ at: from, label: `WhatsApp: ${WA_KIND_LABEL[r.kind]}` });
    }
    coming++;
  }
  if (!f.hasFollowUp) upcoming.push({ at: callAt, label: `Call task: ${LEAD_NOTES.noReply(coming).replace(/^No/, "no")}` });
}

function planTrial(f: LeadAutoFacts, s: LeadAutoSettings, now: Date, tz: string, actions: LeadAutoAction[], upcoming: PlannedStep[]) {
  const t = f.trial;
  if (!t || blockedReason(f, s)) return;
  const t0 = now.getTime();
  const consider = (kind: WaLeadKind, from: Date, until: Date, event: Date, dedupeKey: string) => {
    const k = s.kinds[kind];
    if (!live(s, kind) || f.outbox[kind] || !k.enabledAt || event.getTime() < k.enabledAt.getTime()) return;
    if (from.getTime() >= until.getTime() || t0 >= until.getTime()) return;
    if (t0 >= from.getTime()) actions.push({ type: "queue", kind, dedupeKey, notAfter: until });
    else upcoming.push({ at: from, label: `WhatsApp: ${WA_KIND_LABEL[kind]}` });
  };

  if (f.stage === "TRIAL_BOOKED") {
    const bookedUntil = new Date(Math.min(t.bookedAt.getTime() + 24 * HOUR, localDateTime(t.startDate, "21:00", tz).getTime()));
    consider("TRIAL_BOOKED", t.bookedAt, bookedUntil, t.bookedAt, `trial-booked:${t.membershipId}`);

    const eve = addDays(t.startDate, -1);
    const eveAt = localDateTime(eve, "18:00", tz);
    const booked = f.outbox.TRIAL_BOOKED;
    const tooSoon = !!booked && booked.createdAt.getTime() > eveAt.getTime() - 12 * HOUR;
    const bookedSameEve = t.bookedAt.getTime() > eveAt.getTime() - 12 * HOUR && live(s, "TRIAL_BOOKED") && !booked;
    if (!tooSoon && !bookedSameEve) consider("TRIAL_TOMORROW", eveAt, localDateTime(eve, "21:00", tz), eveAt, `trial-tomorrow:${t.membershipId}:${t.startDate}`);

    const missed = addDays(t.endDate, 1);
    const missedAt = localDateTime(missed, "10:00", tz);
    consider("TRIAL_MISSED", missedAt, localDateTime(missed, "21:00", tz), missedAt, `trial-missed:${t.membershipId}`);
  }

  if (f.stage === "TRIAL_VISITED" && t.visitedAt) {
    const visitDay = localDate(t.visitedAt, tz);
    consider("TRIAL_AFTER", new Date(t.visitedAt.getTime() + 2 * HOUR), localDateTime(visitDay, "21:00", tz), t.visitedAt, `trial-after:${t.membershipId}`);
    const taskDay = addDays(visitDay, 2);
    if (!f.hasFollowUp && taskDay <= t.endDate && localDateTime(taskDay, "10:00", tz).getTime() > t0) {
      upcoming.push({ at: localDateTime(taskDay, "10:00", tz), label: `Call task: ${LEAD_NOTES.cameForTrial.charAt(0).toLowerCase()}${LEAD_NOTES.cameForTrial.slice(1)}` });
    }
  }
}

export function planLeadAutomation(f: LeadAutoFacts, s: LeadAutoSettings, now: Date, tz: string): { actions: LeadAutoAction[]; upcoming: PlannedStep[]; blocked: string | null } {
  const actions: LeadAutoAction[] = [];
  const upcoming: PlannedStep[] = [];
  planEnquiry(f, s, now, tz, actions, upcoming);
  planTrial(f, s, now, tz, actions, upcoming);
  upcoming.sort((a, b) => a.at.getTime() - b.at.getTime());
  return { actions, upcoming, blocked: blockedReason(f, s) };
}

/**
 * Turning messages back on: how many days to move the steps still to come so the next one lands on
 * the next 10:00 that isn't in the past (design: "Staff stop on the lead page").
 */
export function resumeShiftDays(f: LeadAutoFacts, s: LeadAutoSettings, now: Date, tz: string): number {
  const first = firstDay(f, tz);
  if (!first) return f.autoShiftDays;
  const next = REMINDERS.find((r) => !f.outbox[r.kind] && live(s, r.kind));
  const stepDay = next ? addDays(first, next.offset + f.autoShiftDays) : callTaskDay(f, s, first);
  const today = localDate(now, tz);
  const target = localTime(now, tz) <= "10:00" ? today : addDays(today, 1);
  return f.autoShiftDays + Math.max(0, diffDays(stepDay, target));
}
