import type { DateString } from "./dates";

/**
 * Rules for the web Desk (docs/superpowers/specs/2026-12-27-web-redesign-design.md).
 * Everything here is pure: the dashboard service supplies real counts, these functions only
 * shape them. "Positive" means choosing which true trend to lead with, never bending one.
 */

export function greetingFor(hour: number): string {
  if (hour >= 5 && hour <= 11) return "Good morning";
  if (hour >= 12 && hour <= 16) return "Good afternoon";
  if (hour >= 17 && hour <= 21) return "Good evening";
  return "Working late";
}

export type HourRow = { day: DateString; hour: number; n: number };

/**
 * Today's check-ins per hour against the usual for this weekday. `rows` holds today plus the
 * same weekday in earlier weeks; past days with no check-ins at all (closed, or before the gym
 * started) are left out of the average so they don't drag it down.
 */
export function hourlyProfile(rows: HourRow[], today: DateString, nowHour: number) {
  const todayBy = new Map<number, number>();
  const pastBy = new Map<number, number>();
  const pastTotals = new Map<DateString, number>();
  let first: number | null = null;
  let last: number | null = null;
  for (const r of rows) {
    if (r.n <= 0) continue;
    first = first === null ? r.hour : Math.min(first, r.hour);
    last = last === null ? r.hour : Math.max(last, r.hour);
    if (r.day === today) todayBy.set(r.hour, (todayBy.get(r.hour) ?? 0) + r.n);
    else {
      pastBy.set(r.hour, (pastBy.get(r.hour) ?? 0) + r.n);
      pastTotals.set(r.day, (pastTotals.get(r.day) ?? 0) + r.n);
    }
  }
  const pastDays = pastTotals.size;
  const start = Math.min(5, first ?? 5);
  const end = Math.max(22, last ?? 22);
  const hours: { hour: number; today: number; usual: number }[] = [];
  for (let h = start; h <= end; h++) {
    hours.push({ hour: h, today: todayBy.get(h) ?? 0, usual: pastDays ? (pastBy.get(h) ?? 0) / pastDays : 0 });
  }
  const todaySoFar = [...todayBy.values()].reduce((a, b) => a + b, 0);
  const usualSoFar = Math.round(hours.filter((h) => h.hour <= nowHour).reduce((a, h) => a + h.usual, 0));
  return { hours, todaySoFar, usualSoFar, hasUsual: pastDays > 0 };
}

export type StoryKey = "members" | "revenue" | "visits";

export type Story = {
  key: StoryKey;
  /** True only when the headline can honestly say it went up. */
  up: boolean;
  /** Running total since the first month (the fallback when nothing went up). */
  cumulative: boolean;
  points: { month: DateString; value: number }[];
  /** members: change in active members over the period; revenue/visits: % change of the last
   *  full month against the month before; null when there's nothing fair to compare. */
  change: number | null;
};

/** % change of the last full month (the one before the current, partial month). */
function lastFullMonthChange(values: number[]): number | null {
  if (values.length < 3) return null;
  const last = values[values.length - 2];
  const prev = values[values.length - 3];
  if (prev <= 0) return null;
  return Math.round(((last - prev) / prev) * 100);
}

export function buildStories(input: { months: DateString[]; activeMembers: number[]; revenue: number[] | null; visits: number[] }): {
  stories: Story[];
  defaultKey: StoryKey;
} {
  const pts = (values: number[]) => input.months.map((month, i) => ({ month, value: values[i] ?? 0 }));

  const memberChange = (input.activeMembers.at(-1) ?? 0) - (input.activeMembers[0] ?? 0);
  const members: Story = { key: "members", up: memberChange > 0, cumulative: false, points: pts(input.activeMembers), change: memberChange };

  let revenue: Story | null = null;
  if (input.revenue) {
    const change = lastFullMonthChange(input.revenue);
    revenue = { key: "revenue", up: change !== null && change > 0, cumulative: false, points: pts(input.revenue), change };
  }

  const visitChange = lastFullMonthChange(input.visits);
  let visits: Story = { key: "visits", up: visitChange !== null && visitChange > 0, cumulative: false, points: pts(input.visits), change: visitChange };

  const ordered = [members, revenue, visits].filter((s): s is Story => s !== null);
  let defaultKey = ordered.find((s) => s.up)?.key;

  if (!defaultKey) {
    // Nothing went up: lead with the running total of workouts, which only ever rises.
    let total = 0;
    const running = input.visits.map((v) => (total += v));
    visits = { key: "visits", up: total > 0, cumulative: true, points: pts(running), change: null };
    defaultKey = total > 0 ? "visits" : "members";
  }

  return { stories: [members, ...(revenue ? [revenue] : []), visits], defaultKey };
}
