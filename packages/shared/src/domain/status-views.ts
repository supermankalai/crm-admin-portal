/** Words and dot tones for gym and subscription statuses, and the billing period line. Pure. */
import type { RowTone } from "./member-list";

export type StatusView = { label: string; tone: RowTone };

/** "PAST_DUE" → "Past due": for a status without its own words. */
export function humanizeEnum(value: string): string {
  const words = value.toLowerCase().split("_").filter(Boolean).join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const GYM: Record<string, StatusView> = {
  ACTIVE: { label: "Active", tone: "good" },
  TRIAL: { label: "Trial", tone: "info" },
  SUSPENDED: { label: "Suspended", tone: "warn" },
  CANCELLED: { label: "Cancelled", tone: "bad" },
};

const SUBSCRIPTION: Record<string, StatusView> = {
  ACTIVE: { label: "Active", tone: "good" },
  TRIALING: { label: "Trialing", tone: "info" },
  PAST_DUE: { label: "Past due", tone: "warn" },
  EXPIRED: { label: "Expired", tone: "warn" },
  CANCELLED: { label: "Cancelled", tone: "bad" },
};

export function gymStatusView(status: string): StatusView {
  return GYM[status] ?? { label: humanizeEnum(status), tone: "neutral" };
}

export function subscriptionStatusView(status: string): StatusView {
  return SUBSCRIPTION[status] ?? { label: humanizeEnum(status), tone: "neutral" };
}

/** "Trial ends 3 Jan 2027, 7 days left", or "Trial ended …" once no days are left. */
export function periodText(a: { isTrial: boolean; endsAt: Date | null; daysRemaining: number | null }, fmt: (d: Date) => string): string {
  if (!a.endsAt) return "No active period";
  const date = fmt(a.endsAt);
  const days = a.daysRemaining ?? 0;
  if (days <= 0) return `${a.isTrial ? "Trial" : "Period"} ended ${date}`;
  return `${a.isTrial ? "Trial ends" : "Current period ends"} ${date}, ${days} ${days === 1 ? "day" : "days"} left`;
}
