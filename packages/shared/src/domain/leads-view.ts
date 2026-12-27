import { addDays, localDate } from "./dates";
import { LEAD_GOAL_LABELS, PREFERRED_TIME_LABELS, type LeadGoal, type PreferredTime } from "./marketing";

/**
 * How long ago a lead came in, as the lead board shows it: "12 min", "3 h" (same day),
 * "Yesterday", a weekday within the week, then the date. Days are the gym's local days.
 */
export function leadAge(createdAt: Date, now: Date, timeZone: string): string {
  const minutes = Math.floor((now.getTime() - createdAt.getTime()) / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)} min`;
  const day = localDate(createdAt, timeZone);
  const today = localDate(now, timeZone);
  if (day === today) return `${Math.floor(minutes / 60)} h`;
  if (day === addDays(today, -1)) return "Yesterday";
  if (day > addDays(today, -7)) return new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone }).format(createdAt);
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone }).format(createdAt);
}

/** "Weight loss, mornings": what the lead wants and when they'd train; null when they didn't say. */
export function leadGoalLine(goal: LeadGoal | null, time: PreferredTime | null): string | null {
  const when = time ? `${PREFERRED_TIME_LABELS[time]}s` : null;
  if (goal && when) return `${LEAD_GOAL_LABELS[goal]}, ${when.toLowerCase()}`;
  return goal ? LEAD_GOAL_LABELS[goal] : when;
}
