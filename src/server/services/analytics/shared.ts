import "server-only";
import { RENEW_GRACE_DAYS } from "@/domain/analytics";
import { addDays, dayBounds, type DateString } from "@/domain/dates";

/** SQL pieces shared by the Analytics services. Every query runs in the gym's RLS context. */

/** Free trials and test purchases (test payment keys) are never counted as memberships. */
export const NOT_TRIAL = (a: string) => `NOT ${a}."isTest" AND NOT EXISTS (SELECT 1 FROM "MembershipPlan" tp WHERE tp.id = ${a}."planId" AND tp.type = 'TRIAL')`;

/** A membership that makes someone an active member on `day` (frozen counts, as on the Desk). */
export const COVERS = (a: string, day: string) => `${a}.status IN ('ACTIVE', 'FROZEN') AND ${a}."startDate" <= ${day} AND ${a}."endDate" >= ${day} AND ${NOT_TRIAL(a)}`;

/**
 * Covering `day` and not paused that day: someone who is expected to come in. Paused is read from
 * the freeze dates, not the status: a membership stays FROZEN after its freeze runs out until staff unfreeze it.
 */
export const IN_USE = (a: string, day: string) =>
  `${a}.status <> 'CANCELLED' AND ${a}."startDate" <= ${day} AND ${a}."endDate" >= ${day} AND ${NOT_TRIAL(a)}
   AND NOT EXISTS (SELECT 1 FROM "MembershipFreeze" f WHERE f."membershipId" = ${a}.id AND f."startDate" <= ${day} AND f."endDate" >= ${day})`;

/** Payments that count as money received (test payments left out). */
export const PAID = (a: string) => `${a}."deletedAt" IS NULL AND ${a}.status <> 'VOID' AND NOT ${a}."isTest"`;

/**
 * Not a membership whose days were transferred to someone else. Its member didn't leave and didn't
 * renew either: it is left out of endings, "left" and renewal rates (the days carry on with the new owner).
 */
export const NOT_HANDED_ON = (a: string) => `${a}."endReason" IS DISTINCT FROM 'TRANSFERRED'`;

/** Days after a membership ends in which a new one still counts as a renewal (for renewal rates). */
export { RENEW_GRACE_DAYS };

/** Followed by another membership starting no later than RENEW_GRACE_DAYS after it ended. */
export const RENEWED_IN_TIME = (a: string) =>
  `EXISTS (SELECT 1 FROM "Membership" n WHERE n."memberId" = ${a}."memberId" AND n.id <> ${a}.id AND n."startDate" > ${a}."startDate"
     AND n."startDate" <= ${a}."endDate" + ${RENEW_GRACE_DAYS} AND n.status <> 'CANCELLED' AND ${NOT_TRIAL("n")})`;

/**
 * An ending whose outcome is known on `day`: renewed in time, or past the grace days. Renewal
 * rates count only these, so a month whose endings are recent isn't made to look worse.
 */
export const DECIDED = (a: string, day: string) => `(${RENEWED_IN_TIME(a)} OR ${a}."endDate" + ${RENEW_GRACE_DAYS} < ${day})`;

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

/** Net money received (payments less refunds, test payments left out) for each month starting on `months[i]`, in the gym's time zone. */
export const MONTHLY_REVENUE_SQL = `
  WITH mv AS (
    SELECT p."receivedAt" AS t, p."amountMinor" AS v FROM "Payment" p
     WHERE p."deletedAt" IS NULL AND p.status <> 'VOID' AND NOT p."isTest" AND p."receivedAt" >= $2
    UNION ALL
    SELECT r."refundedAt", -r."amountMinor" FROM "Refund" r JOIN "Payment" p ON p.id = r."paymentId"
     WHERE NOT p."isTest" AND r."refundedAt" >= $2)
  SELECT to_char(date_trunc('month', t AT TIME ZONE $1), 'YYYY-MM-01') AS k, sum(v)::bigint AS net FROM mv GROUP BY 1`;

/**
 * For each month (first day `f`): members active at its end (or today, this month), first-time
 * joiners, members who left (a membership ended that month, before today, with nothing after it),
 * and memberships that ended and how many of them renewed. Params: $1 first month, $2 last month, $3 today.
 */
export const MONTHLY_MEMBERS_SQL = `
  WITH months AS (SELECT d::date AS f, (d + interval '1 month' - interval '1 day')::date AS e FROM generate_series($1::date, $2::date, interval '1 month') d),
  live AS (SELECT s.* FROM "Membership" s JOIN "Member" mm ON mm.id = s."memberId" AND mm."deletedAt" IS NULL
            WHERE s.status <> 'CANCELLED' AND ${NOT_TRIAL("s")}),
  firsts AS (SELECT "memberId", min("startDate") AS fs FROM live GROUP BY 1),
  ends AS (SELECT s."memberId", s."endDate", ${RENEWED("s")} AS renewed, ${RENEWED_IN_TIME("s")} AS "inTime", ${DECIDED("s", "$3::date")} AS decided
             FROM live s WHERE s."endDate" >= $1::date AND s."endDate" < $3::date AND ${NOT_HANDED_ON("s")})
  SELECT to_char(m.f, 'YYYY-MM-DD') AS f,
         (SELECT count(DISTINCT s."memberId") FROM live s WHERE s."startDate" <= LEAST(m.e, $3::date) AND s."endDate" >= LEAST(m.e, $3::date))::int AS active,
         (SELECT count(*) FROM firsts WHERE fs BETWEEN m.f AND m.e)::int AS joined,
         (SELECT count(DISTINCT "memberId") FROM ends WHERE "endDate" BETWEEN m.f AND m.e AND NOT renewed)::int AS "left",
         (SELECT count(*) FROM ends WHERE "endDate" BETWEEN m.f AND m.e AND decided)::int AS ended,
         (SELECT count(*) FROM ends WHERE "endDate" BETWEEN m.f AND m.e AND "inTime")::int AS renewed
    FROM months m ORDER BY m.f`;

export type MonthRow = { f: DateString; active: number; joined: number; left: number; ended: number; renewed: number };

export const pctOf = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 100) : null);

/** The first day of the month `k` months after the month starting on `first`. */
export function addMonths(first: DateString, k: number): DateString {
  const [y, m] = first.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + k, 1)).toISOString().slice(0, 10);
}
