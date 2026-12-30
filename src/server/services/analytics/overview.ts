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
import { firstOfMonth } from "./shared";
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

  const [revenue, sameDaysLast, visits, leaving, enqNow, enqBefore, sources, classes, renewals] = await Promise.all([
    loadMonthlyRevenue(ctx, months),
    // Last month's revenue over the same days as this month so far.
    inTenant(ctx, (tx) =>
      tx.$queryRawUnsafe<{ net: bigint | null }[]>(
        `SELECT (COALESCE((SELECT sum(p."amountMinor") FROM "Payment" p WHERE p."deletedAt" IS NULL AND p.status <> 'VOID' AND NOT p."isTest" AND p."receivedAt" >= $1 AND p."receivedAt" < $2), 0)
               - COALESCE((SELECT sum(r."amountMinor") FROM "Refund" r JOIN "Payment" p ON p.id = r."paymentId" WHERE NOT p."isTest" AND r."refundedAt" >= $1 AND r."refundedAt" < $2), 0))::bigint AS net`,
        dayBounds(lastMonth, tz).start,
        dayBounds(addDays(lastMonth, Math.min(span, diffDays(lastMonth, thisMonth) - 1)), tz).end
      )
    ),
    visitsTrend(ctx, today),
    listLeaving(ctx),
    enquiriesAnalytics(ctx, { from: thisMonth, to: today }),
    enquiriesAnalytics(ctx, { from: lastMonth, to: addDays(thisMonth, -1) }),
    enquiriesAnalytics(ctx, { from: addDays(today, -89), to: today }),
    classReport(ctx, { from: addDays(today, -29), to: today }),
    renewalsAhead(ctx, today),
  ]);

  const last = rows.at(-1)!;
  const prev = rows.at(-2)!;
  const perMember = revenue.map((r, i) => (rows[i].active > 0 ? Math.round(r / rows[i].active) : 0));
  const renewal = rows.map((r) => sharePct(r.renewed, r.ended));
  const revenueBefore = Number(sameDaysLast[0]?.net ?? 0);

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
      perMember: { now: perMember.at(-1) ?? 0, before: perMember.at(-2) ?? 0 },
      renewal: { now: renewal.at(-1) ?? null, before: renewal.at(-2) ?? null, renewed: last.renewed, ended: last.ended },
      left: { now: last.left, before: prev.left },
      joined: { now: last.joined, before: prev.joined },
      visits: { now: visits.now.perWeek, before: visits.before.perWeek },
      enquiries: { now: enqNow.joinedPct, before: enqBefore.joinedPct, joined: enqNow.funnel[3].n, total: enqNow.total },
    },
    insights,
    leaving: leaving.counts,
  };
}
