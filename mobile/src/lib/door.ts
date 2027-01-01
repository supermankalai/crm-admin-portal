import { addDays } from "@fitcrm/shared/domain/dates";

const dayName = (d: string) => {
  const parts = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).formatToParts(new Date(`${d}T00:00:00Z`));
  const part = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${part("weekday")} ${part("day")} ${part("month")}`;
};

/** The Check-ins screen's day: "Today, Fri 1 Jan", "Yesterday, Thu 31 Dec", "Wed 30 Dec". */
export function dayTitle(date: string, today: string): string {
  if (date === today) return `Today, ${dayName(date)}`;
  if (date === addDays(today, -1)) return `Yesterday, ${dayName(date)}`;
  return dayName(date);
}

/** The hour heading an arrival falls under: "7 PM". */
export function hourOf(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: true, timeZone }).format(new Date(iso)).toUpperCase();
}
