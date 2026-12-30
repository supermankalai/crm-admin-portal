import "server-only";
import { addDays, dayBounds, type DateString } from "@/domain/dates";

/** SQL pieces shared by the Analytics services. Every query runs in the gym's RLS context. */

/** Free trials are never counted as memberships. */
export const NOT_TRIAL = (a: string) => `NOT EXISTS (SELECT 1 FROM "MembershipPlan" tp WHERE tp.id = ${a}."planId" AND tp.type = 'TRIAL')`;

/** A membership that makes someone an active member on `day` (frozen counts, as on the Desk). */
export const COVERS = (a: string, day: string) => `${a}.status IN ('ACTIVE', 'FROZEN') AND ${a}."startDate" <= ${day} AND ${a}."endDate" >= ${day} AND ${NOT_TRIAL(a)}`;

/** Covering `day` and not paused: someone who is expected to come in. */
export const IN_USE = (a: string, day: string) =>
  `${a}.status = 'ACTIVE' AND ${a}."startDate" <= ${day} AND ${a}."endDate" >= ${day} AND ${NOT_TRIAL(a)}
   AND NOT EXISTS (SELECT 1 FROM "MembershipFreeze" f WHERE f."membershipId" = ${a}.id AND f."startDate" <= ${day} AND f."endDate" >= ${day})`;

/** Payments that count as money received (test payments left out). */
export const PAID = (a: string) => `${a}."deletedAt" IS NULL AND ${a}.status <> 'VOID' AND NOT ${a}."isTest"`;

/** A membership that was followed by another one: the member renewed. */
export const RENEWED = (a: string) =>
  `EXISTS (SELECT 1 FROM "Membership" n WHERE n."memberId" = ${a}."memberId" AND n.id <> ${a}.id AND n."startDate" > ${a}."startDate" AND n.status <> 'CANCELLED' AND ${NOT_TRIAL("n")})`;

/** Start of the window "the last `days` days", counting today, as an instant. */
export function windowStart(today: DateString, days: number, timeZone: string): Date {
  return dayBounds(addDays(today, -(days - 1)), timeZone).start;
}

export function firstOfMonth(date: DateString): DateString {
  return `${date.slice(0, 8)}01`;
}

/** The first day of each of the last `count` months, oldest first, ending with this month. */
export function monthsBack(today: DateString, count: number): DateString[] {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(y, m - 1 - (count - 1 - i), 1)).toISOString().slice(0, 10));
}

/** Last day of the month that starts on `first`. */
export function monthEnd(first: DateString): DateString {
  const [y, m] = first.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
