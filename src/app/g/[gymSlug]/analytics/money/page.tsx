import Link from "next/link";
import { change, KpiGrid } from "@/components/analytics/parts";
import { openAnalytics, type AnalyticsSearch } from "@/components/analytics/analytics-page";
import { RevenueReport } from "@/components/analytics/report-sections";
import { Panel } from "@/components/panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoneyWhole } from "@/domain/money";
import { gymBase } from "@/lib/gym-url";
import { cn } from "@/lib/utils";
import { moneyAnalytics } from "@/server/services/analytics/money";

export default async function AnalyticsMoney({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<AnalyticsSearch> }) {
  const page = await openAnalytics(params, searchParams, "analytics/money", "Money");
  if (!page.ok) return page.node;
  const { ctx, range, header } = page;
  const r = await moneyAnalytics(ctx, range);
  const money = (v: number) => formatMoneyWhole(v, ctx.gym.currency);
  const signed = (v: number) => `${v >= 0 ? "+" : "−"}${money(Math.abs(v))}`;
  const gym = gymBase(ctx.gym.slug);
  const rn = r.renewals;

  return (
    <>
      {header({ title: "Money", exports: [{ label: "Export payments", kind: "revenue" }] })}
      <div className="grid gap-6">
        <KpiGrid
          columns={3}
          items={[
            { label: "Revenue", value: money(r.netMinor), change: change(r.netMinor, r.netBeforeMinor, { percent: true }), note: `${money(r.netBeforeMinor)} in the ${r.days} days before. Payments less refunds.` },
            { label: "Revenue per member", value: r.perMemberMinor === null ? "No members" : money(r.perMemberMinor), note: `${r.activeMembers} active members on the last day` },
            { label: "Paid on time", value: r.onTime.pct === null ? "No data" : `${r.onTime.pct}%`, note: r.onTime.due ? `Of ${r.onTime.due} invoices due in this period, paid in full by their due date` : "No invoices fell due in this period" },
            { label: "Still to collect", value: money(r.dues.pendingMinor), note: r.dues.members ? `From ${r.dues.members} ${r.dues.members === 1 ? "member" : "members"}; ${money(r.dues.overdueMinor)} overdue` : "Nobody owes anything" },
            { label: "Discounts given", value: money(r.discounts.minor), note: r.discounts.sales ? `On ${r.discounts.sales} ${r.discounts.sales === 1 ? "sale" : "sales"}${r.discounts.pct !== null ? `, ${r.discounts.pct}% of the full price` : ""}` : "No discounts in this period" },
            { label: "Refunds", value: money(r.refunds.minor), note: r.refunds.count ? `${r.refunds.count} ${r.refunds.count === 1 ? "refund" : "refunds"}` : "No refunds in this period" },
          ]}
        />
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel
            title="Renewals coming up"
            description={
              rn.count
                ? `${rn.count} ${rn.count === 1 ? "membership ends" : "memberships end"} in the next 30 days without a renewal, worth ${money(rn.worthMinor)} at today's plan prices${rn.expectedMinor !== null ? `. At your ${rn.renewalRate}% renewal rate, expect about ${money(rn.expectedMinor)}.` : "."}`
                : "No membership ends in the next 30 days without a renewal."
            }
            body="flush"
            action={
              <Link href={`${gym}/members?status=ending`} className="text-sm font-semibold text-[var(--brand)] hover:underline">
                Open the renewal list
              </Link>
            }
          >
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Ending</TableHead>
                  <TableHead className="text-right">Memberships</TableHead>
                  <TableHead className="text-right">Worth</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rn.windows.map((w) => (
                  <TableRow key={w.label}>
                    <TableCell>{w.label}</TableCell>
                    <TableCell className="text-right tabular-nums">{w.count}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(w.worthMinor)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>
          <Panel title="By what was sold" description={`Against the ${r.days} days before.`} body="flush">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Sold</TableHead>
                  <TableHead className="text-right">Revenue</TableHead>
                  <TableHead className="text-right">Change</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.byKind.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="text-muted-foreground">
                      No money received in either period.
                    </TableCell>
                  </TableRow>
                ) : (
                  r.byKind.map((k) => {
                    const d = k.nowMinor - k.beforeMinor;
                    return (
                      <TableRow key={k.key}>
                        <TableCell>{k.label}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(k.nowMinor)}</TableCell>
                        <TableCell className={cn("text-right tabular-nums", d > 0 ? "text-[var(--good-text)]" : d < 0 ? "text-[var(--bad-text)]" : "text-muted-foreground")}>{d === 0 ? "No change" : signed(d)}</TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </Panel>
        </div>
        <RevenueReport ctx={ctx} range={range} />
      </div>
    </>
  );
}
