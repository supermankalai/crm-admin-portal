import { describe, expect, it } from "vitest";
import { addDays, localDateTime, type DateString } from "@/domain/dates";
import {
  enquiryOf,
  LEAD_NOTES,
  planLeadAutomation,
  resumeShiftDays,
  type LeadAutoAction,
  type LeadAutoFacts,
  type LeadAutoSettings,
  type OutboxFact,
} from "@/domain/lead-automation";
import { WA_LEAD_KINDS, type WaLeadKind } from "@/domain/whatsapp";

/** The planner for automatic lead messages (docs/superpowers/specs/2026-12-29-lead-follow-ups-part-2-design.md). */

const TZ = "Asia/Kolkata";
const F: DateString = "2027-01-10"; // the day First reply was sent
const at = (date: DateString, hhmm: string) => localDateTime(date, hhmm, TZ);
const day = (n: number) => addDays(F, n);
const H = 3_600_000;

function settings(over: Partial<Record<WaLeadKind, Partial<{ on: boolean; live: boolean; enabledAt: Date | null }>>> = {}, connected = true): LeadAutoSettings {
  const kinds = Object.fromEntries(WA_LEAD_KINDS.map((k) => [k, { on: true, live: true, enabledAt: at(day(-7), "09:00"), ...over[k] }])) as LeadAutoSettings["kinds"];
  return { connected, kinds };
}

function facts(over: Partial<LeadAutoFacts> = {}): LeadAutoFacts {
  return {
    id: "L1",
    stage: "NEW",
    agreed: true,
    agreedAt: at(F, "09:00"),
    latestOptOutAt: null,
    autoOffAt: null,
    autoStatus: null,
    autoStartedAt: null,
    autoShiftDays: 0,
    repliedAt: null,
    staffContactAt: null,
    talkedAt: null,
    hasFollowUp: false,
    phoneTaken: false,
    outbox: {},
    trial: null,
    ...over,
  };
}

const sent = (when: Date): OutboxFact => ({ status: "SENT", createdAt: when, sentAt: when, errorCode: null });
const row = (status: string, when: Date, errorCode: number | null = null): OutboxFact => ({ status, createdAt: when, sentAt: null, errorCode });

/** A sequence that started at 09:00 on F, First reply sent then. */
function running(over: Partial<LeadAutoFacts> = {}): LeadAutoFacts {
  return facts({ autoStatus: "RUNNING", autoStartedAt: at(F, "09:00"), ...over, outbox: { LEAD_FIRST: sent(at(F, "09:00")), ...over.outbox } });
}

const plan = (f: LeadAutoFacts, now: Date, s = settings()) => planLeadAutomation(f, s, now, TZ);
const kindsQueued = (actions: LeadAutoAction[]) => actions.flatMap((a) => (a.type === "queue" ? [a.kind] : []));

describe("starting the enquiry sequence", () => {
  it("starts a fresh agreed NEW lead", () => {
    const now = at(F, "09:01");
    expect(plan(facts(), now).actions).toEqual([{ type: "start" }, { type: "queue", kind: "LEAD_FIRST", dedupeKey: "lead-first:L1", notAfter: new Date(now.getTime() + 24 * H) }]);
  });

  it.each<[string, Partial<LeadAutoFacts>, LeadAutoSettings?]>([
    ["agreement older than 24 hours", { agreedAt: at(day(-2), "09:00") }],
    ["agreement before First reply was switched on", {}, settings({ LEAD_FIRST: { enabledAt: at(F, "10:00") } })],
    ["staff already contacted them", { staffContactAt: at(F, "08:59") }],
    ["another lead with this phone is being messaged", { phoneTaken: true }],
    ["First reply is off", {}, settings({ LEAD_FIRST: { on: false } })],
    ["First reply has no approved wording", {}, settings({ LEAD_FIRST: { live: false } })],
    ["they replied STOP after agreeing", { latestOptOutAt: new Date(at(F, "09:00").getTime() + 1000) }],
    ["not agreed", { agreed: false, agreedAt: null }],
    ["already past New", { stage: "CONTACTED" }],
    ["automatic messages stopped by staff", { autoOffAt: at(F, "09:00") }],
  ])("doesn't start when %s", (_, over, s) => {
    expect(plan(facts(over), at(F, "11:00"), s ?? settings()).actions).toEqual([]);
  });

  it("doesn't start when WhatsApp isn't connected", () => {
    expect(plan(facts(), at(F, "11:00"), settings({}, false)).actions).toEqual([]);
  });

  it("a STOP before a fresh tick doesn't block it", () => {
    expect(plan(facts({ latestOptOutAt: at(day(-30), "09:00") }), at(F, "11:00")).actions[0]).toEqual({ type: "start" });
  });
});

describe("the steps", () => {
  it("late-night enquiry: reminders count from the day First reply was sent", () => {
    // Agreed at 23:30 the day before; First reply held until 08:00 on F.
    const f = running({ agreedAt: at(day(-1), "23:30"), autoStartedAt: at(day(-1), "23:30"), outbox: { LEAD_FIRST: sent(at(F, "08:00")) } });
    expect(plan(f, at(F, "10:00")).actions).toEqual([]);
    expect(plan(f, at(day(1), "10:00")).actions).toEqual([{ type: "queue", kind: "LEAD_REMINDER_1", dedupeKey: "lead-r1:L1", notAfter: at(day(1), "21:00") }]);
  });

  it("waits while First reply is still on its way", () => {
    expect(plan(running({ outbox: { LEAD_FIRST: row("QUEUED", at(F, "09:00")) } }), at(day(1), "10:00")).actions).toEqual([]);
  });

  it("queues Reminder 2 on day 3 and nothing before 10:00", () => {
    const f = running({ outbox: { LEAD_REMINDER_1: sent(at(day(1), "10:00")) } });
    expect(plan(f, at(day(3), "09:59")).actions).toEqual([]);
    expect(kindsQueued(plan(f, at(day(3), "10:00")).actions)).toEqual(["LEAD_REMINDER_2"]);
  });

  it("an expired reminder keeps the next step's date", () => {
    const f = running({ outbox: { LEAD_REMINDER_1: row("EXPIRED", at(day(1), "10:00")) } });
    expect(kindsQueued(plan(f, at(day(3), "10:00")).actions)).toEqual(["LEAD_REMINDER_2"]);
  });

  it("a reminder whose day has passed is skipped, not sent late", () => {
    expect(plan(running(), at(day(1), "21:00")).actions).toEqual([]);
  });

  it.each<[string, LeadAutoSettings, number]>([
    ["both reminders", settings(), 4],
    ["Reminder 1 only", settings({ LEAD_REMINDER_2: { on: false } }), 2],
    ["Reminder 2 only", settings({ LEAD_REMINDER_1: { on: false } }), 4],
    ["no reminders", settings({ LEAD_REMINDER_1: { on: false }, LEAD_REMINDER_2: { on: false } }), 1],
  ])("the call task comes with %s on day %i", (_, s, n) => {
    expect(plan(running(), at(day(n), "09:59"), s).actions.some((a) => a.type === "finish")).toBe(false);
    expect(plan(running(), at(day(n), "10:00"), s).actions).toContainEqual({ type: "finish", sent: 1, setFollowUp: true });
  });

  it("the call task counts the messages actually sent", () => {
    const f = running({ outbox: { LEAD_REMINDER_1: sent(at(day(1), "10:00")), LEAD_REMINDER_2: sent(at(day(3), "10:00")) } });
    expect(plan(f, at(day(4), "10:05")).actions).toEqual([{ type: "finish", sent: 3, setFollowUp: true }]);
    expect(LEAD_NOTES.noReply(3)).toBe("No reply to 3 WhatsApp messages");
    expect(LEAD_NOTES.noReply(1)).toBe("No reply to 1 WhatsApp message");
  });

  it("finish never replaces a staff follow-up", () => {
    expect(plan(running({ hasFollowUp: true }), at(day(4), "10:00")).actions).toContainEqual({ type: "finish", sent: 1, setFollowUp: false });
  });

  it("enquiryOf counts First reply and the reminders that will go", () => {
    expect(enquiryOf(running(), settings())).toBe(3);
    expect(enquiryOf(running(), settings({ LEAD_REMINDER_2: { on: false } }))).toBe(2);
  });
});

describe("stopping", () => {
  const now = at(day(1), "10:00");
  it.each<[string, Partial<LeadAutoFacts>, LeadAutoSettings | null, string, string | null]>([
    ["opted out", { latestOptOutAt: at(F, "12:00") }, null, "OPTED_OUT", null],
    ["agreement withdrawn", { agreed: false, agreedAt: null }, null, "NO_CONSENT", null],
    ["staff stopped it", { autoOffAt: at(F, "12:00") }, null, "STAFF", null],
    ["moved to Lost", { stage: "LOST" }, null, "LOST", null],
    ["joined", { stage: "JOINED" }, null, "JOINED", null],
    ["a trial was booked", { stage: "TRIAL_BOOKED" }, null, "TRIAL_BOOKED", null],
    ["they replied", { repliedAt: at(F, "12:00") }, null, "REPLIED", null],
    ["a call went well", { talkedAt: at(F, "12:00") }, null, "TALKED", null],
    ["WhatsApp was disconnected", {}, settings({}, false), "DISCONNECTED", null],
    ["First reply isn't on WhatsApp", { outbox: { LEAD_FIRST: row("FAILED", at(F, "09:00"), 131026) } }, null, "NO_WHATSAPP", "WhatsApp didn't reach them — call them"],
    ["First reply failed otherwise", { outbox: { LEAD_FIRST: row("FAILED", at(F, "09:00"), 131049) } }, null, "FIRST_NOT_SENT", null],
    ["First reply expired", { outbox: { LEAD_FIRST: row("EXPIRED", at(F, "09:00")) } }, null, "FIRST_NOT_SENT", null],
    ["First reply was cancelled", { outbox: { LEAD_FIRST: row("CANCELLED", at(F, "09:00")) } }, null, "FIRST_NOT_SENT", null],
  ])("stops when %s", (_, over, s, reason, note) => {
    const f = running(over);
    expect(plan(f, now, s ?? settings()).actions).toEqual([{ type: "stop", reason, followUpNote: note }]);
  });

  it("stops with FIRST_NOT_SENT when First reply was never queued", () => {
    const f = running();
    delete f.outbox.LEAD_FIRST;
    expect(plan(f, now).actions).toEqual([{ type: "stop", reason: "FIRST_NOT_SENT", followUpNote: null }]);
  });

  it("a STOP outranks everything else", () => {
    expect(plan(running({ latestOptOutAt: at(F, "12:00"), stage: "LOST", repliedAt: at(F, "11:00") }), now).actions).toEqual([{ type: "stop", reason: "OPTED_OUT", followUpNote: null }]);
  });

  it("a reply or a call from before the start doesn't stop it", () => {
    expect(plan(running({ repliedAt: at(day(-3), "12:00"), talkedAt: at(day(-3), "12:00") }), now).actions.some((a) => a.type === "stop")).toBe(false);
  });
});

describe("trial messages", () => {
  const trial = (over: Partial<NonNullable<LeadAutoFacts["trial"]>> = {}) => ({ membershipId: "M1", bookedAt: at(F, "11:00"), startDate: day(3), endDate: day(5), visitedAt: null, ...over });
  const booked = (over: Partial<LeadAutoFacts> = {}) => facts({ stage: "TRIAL_BOOKED", autoStatus: "STOPPED", trial: trial(), ...over });

  it("Trial booked is queued for a booking after the message was switched on", () => {
    expect(plan(booked(), at(F, "11:01")).actions).toEqual([{ type: "queue", kind: "TRIAL_BOOKED", dedupeKey: "trial-booked:M1", notAfter: new Date(at(F, "11:00").getTime() + 24 * H) }]);
  });

  it("no Trial booked for a booking before it was switched on", () => {
    expect(plan(booked(), at(F, "11:01"), settings({ TRIAL_BOOKED: { enabledAt: at(F, "12:00") } })).actions).toEqual([]);
  });

  it("Trial booked for a same-day trial is dropped after 21:00 that day", () => {
    const f = booked({ trial: trial({ bookedAt: at(F, "11:00"), startDate: F, endDate: day(2) }) });
    expect(plan(f, at(F, "11:01")).actions).toEqual([{ type: "queue", kind: "TRIAL_BOOKED", dedupeKey: "trial-booked:M1", notAfter: at(F, "21:00") }]);
  });

  it("Trial is tomorrow at 18:00 the evening before", () => {
    const f = booked({ outbox: { TRIAL_BOOKED: sent(at(F, "11:00")) } });
    expect(plan(f, at(day(2), "17:59")).actions).toEqual([]);
    expect(plan(f, at(day(2), "18:00")).actions).toEqual([{ type: "queue", kind: "TRIAL_TOMORROW", dedupeKey: `trial-tomorrow:M1:${day(3)}`, notAfter: at(day(2), "21:00") }]);
  });

  it("skips Trial is tomorrow when Trial booked went out less than 12 hours before", () => {
    const f = booked({ trial: trial({ bookedAt: at(day(2), "07:00") }), outbox: { TRIAL_BOOKED: sent(at(day(2), "07:00")) } });
    expect(plan(f, at(day(2), "18:00")).actions).toEqual([]);
  });

  it("After the trial 2 hours after the first check-in", () => {
    const f = facts({ stage: "TRIAL_VISITED", autoStatus: "STOPPED", trial: trial({ visitedAt: at(day(3), "07:00") }) });
    expect(plan(f, at(day(3), "08:59")).actions).toEqual([]);
    expect(plan(f, at(day(3), "09:00")).actions).toEqual([{ type: "queue", kind: "TRIAL_AFTER", dedupeKey: "trial-after:M1", notAfter: at(day(3), "21:00") }]);
  });

  it("nothing after a check-in at 19:30", () => {
    const f = facts({ stage: "TRIAL_VISITED", autoStatus: "STOPPED", trial: trial({ visitedAt: at(day(3), "19:30") }) });
    expect(plan(f, at(day(3), "21:30")).actions).toEqual([]);
    expect(plan(f, at(day(4), "08:00")).actions).toEqual([]);
  });

  it("Missed the trial at 10:00 the day after it ends with no visit", () => {
    const f = booked({ outbox: { TRIAL_BOOKED: sent(at(F, "11:00")), TRIAL_TOMORROW: sent(at(day(2), "18:00")) } });
    expect(plan(f, at(day(6), "09:59")).actions).toEqual([]);
    expect(plan(f, at(day(6), "10:00")).actions).toEqual([{ type: "queue", kind: "TRIAL_MISSED", dedupeKey: "trial-missed:M1", notAfter: at(day(6), "21:00") }]);
  });

  it("trial messages carry on after the enquiry sequence stopped, but not after STOP or a staff stop", () => {
    const now = at(F, "11:01");
    expect(kindsQueued(plan(booked({ autoStatus: "STOPPED" }), now).actions)).toEqual(["TRIAL_BOOKED"]);
    expect(plan(booked({ latestOptOutAt: at(F, "10:00") }), now).actions).toEqual([]);
    expect(plan(booked({ autoOffAt: at(F, "10:00") }), now).actions).toEqual([]);
  });

  it("a trial booked while the sequence runs stops it and queues Trial booked", () => {
    const f = running({ stage: "TRIAL_BOOKED", trial: trial() });
    expect(plan(f, at(F, "11:01")).actions).toEqual([
      { type: "stop", reason: "TRIAL_BOOKED", followUpNote: null },
      expect.objectContaining({ type: "queue", kind: "TRIAL_BOOKED" }),
    ]);
  });
});

describe("what the lead page shows", () => {
  it("lists the next steps with labels", () => {
    const p = plan(running(), at(F, "12:00"));
    expect(p.upcoming.map((u) => u.label)).toEqual(["WhatsApp: Reminder 1", "WhatsApp: Reminder 2", "Call task: no reply to 3 WhatsApp messages"]);
    expect(p.upcoming[0].at).toEqual(at(day(1), "10:00"));
    expect(p.upcoming[2].at).toEqual(at(day(4), "10:00"));
    expect(p.blocked).toBeNull();
  });

  it("leaves out the call task when staff set a follow-up", () => {
    expect(plan(running({ hasFollowUp: true }), at(F, "12:00")).upcoming.map((u) => u.label)).toEqual(["WhatsApp: Reminder 1", "WhatsApp: Reminder 2"]);
  });

  it.each<[string, Partial<LeadAutoFacts>, LeadAutoSettings, string]>([
    ["no agreement", { agreed: false, agreedAt: null }, settings(), "No WhatsApp agreement yet"],
    ["STOP", { latestOptOutAt: at(F, "10:00") }, settings(), "They replied STOP"],
    ["not connected", {}, settings({}, false), "WhatsApp isn't connected"],
    ["stopped by staff", { autoOffAt: at(F, "10:00") }, settings(), "Automatic messages are stopped for this lead"],
  ])("says why nothing is sent: %s", (_, over, s, text) => {
    expect(plan(facts(over), at(F, "12:00"), s).blocked).toBe(text);
  });
});

describe("turning messages back on", () => {
  it("moves the next step to the next 10:00 that isn't in the past", () => {
    const stopped = running({ autoStatus: "STOPPED" });
    expect(resumeShiftDays(stopped, settings(), at(day(5), "09:00"), TZ)).toBe(4);
    expect(resumeShiftDays(stopped, settings(), at(day(5), "11:00"), TZ)).toBe(5);
  });

  it("doesn't move anything still ahead", () => {
    expect(resumeShiftDays(running({ autoStatus: "STOPPED" }), settings(), at(F, "12:00"), TZ)).toBe(0);
  });

  it("a shifted sequence sends Reminder 1 on its new day", () => {
    const f = running({ autoShiftDays: 4 });
    expect(kindsQueued(plan(f, at(day(5), "10:00")).actions)).toEqual(["LEAD_REMINDER_1"]);
  });
});
