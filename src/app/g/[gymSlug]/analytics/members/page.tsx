import { BarList, change, KpiGrid } from "@/components/analytics/parts";
import { openAnalytics, type AnalyticsSearch } from "@/components/analytics/analytics-page";
import { RetentionReport } from "@/components/analytics/report-sections";
import { Panel } from "@/components/panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { monthName } from "@/domain/desk";
import { formatMoneyWhole } from "@/domain/money";
import { RENEW_GRACE_DAYS } from "@/domain/analytics";
import { cn } from "@/lib/utils";
import { membersAnalytics } from "@/server/services/analytics/members";

/** Blue ramp for "who stays": darker means more of the joining month stayed. Text flips to white on the two darkest steps. */
function stayCell(p: number | null): { bg: string; fg: string } {
  if (p === null) return { bg: "var(--muted)", fg: "var(--muted-foreground)" };
  if (p >= 90) return { bg: "#1b64be", fg: "#fff" };
  if (p >= 80) return { bg: "#3a83d6", fg: "#fff" };
  if (p >= 70) return { bg: "#84b9f3", fg: "#101828" };
  if (p >= 60) return { bg: "#a9cff8", fg: "#101828" };
  return { bg: "#d6e8fd", fg: "#101828" };
}

export default async function AnalyticsMembers({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<AnalyticsSearch> }) {
  const page = await openAnalytics(params, searchParams, "analytics/members", "Members");
  if (!page.ok) return page.node;
  const { ctx, header } = page;
  const r = await membersAnalytics(ctx);
  const money = (v: number) => formatMoneyWhole(v, ctx.gym.currency);
  const n = r.now;
  const lastName = monthName(r.months.at(-2)!.f);
  const year = { from: r.months[0].f, to: r.today };
  const signed = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : "0");

  return (
    <>
      {header({
        title: "Members",
        description: "Who joins, who leaves and how long people stay. Last 12 months.",
        period: false,
        exports: [{ label: "Export retention", href: `/api/g/${ctx.gym.slug}/reports/retention?from=${year.from}&to=${year.to}` }],
      })}
      <div className="grid gap-6">
        <KpiGrid
          columns={3}
          items={[
            { label: "Joined this month", value: String(n.joined), change: change(n.joined, n.joinedBefore), note: `${n.joinedBefore} in ${lastName}` },
            { label: "Left this month", value: String(n.left), change: change(n.left, n.leftBefore, { goodWhenUp: false }), note: `Did not renew; ${n.leftBefore} in ${lastName}` },
            { label: "Net change", value: signed(n.net), note: `${n.active} active now` },
            { label: "Average stay", value: n.averageStay === null ? "No data" : `${n.averageStay} months`, note: n.leftCount ? `From joining to leaving, of ${n.leftCount} members who left` : "Nobody has left yet" },
            {
              label: "Worth of a member",
              value: n.worthMinor === null ? "No data" : money(n.worthMinor),
              note: n.averageStay === null ? "Needs members who have left" : `${money(n.arpmMinor)} a month × ${n.averageStay} months`,
            },
            { label: "Renewal rate", value: n.renewal === null ? "No data" : `${n.renewal}%`, change: change(n.renewal, n.renewalBefore, { format: (d) => `${d} pts` }), note: n.renewalBefore === null ? undefined : `${n.renewalBefore}% in ${lastName}` },
          ]}
        />

        <Panel title="Joined and left, each month" description={`Left: a membership ended that month and the member has not renewed. Renewal rate: memberships renewed within ${RENEW_GRACE_DAYS} days of ending; endings from the last ${RENEW_GRACE_DAYS} days count once they renew or the days pass.`} body="flush">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Joined</TableHead>
                <TableHead className="text-right">Left</TableHead>
                <TableHead className="text-right">Net</TableHead>
                <TableHead className="text-right">Active at month end</TableHead>
                <TableHead className="text-right">Renewal rate</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...r.months].reverse().map((m) => {
                const net = m.joined - m.left;
                return (
                  <TableRow key={m.f}>
                    <TableCell>
                      {monthName(m.f)} {m.f.slice(0, 4)}
                      {m.partial && <span className="ml-2 text-xs text-muted-foreground">so far</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{m.joined}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.left}</TableCell>
                    <TableCell className={cn("text-right tabular-nums font-semibold", net > 0 ? "text-[var(--good-text)]" : net < 0 ? "text-[var(--bad-text)]" : "")}>{signed(net)}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.active}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.ended ? `${Math.round((m.renewed / m.ended) * 100)}%` : "—"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Panel>

        <Panel title="Who stays" description="Each row is the people who joined that month: the share still with you after each month. Darker means more of them stayed." body="flush">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] border-separate border-spacing-1 px-4 pb-4 text-sm">
              <thead>
                <tr>
                  <th scope="col" className="px-2 py-1 text-left text-xs font-medium text-muted-foreground">
                    Joined in
                  </th>
                  {[1, 2, 3, 4, 5, 6].map((k) => (
                    <th key={k} scope="col" className="px-2 py-1 text-center text-xs font-medium text-muted-foreground">
                      After {k} {k === 1 ? "month" : "months"}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.cohorts.map((c) => (
                  <tr key={c.month}>
                    <th scope="row" className="px-2 py-1 text-left font-semibold">
                      {monthName(c.month)} <span className="font-normal text-muted-foreground">({c.joined})</span>
                    </th>
                    {c.stayed.map((p, i) => {
                      const s = stayCell(c.joined ? p : null);
                      return (
                        <td key={i} className="rounded-md px-2 py-2 text-center font-semibold tabular-nums" style={{ background: s.bg, color: s.fg }}>
                          {c.joined && p !== null ? `${p}%` : ""}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="Age" description={`Of the ${r.activeNow} active members.`}>
            <BarList rows={r.ages.map((a) => ({ key: a.band, label: a.band, value: a.n }))} muted={(k) => k === "Not given"} />
          </Panel>
          <Panel title="Gender" description={`Of the ${r.activeNow} active members.`}>
            <BarList rows={r.genders.map((g) => ({ key: g.gender, label: g.gender, value: g.n }))} muted={(k) => k === "Not given"} />
          </Panel>
        </div>

        <Panel title="Plans" description={`Members on each plan today, and how many of its memberships that ended in the last 12 months were renewed within ${RENEW_GRACE_DAYS} days.`} body="flush">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Plan</TableHead>
                <TableHead className="text-right">Members</TableHead>
                <TableHead className="text-right">Share of members</TableHead>
                <TableHead className="text-right">Renewal rate</TableHead>
                <TableHead className="text-right">Price a month</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.plans.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>{p.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.members}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.share === null ? "—" : `${p.share}%`}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.renewal === null ? "—" : `${p.renewal}% of ${p.ended}`}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.perMonthMinor === null ? "—" : money(p.perMonthMinor)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>

        <section className="grid gap-4">
          <h2 className="type-section">Retention, month by month</h2>
          <RetentionReport ctx={ctx} range={year} />
        </section>
      </div>
    </>
  );
}
