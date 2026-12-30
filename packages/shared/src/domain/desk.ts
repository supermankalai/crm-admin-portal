import { diffDays, fromDateString, type DateString } from "./dates";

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
export function hourlyProfile(rows: HourRow[], today: DateString, nowHour: number, nowMinute: number) {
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
  // Completed hours count in full; the current hour only for the minutes gone, so 6:02 PM isn't
  // measured against a whole evening rush that hasn't happened yet.
  const usualSoFar = Math.round(hours.reduce((a, h) => a + (h.hour < nowHour ? h.usual : h.hour === nowHour ? (h.usual * nowMinute) / 60 : 0), 0));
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

  const latest = input.activeMembers.at(-1) ?? 0;
  const memberChange = latest - (input.activeMembers[0] ?? 0);
  // Up over the period AND not falling right now: "+15 since July" over a line that is dropping
  // this month would be a true number told misleadingly.
  const membersUp = memberChange > 0 && latest >= (input.activeMembers.at(-2) ?? 0);
  const members: Story = { key: "members", up: membersUp, cumulative: false, points: pts(input.activeMembers), change: memberChange };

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

// ── Wording ──
// Fixed English names (not Intl) so server and browser render the same text.
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function weekdayName(date: DateString): string {
  return WEEKDAYS[fromDateString(date).getUTCDay()];
}

export function monthName(date: DateString, short = false): string {
  const name = MONTHS[fromDateString(date).getUTCMonth()];
  return short ? name.slice(0, 3) : name;
}

/** "today", "tomorrow", "yesterday", "on Tuesday" within a week either way, else "on 20 Dec". */
export function whenFrom(date: DateString, today: DateString): string {
  const d = diffDays(today, date);
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  if (d === -1) return "yesterday";
  if (Math.abs(d) < 7) return `on ${weekdayName(date)}`;
  return `on ${fromDateString(date).getUTCDate()} ${monthName(date, true)}`;
}

export type Tone = "good" | "warn" | "bad" | "muted";

/** The note under "New members this month": this month's joins against the same days of last month. */
export function joinsLine(thisMonth: number, lastMonthSoFar: number, lastMonth: string): { text: string; tone: Tone } {
  const diff = thisMonth - lastMonthSoFar;
  if (diff > 0) return { text: `${diff} more than ${lastMonth} by this date`, tone: "good" };
  if (diff < 0) return { text: `${-diff} fewer than ${lastMonth} by this date`, tone: "warn" };
  return { text: `Same as ${lastMonth} by this date`, tone: "muted" };
}

/** Which week of its month a day falls in: days 1-7 are week 0, 8-14 week 1, ... 29-31 week 4. */
export function weekOfMonth(date: DateString): number {
  return Math.floor((Number(date.slice(8, 10)) - 1) / 7);
}

/** Today's check-ins so far against a usual day of this weekday by the same hour. Being behind
 *  is said plainly but calmly; it is often just the weather. */
export function usualLine(todaySoFar: number, usualSoFar: number, hasUsual: boolean, weekday: string): { text: string; tone: Tone } {
  if (!hasUsual) return { text: `Compared with a usual ${weekday} from next week`, tone: "muted" };
  const diff = todaySoFar - usualSoFar;
  if (diff > 0) return { text: `${diff} more than a usual ${weekday} by now`, tone: "good" };
  if (diff < 0) return { text: `${-diff} fewer than a usual ${weekday} by now`, tone: "muted" };
  return { text: `Same as a usual ${weekday} by now`, tone: "muted" };
}

/** The big line above the growth chart: the rise when there is one, otherwise the plain value.
 *  Null when the series is all zero (nothing honest to say yet). */
export function storyHeadline(story: Story, money: (minor: number) => string): { figure: string; caption: string } | null {
  const pts = story.points;
  if (!pts.length || pts.every((p) => p.value === 0)) return null;
  const n = pts.length;
  const last = pts[n - 1];
  const count = (v: number) => v.toLocaleString("en-IN");

  if (story.key === "members") {
    return story.up && story.change !== null
      ? { figure: `+${count(story.change)}`, caption: `active members since ${monthName(pts[0].month)}` }
      : { figure: count(last.value), caption: "active members today" };
  }

  if (story.cumulative) {
    const first = pts.find((p) => p.value > 0)!;
    return { figure: count(last.value), caption: `workouts logged since ${monthName(first.month)}` };
  }

  const noun = story.key === "revenue" ? "revenue" : "workouts";
  if (story.up && story.change !== null && n >= 3) {
    return { figure: `+${story.change}%`, caption: `more ${noun} in ${monthName(pts[n - 2].month)} than ${monthName(pts[n - 3].month)}` };
  }
  const show = (v: number) => (story.key === "revenue" ? money(v) : count(v));
  const lastFull = n >= 2 ? pts[n - 2] : null;
  if (lastFull && lastFull.value > 0) {
    return { figure: show(lastFull.value), caption: story.key === "revenue" ? `collected in ${monthName(lastFull.month)}` : `workouts in ${monthName(lastFull.month)}` };
  }
  return { figure: show(last.value), caption: story.key === "revenue" ? `collected so far in ${monthName(last.month)}` : `workouts so far in ${monthName(last.month)}` };
}

/** A chart scale with round, whole-number steps. Starts at zero when the data starts near zero;
 *  otherwise fits the data (the axis labels show the scale) so a real change isn't drawn flat. */
export function niceScale(values: number[], count = 4): { domain: [number, number]; ticks: number[] } {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = (hi - lo) * 0.3 || Math.abs(hi) * 0.1 || 1;
  const min = lo < hi * 0.25 ? 0 : lo - pad;
  const max = hi + pad;
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  // Whole numbers only: counts and minor units (2.5 at magnitude 1 would label ticks 2.5).
  const step = Math.max(1, Math.ceil((f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag));
  const start = Math.max(0, Math.floor(min / step) * step);
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let t = start; t <= end + step / 2; t += step) ticks.push(Math.round(t));
  return { domain: [start, end], ticks };
}
