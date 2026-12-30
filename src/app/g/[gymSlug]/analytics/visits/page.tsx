import { BarList, change, KpiGrid } from "@/components/analytics/parts";
import { openAnalytics, type AnalyticsSearch } from "@/components/analytics/analytics-page";
import { AttendanceReport } from "@/components/analytics/report-sections";
import { Panel } from "@/components/panel";
import { visitsAnalytics } from "@/server/services/analytics/visits";

export default async function AnalyticsVisits({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<AnalyticsSearch> }) {
  const page = await openAnalytics(params, searchParams, "analytics/visits", "Visits");
  if (!page.ok) return page.node;
  const { ctx, range, header } = page;
  const r = await visitsAnalytics(ctx, range);
  const n = r.now;

  return (
    <>
      {header({ title: "Visits", exports: [{ label: "Export check-ins", kind: "attendance" }] })}
      <div className="grid gap-6">
        <KpiGrid
          items={[
            { label: "Check-ins", value: n.visits.toLocaleString("en-IN"), change: change(n.visits, r.before.visits, { percent: true }), note: `${r.before.visits.toLocaleString("en-IN")} in the ${r.days} days before` },
            { label: "Members who came", value: `${n.came} of ${n.members}`, note: n.members ? `${Math.round((n.came / n.members) * 100)}% came at least once` : "No members with a membership in use" },
            { label: "Visits a week, per member", value: n.perWeek.toFixed(1), change: change(n.perWeek, r.before.perWeek), note: `${r.before.perWeek.toFixed(1)} in the ${r.days} days before` },
            { label: "Came less than once a week", value: String(n.rare), change: change(n.rare, r.before.rare, { goodWhenUp: false }), note: "Including members who did not come" },
          ]}
        />
        <Panel title="How often members came" description={`Members with a membership in use on the last day, by their visits a week over these ${r.days} days. The grey rows are the members most likely to stop.`}>
          <BarList
            rows={n.buckets.map((b) => ({ key: b.key, label: b.label, value: b.n, hint: b.share === null ? undefined : `${b.share}%` }))}
            muted={(k) => k === "none" || k === "under1"}
          />
        </Panel>
        <AttendanceReport ctx={ctx} range={range} />
      </div>
    </>
  );
}
