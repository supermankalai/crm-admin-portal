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
