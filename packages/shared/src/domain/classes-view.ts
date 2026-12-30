/** Wording for the classes timetable and class page. Pure, so pages and tests share it. */
import type { RowTone } from "./member-list";

/**
 * How full a class is: a fill fraction for the meter and short words beside it. Full (or over)
 * warns; a cancelled class shows only "Cancelled"; without a capacity only the bookings count.
 */
export function classFill(booked: number, capacity: number, cancelled: boolean): { tone: RowTone; text: string; fraction: number | null } {
  if (cancelled) return { tone: "neutral", text: "Cancelled", fraction: null };
  if (capacity <= 0) return { tone: "neutral", text: `${booked} booked`, fraction: null };
  if (booked >= capacity) return { tone: "warn", text: "Full", fraction: 1 };
  const left = capacity - booked;
  return { tone: "good", text: `${left} ${left === 1 ? "spot" : "spots"} left`, fraction: booked / capacity };
}

/** How soon a class starts, for the timetable: "Starts in 25 min", "Starts in 1 h 20 min", "Starts in 2 h". */
function startsIn(minutes: number): string {
  if (minutes < 60) return `Starts in ${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `Starts in ${h} h ${m} min` : `Starts in ${h} h`;
}

/** Classes starting within this many minutes say how soon, rather than how full. */
const SOON_MINUTES = 180;

/**
 * The status at the end of a timetable row: Cancelled, Done, On now, how soon it starts (within
 * three hours), else how full it is with its waitlist. `past` fades the row.
 */
export function classRowStatus(
  s: { startsAt: Date; endsAt: Date; booked: number; capacity: number; waitlisted: number; cancelled: boolean },
  now: Date
): { tone: RowTone; text: string; past: boolean } {
  const past = s.endsAt.getTime() <= now.getTime();
  if (s.cancelled) return { tone: "neutral", text: "Cancelled", past };
  if (past) return { tone: "neutral", text: "Done", past };
  if (s.startsAt.getTime() <= now.getTime()) return { tone: "good", text: "On now", past };
  const minutes = Math.ceil((s.startsAt.getTime() - now.getTime()) / 60_000);
  if (minutes <= SOON_MINUTES) return { tone: "info", text: startsIn(minutes), past };
  const fill = classFill(s.booked, s.capacity, false);
  return { tone: fill.tone, text: fill.fraction === 1 && s.waitlisted > 0 ? `${fill.text} · ${s.waitlisted} waiting` : fill.text, past };
}

export type WeekSegment = { kind: "day"; day: string } | { kind: "empty"; from: string; to: string };

/** The week's days in order, with each run of days that have no classes folded into one entry. */
export function weekSegments(days: string[], hasClasses: (day: string) => boolean): WeekSegment[] {
  const out: WeekSegment[] = [];
  for (const day of days) {
    if (hasClasses(day)) out.push({ kind: "day", day });
    else {
      const last = out[out.length - 1];
      if (last?.kind === "empty") last.to = day;
      else out.push({ kind: "empty", from: day, to: day });
    }
  }
  return out;
}
