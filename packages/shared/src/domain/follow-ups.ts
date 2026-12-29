import { TZDate } from "@date-fns/tz";
import { addDays, diffDays, fromDateString, localDate, localTime, type DateString } from "./dates";
import type { LeadStage } from "./marketing";
import type { GymRole } from "./permissions";
import { WA_ENQUIRY_KINDS, WA_KIND_LABEL } from "./whatsapp";

/**
 * Lead follow-ups (docs/superpowers/specs/2026-12-27-lead-follow-ups-design.md): what can happen on
 * a call, when to call next, and the texts the app shows. Shared by the server, the web and the
 * app. Texts are built without Intl so Node and the phone print exactly the same thing.
 */

export const CALL_OUTCOMES = ["TALKED", "NO_ANSWER", "BUSY", "TRIAL", "NOT_INTERESTED"] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export const CALL_OUTCOME_LABELS: Record<CallOutcome, string> = {
  TALKED: "Talked, interested",
  NO_ANSWER: "No answer",
  BUSY: "Busy, call back",
  TRIAL: "Booked a free trial",
  NOT_INTERESTED: "Not interested",
};

/** The follow-up note when staff don't write one. */
export const OUTCOME_NOTES: Record<"TALKED" | "NO_ANSWER" | "BUSY", string> = {
  TALKED: "Ask about joining",
  NO_ANSWER: "Call again",
  BUSY: "Call back",
};

/** Shown for a New lead nobody has set a follow-up for yet. */
export const NEW_ENQUIRY_NOTE = "New enquiry";
/** The web Add lead form's "What to do" when left empty. */
export const FIRST_FOLLOW_UP_NOTE = "Follow up";
export const DEFAULT_FOLLOW_UP_TIME = "11:00";
/** "Later today" is not offered past this time (gym time). */
export const LATER_TODAY_CUTOFF = "21:00";

/** A lead already in a trial can't book another, so the option isn't offered. */
export function outcomesFor(stage: LeadStage): CallOutcome[] {
  return stage === "NEW" || stage === "CONTACTED" ? [...CALL_OUTCOMES] : CALL_OUTCOMES.filter((o) => o !== "TRIAL");
}

export type NextChoice = "LATER_TODAY" | "TODAY" | "TOMORROW" | "IN_3_DAYS" | "NEXT_WEEK" | "PICK";
export const NEXT_CHOICE_LABELS: Record<NextChoice, string> = {
  LATER_TODAY: "Later today",
  TODAY: "Today",
  TOMORROW: "Tomorrow",
  IN_3_DAYS: "In 3 days",
  NEXT_WEEK: "Next week",
  PICK: "Pick a date",
};
export const DAY_OFFSETS = { TODAY: 0, TOMORROW: 1, IN_3_DAYS: 3, NEXT_WEEK: 7 } as const;

/** The web Add lead form's choices for the first follow-up, in order. */
export const FIRST_FOLLOW_UP_CHOICES = ["TODAY", "TOMORROW", "IN_3_DAYS", "NEXT_WEEK", "PICK"] as const;
export type FirstFollowUpChoice = (typeof FIRST_FOLLOW_UP_CHOICES)[number];

/** "YYYY-MM-DDTHH:mm" for the chosen day and time; null when "Pick a date" has no date yet. */
export function firstFollowUpDueAt(choice: FirstFollowUpChoice, today: DateString, picked: DateString | null, time: string): string | null {
  const date = choice === "PICK" ? picked : addDays(today, DAY_OFFSETS[choice]);
  return date ? `${date}T${time}` : null;
}

export type FollowUpDay = "overdue" | "today" | "tomorrow";
export type FollowUpScope = "mine" | "everyone";

export function defaultScope(role: GymRole): FollowUpScope {
  return role === "FRONT_DESK" ? "mine" : "everyone";
}

const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const hhmmOf = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Two hours from now, rounded up to the next half hour (gym time); null if that's past 21:00 or tomorrow. */
export function laterToday(now: Date, tz: string): { date: DateString; time: string } | null {
  const then = new Date(now.getTime() + 2 * 3_600_000);
  if (localDate(then, tz) !== localDate(now, tz)) return null;
  const t = new TZDate(then.getTime(), tz);
  const exact = t.getHours() * 60 + t.getMinutes() + (t.getSeconds() || t.getMilliseconds() ? 1 : 0);
  const rounded = Math.ceil(exact / 30) * 30;
  if (rounded > minutesOf(LATER_TODAY_CUTOFF)) return null;
  return { date: localDate(now, tz), time: hhmmOf(rounded) };
}

/** The web's "Today": a time that has already passed moves to later today; after the cut-off it stays (and the server says it has passed). */
export function timeForToday(time: string, now: Date, tz: string): string {
  if (time > localTime(now, tz)) return time;
  return laterToday(now, tz)?.time ?? time;
}

export function defaultChoice(outcome: CallOutcome, laterTodayAvailable: boolean): NextChoice {
  if (outcome === "TALKED") return "IN_3_DAYS";
  if (outcome === "BUSY" && laterTodayAvailable) return "LATER_TODAY";
  return "TOMORROW";
}

/** The time a new follow-up starts at: the lead's current follow-up time of day, else 11:00. */
export function defaultTime(currentDue: Date | null, tz: string): string {
  return currentDue ? localTime(currentDue, tz) : DEFAULT_FOLLOW_UP_TIME;
}

export function dueChip(due: Date, now: Date, tz: string): "Overdue" | "Due now" | null {
  const day = localDate(due, tz);
  const today = localDate(now, tz);
  if (day < today) return "Overdue";
  if (day === today && due.getTime() <= now.getTime()) return "Due now";
  return null;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "14:05" → "2:05 PM". */
export function clock(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

const weekday = (date: DateString) => WEEKDAYS[fromDateString(date).getUTCDay()];
const dayMonth = (date: DateString) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;

/** "2026-12-29" → "Tue 29 Dec". */
export function dayText(date: DateString): string {
  return `${weekday(date)} ${dayMonth(date)}`;
}

/** "today, 11:00 AM", "tomorrow, 11:00 AM", "yesterday, 5:00 PM" or "Sun 3 Jan, 6:30 PM". */
export function whenText(at: Date, now: Date, tz: string): string {
  const date = localDate(at, tz);
  const diff = diffDays(localDate(now, tz), date);
  const day = diff === 0 ? "today" : diff === 1 ? "tomorrow" : diff === -1 ? "yesterday" : dayText(date);
  return `${day}, ${clock(localTime(at, tz))}`;
}

export type LastContact = { kind: "CALL" | "WHATSAPP" | "NOTE"; at: Date; outcome: CallOutcome | null };

/** A past time's day: "today", "yesterday" or "on 28 Dec". */
function pastDay(at: Date, now: Date, tz: string): string {
  const date = localDate(at, tz);
  const diff = diffDays(localDate(now, tz), date);
  return diff === 0 ? "today" : diff === -1 ? "yesterday" : `on ${dayMonth(date)}`;
}

export function lastContactText(c: LastContact | null, now: Date, tz: string): string {
  if (!c) return "Not contacted yet";
  const day = pastDay(c.at, now, tz);
  const what = c.outcome ? `: ${CALL_OUTCOME_LABELS[c.outcome].toLowerCase()}` : "";
  if (c.kind === "WHATSAPP") return `WhatsApp opened ${day}, ${clock(localTime(c.at, tz))}`;
  return `${c.kind === "CALL" ? "Called" : "Noted"} ${day}${what}`;
}

export type NextStep = { kind: "followUp"; at: Date } | { kind: "trial"; date: DateString } | { kind: "lost" };

export function nextStepText(n: NextStep | null, now: Date, tz: string): string | null {
  if (!n) return null;
  if (n.kind === "lost") return "Moved to Lost";
  if (n.kind === "trial") return `Trial: ${dayText(n.date)}`;
  return `Next: ${whenText(n.at, now, tz)}`;
}

/** The message after saving a call's outcome. */
export function savedText(r: { nextFollowUpAt: Date | null; trialStartDate: DateString | null; lost: boolean }, firstName: string, tz: string): string {
  if (r.lost) return "Moved to Lost.";
  if (r.trialStartDate) return `Trial booked for ${dayText(r.trialStartDate)}.`;
  if (r.nextFollowUpAt) return `Saved. Next call with ${firstName}: ${weekday(localDate(r.nextFollowUpAt, tz))}, ${clock(localTime(r.nextFollowUpAt, tz))}.`;
  return "Saved.";
}

/**
 * The last automatic WhatsApp to a lead (follow-ups part 2). `kind` is a plain string, as the API
 * sends it, so a message kind added after this app was built still reads, without its name.
 */
export type AutoWhatsApp = { at: Date; kind: string; step: number | null; of: number | null };

/** "WhatsApp sent automatically today, 10:00 AM (2 of 3)" for enquiry reminders; trial messages are named instead. */
export function autoWhatsAppText(a: AutoWhatsApp, now: Date, tz: string): string {
  const day = pastDay(a.at, now, tz);
  const label: string | undefined = (WA_KIND_LABEL as Record<string, string>)[a.kind];
  if ((WA_ENQUIRY_KINDS as readonly string[]).includes(a.kind)) {
    const which = a.step !== null && a.of !== null ? `${a.step} of ${a.of}` : label;
    return `WhatsApp sent automatically ${day}, ${clock(localTime(a.at, tz))} (${which})`;
  }
  return label ? `WhatsApp sent automatically ${day} (${label})` : `WhatsApp sent automatically ${day}`;
}

/** "Replied on WhatsApp, 9:42 AM" today, else "Replied on WhatsApp yesterday, 9:42 AM" or "… on 28 Dec, 9:42 AM". */
export function repliedText(at: Date, now: Date, tz: string): string {
  const day = pastDay(at, now, tz);
  return `Replied on WhatsApp${day === "today" ? "" : ` ${day}`}, ${clock(localTime(at, tz))}`;
}

/** What to do about a reply: GymPilot never keeps the text, so staff read it in the gym's own WhatsApp if they can. */
export function repliedHint(canRead: boolean): string {
  return canRead ? "Read it in the gym's WhatsApp, then answer" : "Call them back";
}

/** The Dashboard line for today's automatic messages to leads. */
export function autoSummaryText(sentToday: number): string {
  return `GymPilot sent ${sentToday} WhatsApp message${sentToday === 1 ? "" : "s"} to enquiries today`;
}
