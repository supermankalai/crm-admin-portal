import "server-only";
import { addDays, dayBounds, localDate, monthBounds, toDateString, type DateString } from "@/domain/dates";
import { breakdownRows, compareMonths, daysInMonth, type BreakdownKey } from "@/domain/revenue-compare";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { todayFor } from "./members/shared";

/**
 * The Desk revenue card: this month so far against the same days of last month, the last 12
 * months, and what was sold. Money received less refunds, by the gym-local day it moved; test
 * payments (and refunds of them) are left out. Owners and managers only (dashboard.financials).
 */

const PAID = `p."deletedAt" IS NULL AND p.status <> 'VOID' AND NOT p."isTest"`;

/** What a payment was for, from its invoice. */
const KIND = `CASE WHEN i."membershipId" IS NOT NULL THEN 'memberships'
  WHEN EXISTS (SELECT 1 FROM "PtPackagePurchase" pp WHERE pp."invoiceId" = i.id) THEN 'pt'
  WHEN EXISTS (SELECT 1 FROM "ShopOrder" so WHERE so."invoiceId" = i.id) THEN 'shop'
  ELSE 'other' END`;

/** Net movements (payments in, refunds out) with their time and invoice, for one window. */
const moves = (from: string, to: string) => `
  SELECT p."receivedAt" AS t, p."amountMinor" AS v, p."invoiceId" AS inv FROM "Payment" p
   WHERE ${PAID} AND p."receivedAt" >= ${from} AND p."receivedAt" < ${to}
  UNION ALL
  SELECT r."refundedAt", -r."amountMinor", p."invoiceId" FROM "Refund" r JOIN "Payment" p ON p.id = r."paymentId"
   WHERE NOT p."isTest" AND r."refundedAt" >= ${from} AND r."refundedAt" < ${to}`;

function firstOfMonth(date: DateString): DateString {
  return `${date.slice(0, 8)}01`;
}

function monthsBack(today: DateString, count: number): DateString[] {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => toDateString(new Date(Date.UTC(y, m - 1 - (count - 1 - i), 1))));
}

export type RevenueCardData = NonNullable<Awaited<ReturnType<typeof getRevenueCard>>>;

export async function getRevenueCard(ctx: TenantContext) {
  assertCan(ctx, "dashboard.view");
  if (!ctx.permissions.has("dashboard.financials")) return null;
  const tz = ctx.gym.timezone;
  const today = todayFor(ctx);
  const day = Number(today.slice(8, 10));
  const month = monthBounds(today, tz);
  const lastFirst = firstOfMonth(addDays(month.firstDay, -1));
  const lastDays = daysInMonth(lastFirst);
  const last = monthBounds(lastFirst, tz);
  const end = dayBounds(today, tz).end;
  const lastSpanEnd = dayBounds(addDays(lastFirst, Math.min(day, lastDays) - 1), tz).end;
  const months = monthsBack(today, 12);
  const yearStart = monthBounds(months[0], tz).start;

  return inTenant(ctx, async (tx) => {
    const daily = await tx.$queryRawUnsafe<{ d: string; net: bigint }[]>(
      `SELECT to_char(t AT TIME ZONE $1, 'YYYY-MM-DD') AS d, sum(v)::bigint AS net FROM (${moves("$2", "$3")}) x GROUP BY 1`,
      tz,
      last.start,
      end
    );
    const monthly = await tx.$queryRawUnsafe<{ m: string; net: bigint }[]>(
      `SELECT to_char(date_trunc('month', t AT TIME ZONE $1), 'YYYY-MM-DD') AS m, sum(v)::bigint AS net FROM (${moves("$2", "$3")}) x GROUP BY 1`,
      tz,
      yearStart,
      end
    );
    const byKind = async (from: Date, to: Date) =>
      new Map(
        (
          await tx.$queryRawUnsafe<{ k: BreakdownKey; net: bigint }[]>(
            `SELECT ${KIND} AS k, sum(x.v)::bigint AS net FROM (${moves("$1", "$2")}) x LEFT JOIN "Invoice" i ON i.id = x.inv GROUP BY 1`,
            from,
            to
          )
        ).map((r) => [r.k, Number(r.net)])
      );
    const kindsNow = await byKind(month.start, end);
    const kindsBefore = await byKind(last.start, lastSpanEnd);

    // Memberships paid for this month: a member's first paid membership is "new", any later one a renewal.
    const split = await tx.$queryRawUnsafe<{ k: "new" | "renewal"; total: bigint; people: number }[]>(
      `SELECT CASE WHEN EXISTS (
                SELECT 1 FROM "Membership" e JOIN "MembershipPlan" ep ON ep.id = e."planId"
                 WHERE e."memberId" = ms."memberId" AND e.id <> ms.id AND e."startDate" < ms."startDate"
                   AND ep.type <> 'TRIAL' AND e.status <> 'CANCELLED') THEN 'renewal' ELSE 'new' END AS k,
              sum(p."amountMinor")::bigint AS total, count(DISTINCT p."memberId")::int AS people
         FROM "Payment" p JOIN "Invoice" i ON i.id = p."invoiceId" JOIN "Membership" ms ON ms.id = i."membershipId"
        WHERE ${PAID} AND p."receivedAt" >= $1 AND p."receivedAt" < $2
        GROUP BY 1`,
      month.start,
      end
    );
    const [{ first }] = await tx.$queryRawUnsafe<{ first: Date | null }[]>(`SELECT min(p."receivedAt") AS first FROM "Payment" p WHERE ${PAID}`);

    const byDay = new Map(daily.map((r) => [r.d, Number(r.net)]));
    const thisDaily = Array.from({ length: day }, (_, i) => byDay.get(addDays(month.firstDay, i)) ?? 0);
    const lastDaily = Array.from({ length: lastDays }, (_, i) => byDay.get(addDays(lastFirst, i)) ?? 0);
    const compare = compareMonths({ today, thisDaily, lastDaily, firstDay: first ? localDate(first, tz) : null });
    const byMonth = new Map(monthly.map((r) => [r.m, Number(r.net)]));
    const KEYS: BreakdownKey[] = ["memberships", "pt", "shop", "other"];
    const splitOf = (k: "new" | "renewal") => {
      const row = split.find((r) => r.k === k);
      return { amount: row ? Number(row.total) : 0, people: row?.people ?? 0 };
    };

    return {
      today,
      compare,
      thisDaily,
      lastDaily,
      months: months.map((m) => ({ month: m, net: byMonth.get(m) ?? 0 })),
      breakdown: breakdownRows(
        KEYS.map((key) => ({ key, now: kindsNow.get(key) ?? 0, before: kindsBefore.get(key) ?? 0 })),
        (compare.diff ?? 0) >= 0
      ),
      memberships: { new: splitOf("new"), renewal: splitOf("renewal") },
    };
  });
}
