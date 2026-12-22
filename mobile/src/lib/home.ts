import { localDay } from "./format";

/** Home screen helpers. */

function shift(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Visits per week for the last 8 weeks (rolling 7-day windows ending today, gym time), oldest first.
 * Each point is labelled with its window's first day. Denied check-ins aren't visits.
 */
export function weeklyVisits(items: { checkedInAt: string; allowed: boolean }[], today: string, timeZone: string): { date: string; value: number }[] {
  const weeks = Array.from({ length: 8 }, (_, i) => ({ date: shift(today, -6 - 7 * (7 - i)), value: 0 }));
  const first = weeks[0].date;
  for (const item of items) {
    if (!item.allowed) continue;
    const day = localDay(item.checkedInAt, timeZone);
    if (day < first || day > today) continue;
    const index = Math.min(7, Math.floor((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / (7 * 86_400_000)));
    weeks[index].value += 1;
  }
  return weeks;
}

export function firstName(name: string | undefined | null): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}
