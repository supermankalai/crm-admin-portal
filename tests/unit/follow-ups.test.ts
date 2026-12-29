import { describe, expect, it } from "vitest";
import { localDateTime } from "@/domain/dates";
import {
  autoSummaryText,
  autoWhatsAppText,
  clock,
  dayText,
  defaultChoice,
  defaultScope,
  defaultTime,
  dueChip,
  firstFollowUpDueAt,
  timeForToday,
  lastContactText,
  laterToday,
  nextStepText,
  outcomesFor,
  repliedHint,
  repliedText,
  savedText,
  whenText,
} from "@/domain/follow-ups";
import { callOutcomeSchema, leadInputSchema, leadUpdateSchema } from "@/lib/validation/marketing";

/** Lead follow-ups (docs/superpowers/specs/2026-12-27-lead-follow-ups-design.md): rules shared by the server, the web and the app. */

const TZ = "Asia/Kolkata";
const at = (date: string, hhmm: string) => localDateTime(date, hhmm, TZ);

describe("what can happen on a call", () => {
  it("offers a trial only to leads not in a trial yet", () => {
    expect(outcomesFor("NEW")).toEqual(["TALKED", "NO_ANSWER", "BUSY", "TRIAL", "NOT_INTERESTED"]);
    expect(outcomesFor("CONTACTED")).toContain("TRIAL");
    expect(outcomesFor("TRIAL_BOOKED")).toEqual(["TALKED", "NO_ANSWER", "BUSY", "NOT_INTERESTED"]);
    expect(outcomesFor("TRIAL_VISITED")).not.toContain("TRIAL");
  });

  it("starts the front desk on their own leads and owners on everyone's", () => {
    expect(defaultScope("FRONT_DESK")).toBe("mine");
    expect(defaultScope("OWNER")).toBe("everyone");
    expect(defaultScope("MANAGER")).toBe("everyone");
  });
});

describe("when to call next", () => {
  it("later today is two hours on, rounded up to the half hour, and gone after 21:00", () => {
    expect(laterToday(at("2026-12-27", "10:10"), TZ)).toEqual({ date: "2026-12-27", time: "12:30" });
    expect(laterToday(at("2026-12-27", "10:30"), TZ)).toEqual({ date: "2026-12-27", time: "12:30" });
    expect(laterToday(at("2026-12-27", "19:00"), TZ)).toEqual({ date: "2026-12-27", time: "21:00" });
    expect(laterToday(at("2026-12-27", "19:01"), TZ)).toBeNull();
    expect(laterToday(at("2026-12-27", "23:00"), TZ)).toBeNull();
  });

  it("picks the default next step by outcome", () => {
    expect(defaultChoice("TALKED", true)).toBe("IN_3_DAYS");
    expect(defaultChoice("NO_ANSWER", true)).toBe("TOMORROW");
    expect(defaultChoice("BUSY", true)).toBe("LATER_TODAY");
    expect(defaultChoice("BUSY", false)).toBe("TOMORROW");
    expect(defaultChoice("TRIAL", true)).toBe("TOMORROW");
  });

  it("keeps the lead's time of day, else 11:00", () => {
    expect(defaultTime(at("2026-12-20", "16:30"), TZ)).toBe("16:30");
    expect(defaultTime(null, TZ)).toBe("11:00");
  });
});

describe("due and contact texts", () => {
  it("marks overdue before today and due now from today's due time, in the gym's zone", () => {
    const now = at("2026-12-27", "11:00");
    expect(dueChip(at("2026-12-26", "23:30"), now, TZ)).toBe("Overdue");
    expect(dueChip(at("2026-12-27", "10:00"), now, TZ)).toBe("Due now");
    expect(dueChip(at("2026-12-27", "23:30"), now, TZ)).toBeNull();
  });

  it("writes times and days without Intl", () => {
    expect(clock("00:05")).toBe("12:05 AM");
    expect(clock("12:00")).toBe("12:00 PM");
    expect(clock("14:00")).toBe("2:00 PM");
    expect(dayText("2026-12-29")).toBe("Tue 29 Dec");
    const now = at("2026-12-27", "09:00");
    expect(whenText(at("2026-12-27", "11:00"), now, TZ)).toBe("today, 11:00 AM");
    expect(whenText(at("2026-12-28", "11:00"), now, TZ)).toBe("tomorrow, 11:00 AM");
    expect(whenText(at("2027-01-03", "18:30"), now, TZ)).toBe("Sun 3 Jan, 6:30 PM");
  });

  it("says how the lead was last contacted", () => {
    const now = at("2026-12-27", "12:00");
    expect(lastContactText(null, now, TZ)).toBe("Not contacted yet");
    expect(lastContactText({ kind: "CALL", at: at("2026-12-26", "17:00"), outcome: "NO_ANSWER" }, now, TZ)).toBe("Called yesterday: no answer");
    expect(lastContactText({ kind: "CALL", at: at("2026-12-27", "09:00"), outcome: null }, now, TZ)).toBe("Called today");
    expect(lastContactText({ kind: "WHATSAPP", at: at("2026-12-27", "10:02"), outcome: null }, now, TZ)).toBe("WhatsApp opened today, 10:02 AM");
    expect(lastContactText({ kind: "NOTE", at: at("2026-12-20", "10:00"), outcome: "BUSY" }, now, TZ)).toBe("Noted on 20 Dec: busy, call back");
  });

  it("says the next step and the toast", () => {
    const now = at("2026-12-27", "12:00");
    expect(nextStepText({ kind: "followUp", at: at("2026-12-28", "11:00") }, now, TZ)).toBe("Next: tomorrow, 11:00 AM");
    expect(nextStepText({ kind: "trial", date: "2026-12-29" }, now, TZ)).toBe("Trial: Tue 29 Dec");
    expect(nextStepText({ kind: "lost" }, now, TZ)).toBe("Moved to Lost");
    expect(nextStepText(null, now, TZ)).toBeNull();
    expect(savedText({ nextFollowUpAt: at("2027-01-02", "11:00"), trialStartDate: null, lost: false }, "Arun", TZ)).toBe("Saved. Next call with Arun: Sat, 11:00 AM.");
    expect(savedText({ nextFollowUpAt: null, trialStartDate: "2027-01-02", lost: false }, "Arun", TZ)).toBe("Trial booked for Sat 2 Jan.");
    expect(savedText({ nextFollowUpAt: null, trialStartDate: null, lost: true }, "Arun", TZ)).toBe("Moved to Lost.");
  });
});

describe("requests", () => {
  it("validates an outcome", () => {
    expect(callOutcomeSchema.safeParse({ outcome: "NO_ANSWER", note: "" }).success).toBe(false);
    expect(callOutcomeSchema.parse({ outcome: "NO_ANSWER", dueAt: "2026-12-28T11:00", note: "" })).toMatchObject({ note: null, fromCall: false });
    expect(callOutcomeSchema.safeParse({ outcome: "TRIAL", note: "" }).success).toBe(false);
    expect(callOutcomeSchema.safeParse({ outcome: "TRIAL", trialDate: "2026-02-30" }).success).toBe(false);
    expect(callOutcomeSchema.safeParse({ outcome: "TRIAL", trialDate: "2026-12-29" }).success).toBe(true);
    expect(callOutcomeSchema.safeParse({ outcome: "NOT_INTERESTED" }).success).toBe(true);
    expect(callOutcomeSchema.safeParse({ outcome: "CALLED_BACK", dueAt: "2026-12-28T11:00" }).success).toBe(false);
  });

  it("adds an optional first follow-up to a new lead only", () => {
    const base = { firstName: "A", phone: "98765 43210", source: "WALK_IN" };
    expect(leadInputSchema.parse(base).followUp).toBeNull();
    expect(leadInputSchema.parse({ ...base, followUp: { dueAt: "2026-12-28T11:00", note: "" } }).followUp).toEqual({ dueAt: "2026-12-28T11:00", note: "Follow up" });
    expect(leadInputSchema.safeParse({ ...base, followUp: { dueAt: "tomorrow", note: "" } }).success).toBe(false);
    expect("followUp" in leadUpdateSchema.parse({ ...base, leadId: "l1" })).toBe(false);
  });
});

describe("the web's first follow-up", () => {
  it("Today moves a time that has already passed to later today", () => {
    // 4:10 PM in the gym: 11:00 has passed, so Today means later today (6:10 PM, rounded up to 6:30 PM).
    expect(timeForToday("11:00", at("2026-12-27", "16:10"), TZ)).toBe("18:30");
    // A time still ahead stays.
    expect(timeForToday("19:00", at("2026-12-27", "16:10"), TZ)).toBe("19:00");
    expect(timeForToday("11:00", at("2026-12-27", "09:30"), TZ)).toBe("11:00");
    // Too late in the evening for later today: the time stays and the server says it has passed.
    expect(timeForToday("11:00", at("2026-12-27", "19:30"), TZ)).toBe("11:00");
  });

  it("builds the due time from a choice, a picked date and a time", () => {
    expect(firstFollowUpDueAt("TODAY", "2026-12-27", null, "18:00")).toBe("2026-12-27T18:00");
    expect(firstFollowUpDueAt("TOMORROW", "2026-12-27", null, "11:00")).toBe("2026-12-28T11:00");
    expect(firstFollowUpDueAt("IN_3_DAYS", "2026-12-30", null, "11:00")).toBe("2027-01-02T11:00");
    expect(firstFollowUpDueAt("NEXT_WEEK", "2026-12-27", null, "09:30")).toBe("2027-01-03T09:30");
    expect(firstFollowUpDueAt("PICK", "2026-12-27", "2027-01-15", "11:00")).toBe("2027-01-15T11:00");
    expect(firstFollowUpDueAt("PICK", "2026-12-27", null, "11:00")).toBeNull();
  });
});

describe("automatic WhatsApp on the app (follow-ups part 2)", () => {
  it("says which automatic message went, when, and its place in the reminders", () => {
    const now = at("2026-12-29", "12:00");
    expect(autoWhatsAppText({ at: at("2026-12-29", "10:00"), kind: "LEAD_REMINDER_1", step: 2, of: 3 }, now, TZ)).toBe("WhatsApp sent automatically today, 10:00 AM (2 of 3)");
    expect(autoWhatsAppText({ at: at("2026-12-28", "19:00"), kind: "LEAD_FIRST", step: 1, of: 1 }, now, TZ)).toBe("WhatsApp sent automatically yesterday, 7:00 PM (1 of 1)");
    expect(autoWhatsAppText({ at: at("2026-12-20", "09:05"), kind: "LEAD_REMINDER_2", step: 3, of: 3 }, now, TZ)).toBe("WhatsApp sent automatically on 20 Dec, 9:05 AM (3 of 3)");
  });

  it("names trial messages instead of counting them", () => {
    const now = at("2026-12-30", "12:00");
    expect(autoWhatsAppText({ at: at("2026-12-28", "18:00"), kind: "TRIAL_TOMORROW", step: null, of: null }, now, TZ)).toBe("WhatsApp sent automatically on 28 Dec (Trial is tomorrow)");
    expect(autoWhatsAppText({ at: at("2026-12-30", "08:00"), kind: "TRIAL_BOOKED", step: null, of: null }, now, TZ)).toBe("WhatsApp sent automatically today (Trial booked)");
  });

  it("still says something for a reminder without its count, or a message this app doesn't know", () => {
    const now = at("2026-12-29", "12:00");
    expect(autoWhatsAppText({ at: at("2026-12-29", "10:00"), kind: "LEAD_REMINDER_1", step: 2, of: null }, now, TZ)).toBe("WhatsApp sent automatically today, 10:00 AM (Reminder 1)");
    expect(autoWhatsAppText({ at: at("2026-12-29", "10:00"), kind: "SOMETHING_NEW", step: null, of: null }, now, TZ)).toBe("WhatsApp sent automatically today");
  });

  it("says when they replied and what to do about it", () => {
    const now = at("2026-12-29", "12:00");
    expect(repliedText(at("2026-12-29", "09:42"), now, TZ)).toBe("Replied on WhatsApp, 9:42 AM");
    expect(repliedText(at("2026-12-28", "09:42"), now, TZ)).toBe("Replied on WhatsApp yesterday, 9:42 AM");
    expect(repliedText(at("2026-12-26", "21:10"), now, TZ)).toBe("Replied on WhatsApp on 26 Dec, 9:10 PM");
    expect(repliedHint(true)).toBe("Read it in the gym's WhatsApp, then answer");
    expect(repliedHint(false)).toBe("Call them back");
  });

  it("counts today's automatic messages for the dashboard", () => {
    expect(autoSummaryText(3)).toBe("GymPilot sent 3 WhatsApp messages to enquiries today");
    expect(autoSummaryText(1)).toBe("GymPilot sent 1 WhatsApp message to enquiries today");
  });
});
