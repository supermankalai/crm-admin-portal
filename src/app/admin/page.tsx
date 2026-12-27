import { BarChart } from "@/components/charts/bar-chart";
import { FigureStrip } from "@/components/figure-strip";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { formatMoneyFigure } from "@/domain/money";
import { requirePlatformAdmin } from "@/server/platform/guard";
import { getPlatformStats } from "@/server/platform/services";
import { RunExpiryButton } from "./run-expiry-button";

const MONTH = new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" });

export default async function AdminOverviewPage() {
  const admin = await requirePlatformAdmin();
  const stats = await getPlatformStats(admin.id);
  const byStatus = stats.gymsByStatus;
  const totalGyms = Object.values(byStatus).reduce((a, b) => a + (b ?? 0), 0);

  return (
    <>
      <PageHeader
        title="Platform overview"
        description="Aggregated across all gyms. Individual gym data requires an explicit support session."
        actions={<RunExpiryButton />}
      />
      <FigureStrip
        items={[
          { label: "Monthly recurring revenue", value: formatMoneyFigure(stats.mrrMinor, "INR"), hint: "Active, paid-up subscriptions", lead: true },
          {
            label: "Gyms",
            value: totalGyms.toLocaleString("en-IN"),
            hint: `${byStatus.ACTIVE ?? 0} active, ${byStatus.TRIAL ?? 0} trial, ${byStatus.SUSPENDED ?? 0} suspended, ${byStatus.CANCELLED ?? 0} cancelled`,
          },
          { label: "Trials ending in 7 days", value: stats.trialsEndingSoon.toLocaleString("en-IN"), hint: "Follow up to convert" },
          { label: "Members on the platform", value: stats.totalMembers.toLocaleString("en-IN"), hint: `${stats.activeMemberships.toLocaleString("en-IN")} active memberships` },
          { label: "Check-ins, last 30 days", value: stats.checkInsLast30Days.toLocaleString("en-IN") },
        ]}
      />
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel title="Gym sign-ups" description="New gyms per month, last 12 months" body="chart" className="lg:col-span-2">
          <BarChart valueLabel="sign-ups" data={stats.signupsByMonth.map((m) => ({ label: MONTH.format(new Date(`${m.month}-01T00:00:00Z`)), value: m.count }))} />
        </Panel>
        <Panel title="Gyms by plan" description="Current subscriptions" body="chart">
          <BarChart layout="vertical" valueLabel="gyms" height={200} data={stats.gymsByPlan.map((p) => ({ label: p.name, value: p.count }))} />
        </Panel>
      </div>
    </>
  );
}
