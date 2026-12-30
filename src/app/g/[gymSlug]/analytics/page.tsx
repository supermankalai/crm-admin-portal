import { LineChart } from "@/components/charts/line-chart";
import { change, InsightList, KpiGrid, type Kpi } from "@/components/analytics/parts";
import { openAnalytics, type AnalyticsSearch } from "@/components/analytics/analytics-page";
import { Panel } from "@/components/panel";
import { monthName } from "@/domain/desk";
import { formatMoneyWhole } from "@/domain/money";
import { RENEW_GRACE_DAYS } from "@/domain/analytics";
import { overviewAnalytics } from "@/server/services/analytics/overview";

export default async function AnalyticsOverview({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<AnalyticsSearch> }) {
  const page = await openAnalytics(params, searchParams, "analytics", "Analytics");
  if (!page.ok) return page.node;
  const { ctx, base, header } = page;
  const r = await overviewAnalytics(ctx);
  const money = (v: number) => formatMoneyWhole(v, ctx.gym.currency);
  const k = r.kpis;
  const lastName = monthName(r.months.at(-2)!.f);
  const pts = (d: number) => `${Math.round(d)} pts`;
  const series = <T,>(pick: (m: (typeof r.months)[number]) => T) => r.months.map(pick);

  const kpis: Kpi[] = [
    { label: "Active members", value: k.active.now.toLocaleString("en-IN"), change: change(k.active.now, k.active.before), note: `${k.active.before} at the end of ${lastName}`, series: series((m) => m.active) },
    {
      label: "Revenue this month",
      value: money(k.revenue.now),
      change: change(k.revenue.now, k.revenue.before, { percent: true }),
      note: `Against ${money(k.revenue.before)} on the same days of ${lastName}`,
      series: series((m) => m.revenueMinor),
    },
    { label: "Revenue per member", value: money(k.perMember.now), change: change(k.perMember.now, k.perMember.before, { percent: true }), note: `${money(k.perMember.before)} by this day of ${lastName}`, series: series((m) => m.perMemberMinor) },
    {
      label: "Renewal rate",
      value: k.renewal.now === null ? "No data" : `${k.renewal.now}%`,
      change: change(k.renewal.now, k.renewal.before, { format: pts }),
      note: k.renewal.ended ? `${k.renewal.renewed} of ${k.renewal.ended} ending memberships renewed within ${RENEW_GRACE_DAYS} days` : "No ending this month is settled yet",
      series: series((m) => m.renewal),
    },
    { label: "Members who left", value: String(k.left.now), change: change(k.left.now, k.left.before, { goodWhenUp: false }), note: `${k.left.before} by this day of ${lastName}`, series: series((m) => m.left) },
    { label: "New members", value: String(k.joined.now), change: change(k.joined.now, k.joined.before), note: `${k.joined.before} by this day of ${lastName}`, series: series((m) => m.joined) },
    { label: "Visits a week, per member", value: k.visits.now.toFixed(1), change: change(k.visits.now, k.visits.before), note: `${k.visits.before.toFixed(1)} in the 30 days before` },
    {
      label: "Enquiries that joined",
      value: k.enquiries.now === null ? "No enquiries" : `${k.enquiries.now}%`,
      change: change(k.enquiries.now, k.enquiries.before, { format: pts }),
      note: k.enquiries.total ? `${k.enquiries.joined} of ${k.enquiries.total} enquiries this month` : undefined,
    },
  ];

  return (
    <>
      {header({ title: "Analytics", description: "How the gym is doing this month, and what needs you.", period: false })}
      <div className="grid gap-6">
        <KpiGrid items={kpis} />
        <Panel title="What needs you this week">
          <InsightList items={r.insights} base={base} />
        </Panel>
        <Panel title="Active members, last 12 months" description="Members with a membership on the last day of each month; this month, today." body="chart">
          <LineChart data={r.months.map((m) => ({ label: monthName(m.f, true), value: m.active }))} valueLabel="active members" />
        </Panel>
      </div>
    </>
  );
}
