import { addDays, diffDays, isDateString, type DateString } from "./dates";
import type { CheckInResult } from "./checkin";

/**
 * The door log: every check-in attempt (let in or turned away), filtered by day range, result and
 * how the member came in. Shared by the web Check-ins page and the staff phone app.
 */

export type CheckInMethod = "NAME_SEARCH" | "MEMBER_ID" | "QR" | "BIOMETRIC";

export const DOOR_RESULTS = ["all", "in", "out"] as const;
export type DoorResult = (typeof DOOR_RESULTS)[number];
export const DOOR_RESULT_LABELS: Record<DoorResult, string> = { all: "All", in: "Let in", out: "Turned away" };

export const DOOR_HOWS = ["all", "biometric", "qr", "desk"] as const;
export type DoorHow = (typeof DOOR_HOWS)[number];
export const DOOR_HOW_LABELS: Record<DoorHow, string> = { all: "Any way", biometric: "Fingerprint", qr: "QR", desk: "Desk" };

/** The longest date range one view (or export) covers. */
export const DOOR_MAX_RANGE_DAYS = 92;

/** The check-in methods behind a "how" filter; null = any. */
export function methodsFor(how: DoorHow): CheckInMethod[] | null {
  if (how === "biometric") return ["BIOMETRIC"];
  if (how === "qr") return ["QR"];
  if (how === "desk") return ["NAME_SEARCH", "MEMBER_ID"];
  return null;
}

/** How the member came in, as the desk says it. Desk check-ins name the staff member when known. */
export function howLabel(method: CheckInMethod, byName?: string | null): string {
  if (method === "BIOMETRIC") return "Fingerprint";
  if (method === "QR") return "QR code";
  return byName ? `Desk · by ${byName}` : "Desk";
}

/** The result as a short tag: "Let in", or why the door stayed shut. */
export function resultLabel(result: CheckInResult): string {
  switch (result) {
    case "ALLOWED":
      return "Let in";
    case "DENIED_EXPIRED":
      return "Expired";
    case "DENIED_FROZEN":
      return "Frozen";
    default:
      return "No membership";
  }
}

/** The day range to show: defaults to today, never in the future, never longer than the cap. */
export function doorRange(from: string | undefined, to: string | undefined, today: DateString): { from: DateString; to: DateString } {
  let end = to && isDateString(to) && to <= today ? to : today;
  let start = from && isDateString(from) && from <= today ? from : end;
  if (start > end) [start, end] = [end, start];
  if (diffDays(start, end) >= DOOR_MAX_RANGE_DAYS) start = addDays(end, -(DOOR_MAX_RANGE_DAYS - 1));
  return { from: start, to: end };
}

/** The same-length range just before (-1) or after (+1); null when "after" would reach past today. */
export function shiftDoorRange(range: { from: DateString; to: DateString }, dir: -1 | 1, today: DateString): { from: DateString; to: DateString } | null {
  const len = diffDays(range.from, range.to) + 1;
  const next = { from: addDays(range.from, dir * len), to: addDays(range.to, dir * len) };
  return next.to > today ? null : next;
}

/** "6–7 AM", "11 AM–12 PM": the hour starting at `hour` (0–23). */
export function hourRangeLabel(hour: number): string {
  const part = (h: number) => ({ n: h % 12 === 0 ? 12 : h % 12, m: h % 24 < 12 ? "AM" : "PM" });
  const a = part(hour);
  const b = part(hour + 1);
  return a.m === b.m ? `${a.n}–${b.n} ${b.m}` : `${a.n} ${a.m}–${b.n} ${b.m}`;
}

export type DoorNoteTone = "warn" | "muted";
export type DoorAction = "renew" | "collect" | "sell" | null;
export type DoorNote = { text: string; tone: DoorNoteTone; action: DoorAction };

export type DoorNoteInput = {
  today: DateString;
  /** Not a member yet (a trial or enquiry visit). */
  prospect: boolean;
  /** The paid membership covering today, if any. */
  current: { endDate: DateString; renewed: boolean; frozenUntil: DateString | null } | null;
  /** When the next paid membership starts, if none covers today but one is already sold. */
  upcomingStart: DateString | null;
  /** When the latest earlier membership ended, if there is no current one. */
  lastEnd: DateString | null;
  /** That latest membership was given to someone else (a transfer), not run out. */
  lastEndTransferred: boolean;
  /** Money overdue on unpaid invoices; null when none (or the viewer can't see money). */
  overdueMinor: number | null;
};

/**
 * The one thing worth saying about the member now, and what to do about it. Judged on the member
 * as they are today, not on the day of the check-in.
 */
export function doorNote(i: DoorNoteInput, fmt: { money: (minor: number) => string; date: (d: DateString) => string }): DoorNote {
  if (i.prospect) return { text: "Trial visit", tone: "muted", action: "sell" };
  if (i.overdueMinor !== null && i.overdueMinor > 0) return { text: `Owes ${fmt.money(i.overdueMinor)}`, tone: "warn", action: "collect" };
  if (i.current) {
    if (i.current.frozenUntil) return { text: `Frozen till ${fmt.date(i.current.frozenUntil)}`, tone: "warn", action: null };
    const left = diffDays(i.today, i.current.endDate);
    if (i.current.renewed) return { text: "Renewed", tone: "muted", action: null };
    if (left <= 3) return { text: left <= 0 ? "Ends today" : left === 1 ? "Ends tomorrow" : `Ends in ${left} days`, tone: "warn", action: "renew" };
    return { text: `${left} days left`, tone: "muted", action: null };
  }
  if (i.upcomingStart) return { text: `Starts ${fmt.date(i.upcomingStart)}`, tone: "muted", action: null };
  if (i.lastEnd && i.lastEndTransferred) return { text: `Plan transferred ${fmt.date(i.lastEnd)}`, tone: "warn", action: "sell" };
  if (i.lastEnd) return { text: `Ended ${fmt.date(i.lastEnd)}`, tone: "warn", action: "renew" };
  return { text: "No membership", tone: "warn", action: "sell" };
}
