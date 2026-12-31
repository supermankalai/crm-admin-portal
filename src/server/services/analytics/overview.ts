import "server-only";
import { buildInsights, sharePct } from "@/domain/analytics";
import { addDays, dayBounds, diffDays } from "@/domain/dates";
import { inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { assertReports, classReport } from "../reports";
import { enquiriesAnalytics } from "./enquiries";
import { listLeaving } from "./leaving";
import { loadMonthlyRevenue, loadMonthRows } from "./members";
import { renewalsAhead } from "./money";
import { firstOfMonth, NOT_HANDED_ON, NOT_TRIAL, RENEWED } from "./shared";
import { visitsTrend } from "./visits";

/**
 * Analytics → Overview: eight numbers for this month against last month, each with its last 12
 * months, the active members over a year, and "What needs you this week".
 */
export async function overviewAnalytics(ctx: TenantContext) {
  assertReports(ctx);
  const { today, rows } = await loadMonthRows(ctx, 12);
  const months = rows.map((r) => r.f);
  const thisMonth = firstOfMonth(today);
  const lastMonth = months.at(-2)!;
  const span = diffDays(thisMonth, today);
  const tz = ctx.gym.timezone;

  // Last month up to the same day of the month as today (or its last day, if shorter).
  const lastSameDay = addDays(lastMonth, Math.min(span, diffDays(lastMonth, thisMonth) - 1));

  // One query after another, not all at once: each holds a pooled database connection.
  const revenue = await loadMonthlyRevenue(ctx, months);
  const [sameDays] = await inTenant(ctx, (tx) =>
      tx.$queryRawUnsafe<{ net: bigint | null; active: number; joined: number; left: number }[]>(
        `WITH live AS (SELECT s.* FROM "Membership" s JOIN "Member" mm ON mm.id = s."memberId" AND mm."deletedAt" IS NULL
                        WHERE s.status <> 'CANCELLED' AND ${NOT_TRIAL("s")})
         SELECT (COALESCE((SELECT sum(p."amountMinor") FROM "Payment" p WHERE p."deletedAt" IS NULL AND p.status <> 'VOID' AND NOT p."isTest" AND p."receivedAt" >= $1 AND p."receivedAt" < $2), 0)
               - COALESCE((SELECT sum(r."amountMinor") FROM "Refund" r JOIN "Payment" p ON p.id = r."paymentId" WHERE NOT p."isTest" AND r."refundedAt" >= $1 AND r."refundedAt" < $2), 0))::bigint AS net,
                (SELECT count(DISTINCT s."memberId") FROM live s WHERE s."startDate" <= $4::date AND s."endDate" >= $4::date)::int AS active,
                (SELECT count(*) FROM (SELECT min(s."startDate") AS fs FROM live s GROUP BY s."memberId") f WHERE f.fs BETWEEN $3::date AND $4::date)::int AS joined,
                (SELECT count(DISTINCT s."memberId") FROM live s WHERE s."endDate" BETWEEN $3::date AND $4::date AND s."endDate" < $5::date AND ${NOT_HANDED_ON("s")} AND NOT ${RENEWED("s")})::int AS "left"`,
        dayBounds(lastMonth, tz).start,
        dayBounds(lastSameDay, tz).end,
        lastMonth,
        lastSameDay,
        today
      )
  );
  const visits = await visitsTrend(ctx, today);
  const leaving = await listLeaving(ctx);
  const enqNow = await enquiriesAnalytics(ctx, { from: thisMonth, to: today });
  const enqBefore = await enquiriesAnalytics(ctx, { from: lastMonth, to: lastSameDay });
  const sources = await enquiriesAnalytics(ctx, { from: addDays(today, -89), to: today });
  const classes = await classReport(ctx, { from: addDays(today, -29), to: today });
  const renewals = await renewalsAhead(ctx, today);

  const last = rows.at(-1)!;
  const prev = rows.at(-2)!;
  const perMember = revenue.map((r, i) => (rows[i].active > 0 ? Math.round(r / rows[i].active) : 0));
  const renewal = rows.map((r) => sharePct(r.renewed, r.ended));
  const revenueBefore = Number(sameDays?.net ?? 0);
  const activeBefore = sameDays?.active ?? 0;

  const insights = buildInsights({
    leavingHigh: leaving.counts.highToContact,
    visitsPerWeek: { now: visits.now.perWeek, before: visits.before.perWeek },
    rareVisitors: { now: visits.now.rare, before: visits.before.rare },
    sources: sources.sources.map((s) => ({ label: s.label, enquiries: s.enquiries, joined: s.joined })),
    fullClasses: classes.filter((c) => c.waitlisted > 0 && c.sessions > 0 && c.fullSessions * 2 >= c.sessions).map((c) => ({ name: c.name, when: "most sessions", waitlisted: c.waitlisted })),
    renewalsAhead: { count: renewals.count, worthMinor: renewals.worthMinor, expectedMinor: renewals.expectedMinor },
    renewalRate: { now: renewal.at(-1) ?? null, before: renewal.at(-2) ?? null },
    currency: ctx.gym.currency,
  });

  return {
    today,
    months: rows.map((r, i) => ({ f: r.f, active: r.active, joined: r.joined, left: r.left, revenueMinor: revenue[i], perMemberMinor: perMember[i], renewal: renewal[i] })),
    kpis: {
      active: { now: last.active, before: prev.active },
      revenue: { now: revenue.at(-1) ?? 0, before: revenueBefore, lastMonthFull: revenue.at(-2) ?? 0 },
      // This month so far against last month up to the same day.
      perMember: { now: last.active > 0 ? Math.round((revenue.at(-1) ?? 0) / last.active) : 0, before: activeBefore > 0 ? Math.round(revenueBefore / activeBefore) : 0 },
      renewal: { now: renewal.at(-1) ?? null, before: renewal.at(-2) ?? null, renewed: last.renewed, ended: last.ended },
      left: { now: last.left, before: sameDays?.left ?? 0 },
      joined: { now: last.joined, before: sameDays?.joined ?? 0 },
      visits: { now: visits.now.perWeek, before: visits.before.perWeek },
      enquiries: { now: enqNow.joinedPct, before: enqBefore.joinedPct, joined: enqNow.funnel[3].n, total: enqNow.total },
    },
    insights,
    leaving: leaving.counts,
  };
}
