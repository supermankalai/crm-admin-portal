import { addDays, fromDateString, type DateString } from "./dates";
import { monthName } from "./desk";

/**
 * Desk revenue card: this month so far against the same days of last month
 * (docs/superpowers/specs and the design: https://claude.ai/artifact/QohuPYxUsSDv5wN3ZnTzBJ).
 * Amounts are minor units, net of refunds, by the gym-local day the money moved.
 */

/** The "on pace for" projection needs a week of the month to mean anything. */
export const PACE_FROM_DAY = 7;

export function daysInMonth(date: DateString): number {
  const d = fromDateString(date);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}

export function cumulative(values: number[]): number[] {
  const out: number[] = [];
  for (const v of values) out.push((out.length ? out[out.length - 1] : 0) + v);
  return out;
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

export type RevenueCompare = {
  /** Today's day of the month, counting today. */
  day: number;
  daysInMonth: number;
  /** "1–30 Dec". */
  thisLabel: string;
  /** "1–30 Nov", "all of February" when last month was shorter, null in a gym's first month. */
  lastLabel: string | null;
  lastIsWholeMonth: boolean;
  /** Last month's full name, e.g. "November". */
  lastMonthName: string;
  /** The gym took its first payment this month: nothing to compare with yet. */
  firstMonth: boolean;
  firstDay: DateString | null;
  net: number;
  lastSameSpan: number | null;
  diff: number | null;
  /** Change in percent; null when last month had nothing by this date. */
  pct: number | null;
  /** The whole month at the current daily average, rounded to a whole 100; null before PACE_FROM_DAY. */
  pace: number | null;
  lastMonthTotal: number | null;
  bestDay: { day: number; net: number } | null;
  averageADay: number;
};

/**
 * thisDaily: one net amount per day of this month up to and including today. lastDaily: every day
 * of last month. firstDay: the gym-local date of its first ever payment (null: none yet).
 */
export function compareMonths({ today, thisDaily, lastDaily, firstDay }: { today: DateString; thisDaily: number[]; lastDaily: number[]; firstDay: DateString | null }): RevenueCompare {
  const day = Number(today.slice(8, 10));
  const monthDays = daysInMonth(today);
  const firstOfMonth = `${today.slice(0, 8)}01`;
  const lastMonthDay = addDays(firstOfMonth, -1);
  const lastDays = lastDaily.length;
  const net = sum(thisDaily);
  const firstMonth = firstDay === null || firstDay >= firstOfMonth;

  const span = Math.min(day, lastDays);
  const lastIsWholeMonth = day > lastDays;
  const lastSameSpan = firstMonth ? null : sum(lastDaily.slice(0, span));
  const diff = lastSameSpan === null ? null : net - lastSameSpan;
  const pct = lastSameSpan && lastSameSpan > 0 && diff !== null ? (diff / lastSameSpan) * 100 : null;

  let bestDay: RevenueCompare["bestDay"] = null;
  thisDaily.forEach((v, i) => {
    if (v > 0 && (!bestDay || v > bestDay.net)) bestDay = { day: i + 1, net: v };
  });

  const short = (d: DateString) => monthName(d, true);
  return {
    day,
    daysInMonth: monthDays,
    thisLabel: `1–${day} ${short(today)}`,
    lastLabel: firstMonth ? null : lastIsWholeMonth ? `all of ${monthName(lastMonthDay)}` : `1–${span} ${short(lastMonthDay)}`,
    lastIsWholeMonth,
    lastMonthName: monthName(lastMonthDay),
    firstMonth,
    firstDay,
    net,
    lastSameSpan,
    diff,
    pct,
    pace: day >= PACE_FROM_DAY ? Math.round(((net / day) * monthDays) / 10000) * 10000 : null,
    lastMonthTotal: firstMonth ? null : sum(lastDaily),
    bestDay,
    averageADay: day ? Math.round(net / day) : 0,
  };
}

export type BreakdownKey = "memberships" | "pt" | "shop" | "other";
export const BREAKDOWN_LABELS: Record<BreakdownKey, string> = { memberships: "Memberships", pt: "PT packages", shop: "Shop", other: "Other fees" };

/** What was sold this month against the same days of last month. The biggest change in the
 *  month's own direction comes first, so a month that is behind leads with its biggest drop. */
export function breakdownRows<K extends string>(rows: { key: K; now: number; before: number }[], ahead: boolean): { key: K; now: number; before: number; delta: number }[] {
  return rows
    .filter((r) => r.now !== 0 || r.before !== 0)
    .map((r) => ({ ...r, delta: r.now - r.before }))
    .sort((a, b) => (ahead ? b.delta - a.delta : a.delta - b.delta));
}
