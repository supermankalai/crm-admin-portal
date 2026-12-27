/**
 * Wording and layout rules for the members split view: the status words on each list row, the
 * member's visit calendar and their usual visit time. Pure, so the web page and tests share them.
 */
import { outstanding } from "./billing";
import { addDays, diffDays, fromDateString, type DateString } from "./dates";
import { monthName } from "./desk";
import type { MemberStatus } from "./membership";
import { invoiceTotals } from "./money";

export type RowTone = "good" | "warn" | "bad" | "info" | "neutral";

export type MemberRowInput = {
  prospect: boolean;
  status: MemberStatus;
  /** The governing membership (current, else the latest). */
  startDate: DateString | null;
  endDate: DateString | null;
  cancelling: boolean;
  /** A later, non-cancelled membership is already queued. */
  renewed: boolean;
};

/** Days in the last week of a membership that get the "ending" warning. */
export const ENDING_WITHIN_DAYS = 7;

/** The words (and tone of the dot) next to a member in the list. */
export function memberRowStatus(row: MemberRowInput, today: DateString): { tone: RowTone; text: string } {
  if (row.prospect) return { tone: "neutral", text: "Trial visitor" };
  if (row.status === "none" || !row.endDate) return { tone: "neutral", text: "No membership" };
  if (row.status === "expired") return { tone: "bad", text: "Expired" };
  if (row.status === "frozen") return { tone: "info", text: "Frozen" };
  if (row.startDate && row.startDate > today) return { tone: "neutral", text: `Starts ${dayMonth(row.startDate)}` };

  const left = Math.max(diffDays(today, row.endDate) + 1, 0); // today counts
  const lastWeek = left <= ENDING_WITHIN_DAYS;
  if (row.renewed && lastWeek) return { tone: "good", text: "Renewed" };
  const days = left <= 1 ? "Last day" : `${left} days left`;
  if (row.cancelling && !row.renewed) return { tone: "warn", text: left <= 1 ? "Cancelling, last day" : `Cancelling, ${days}` };
  return { tone: lastWeek && !row.renewed ? "warn" : "good", text: days };
}

function dayMonth(date: DateString): string {
  return `${fromDateString(date).getUTCDate()} ${monthName(date, true)}`;
}

export type CalendarCell = { date: DateString; visited: boolean; today: boolean; future: boolean };

/**
 * The last `weeks` weeks as columns of 7 days (Monday first), the last column holding today.
 * `days` are the local dates the member checked in.
 */
export function visitCalendar(days: DateString[], today: DateString, weeks = 26): CalendarCell[][] {
  const visited = new Set(days);
  const mondayOffset = (fromDateString(today).getUTCDay() + 6) % 7;
  const start = addDays(today, -mondayOffset - (weeks - 1) * 7);
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const date = addDays(start, w * 7 + d);
      return { date, visited: visited.has(date), today: date === today, future: date > today };
    })
  );
}

function hourText(h: number): { n: number; half: "AM" | "PM" } {
  return { n: h % 12 || 12, half: h % 24 < 12 ? "AM" : "PM" };
}

/** "6–7 AM": the hour the member most often arrives, once there are at least 3 visits. */
export function usualVisitTime(hours: number[]): string | null {
  if (hours.length < 3) return null;
  const counts = new Map<number, number>();
  for (const h of hours) counts.set(h, (counts.get(h) ?? 0) + 1);
  const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  const from = hourText(top);
  const to = hourText(top + 1);
  return from.half === to.half ? `${from.n}–${to.n} ${to.half}` : `${from.n} ${from.half}–${to.n} ${to.half}`;
}

/**
 * What "Renew" offers on a member's profile: the same plan at today's price with tax, as the sell
 * page will charge it. A plan that is no longer on sale offers nothing to preselect or quote.
 */
export function renewOffer(plan: { id: string; priceMinor: number; isActive: boolean } | null, taxRateBps: number): { planId: string | null; totalMinor: number | null } {
  if (!plan || !plan.isActive) return { planId: null, totalMinor: null };
  return { planId: plan.id, totalMinor: invoiceTotals(plan.priceMinor, taxRateBps).totalMinor };
}

export type DueAction = { kind: "collect" | "view"; dueMinor: number; invoiceId: string | null };

/**
 * The money-due button on a member's profile. One open invoice: collect it (or just view it,
 * without the right to record payments). Several: show the total and send staff to the list, so
 * each invoice is settled on its own.
 */
export function dueAction(openInvoices: { id: string; totalMinor: number; amountPaidMinor: number }[], canRecord: boolean): DueAction | null {
  const owing = openInvoices.filter((i) => outstanding(i) > 0);
  const dueMinor = owing.reduce((sum, i) => sum + outstanding(i), 0);
  if (dueMinor <= 0) return null;
  if (owing.length > 1) return { kind: "view", dueMinor, invoiceId: null };
  return { kind: canRecord ? "collect" : "view", dueMinor, invoiceId: owing[0].id };
}
