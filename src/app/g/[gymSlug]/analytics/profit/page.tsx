import type { Metadata } from "next";
import Link from "next/link";
import { AccessDenied } from "@/components/access-denied";
import { change, KpiGrid } from "@/components/analytics/parts";
import { BarChart } from "@/components/charts/bar-chart";
import { ShareBar } from "@/components/charts/share-bar";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UpgradeNotice } from "@/components/upgrade-notice";
import { addMonths, EXPENSE_METHOD_LABELS, isMonthString, monthLabel, monthName } from "@/domain/expenses";
import { featureMessage } from "@/domain/plan-limits";
import { formatMoneyWhole } from "@/domain/money";
import { gymBase } from "@/lib/gym-url";
import { cn } from "@/lib/utils";
import { hasFeature, planLimitsOf } from "@/server/plan/limits";
import { profitReport } from "@/server/services/expenses/profit";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { MonthNav } from "../../expenses/expenses-shared";

export const metadata: Metadata = { title: "Profit" };

/** Analytics › Profit: money collected minus money spent, for one month, with the year behind it. */
export default async function ProfitPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<{ month?: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "expenses.manage") || !hasPermission(ctx, "dashboard.financials")) return <AccessDenied what="profit" />;
  if (!hasFeature(ctx, "reports")) {
    return (
      <>
        <PageHeader title="Profit" />
        <UpgradeNotice message={featureMessage(planLimitsOf(ctx), "reports")} canManageBilling={hasPermission(ctx, "billing.manage")} />
      </>
    );
  }
  const sp = await searchParams;
  const r = await profitReport(ctx, sp.month && isMonthString(sp.month) ? sp.month : undefined);
  const base = gymBase(ctx.gym.slug);
  const page = `${base}/analytics/profit`;
  const href = (m: string) => (m === r.current ? page : `${page}?month=${m}`);
  const money = (m: number) => formatMoneyWhole(m, r.currency);
  const signed = (m: number) => `${m < 0 ? "−" : ""}${money(Math.abs(m))}`;
  const f = r.figures;
  const p = r.previous;
  const name = monthName(r.month);
  const before = monthName(addMonths(r.month, -1));
  const loss = f.profitMinor < 0;
  const nothing = f.collectedMinor === 0 && f.spentMinor === 0;

  return (
    <>
      <PageHeader
        title="Profit"
        description={r.isCurrentMonth ? `${monthLabel(r.month)} so far. Profit is money collected (payments less refunds) minus approved expenses.` : `Profit is money collected (payments less refunds) minus approved expenses.`}
        toolbar={<MonthNav month={r.month} prev={addMonths(r.month, -1)} next={r.isCurrentMonth ? null : addMonths(r.month, 1)} href={href} />}
      />

      <div className="grid gap-6">
        <section className="animate-rise-in rounded-[22px] border bg-card px-6 py-6 shadow-card sm:px-8">
          <p className="type-label text-muted-foreground">{loss ? `${name} loss` : `${name} profit`}</p>
          <p className={cn("type-fig mt-3 text-[3rem] leading-none", loss && "text-bad-text")}>{signed(f.profitMinor)}</p>
          <p className="mt-3 text-sm text-muted-foreground">
            {nothing
              ? "Nothing collected or spent yet."
              : `${money(f.collectedMinor)} collected − ${money(f.spentMinor)} spent${f.bigMinor ? ` (${money(f.bigMinor)} of it big purchases)` : ""}. ${p.profitMinor === f.profitMinor ? `Same as ${before}.` : `${before}: ${signed(p.profitMinor)}.`}`}
          </p>
          {r.pending.count > 0 && (
            <p className="mt-2 text-sm">
              <Link href={`${base}/expenses?status=PENDING`} className="underline underline-offset-2">
                {r.pending.count} {r.pending.count === 1 ? "expense" : "expenses"} ({money(r.pending.amountMinor)}) waiting for approval
              </Link>{" "}
              <span className="text-muted-foreground">aren&apos;t counted yet.</span>
            </p>
          )}
        </section>

        <KpiGrid
          items={[
            { label: "Collected", value: money(f.collectedMinor), change: change(f.collectedMinor, p.collectedMinor, { percent: true }), note: `${before}: ${money(p.collectedMinor)}` },
            { label: "Running costs", value: money(f.runningMinor), change: change(f.runningMinor, p.runningMinor, { percent: true, goodWhenUp: false }), note: r.budget.totalMinor ? `${money(r.budget.spentMinor)} of ${money(r.budget.totalMinor)} budgeted` : `${before}: ${money(p.runningMinor)}` },
            { label: "Cost per member", value: r.costPerMemberMinor === null ? "No members" : money(r.costPerMemberMinor), note: `Running costs shared by ${r.activeMembers} active ${r.activeMembers === 1 ? "member" : "members"}` },
            {
              label: "Break-even",
              value: r.breakEvenMembers === null ? "—" : `${r.breakEvenMembers} members`,
              note: r.breakEvenMembers === null ? "Needs money collected and active members" : r.breakEvenMembers <= r.activeMembers ? `You have ${r.activeMembers}: ${r.activeMembers - r.breakEvenMembers} above what covers running costs` : `You have ${r.activeMembers}: ${r.breakEvenMembers - r.activeMembers} short of covering running costs`,
            },
          ]}
        />

        <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Panel title="Profit, month by month" description="Bars below the line are months you spent more than you collected." body="chart">
            <BarChart data={r.series.map((s) => ({ label: monthName(s.month).slice(0, 3), value: s.profitMinor }))} valueLabel="Profit" format={{ kind: "currency", currency: r.currency }} height={260} />
          </Panel>
          <Panel title={`Where each ₹100 went in ${name}`} description={f.collectedMinor > 0 ? "Of the money collected, by category." : undefined}>
            {r.per100.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing collected this month yet.</p>
            ) : (
              <ShareBar items={r.per100.map((x) => ({ key: x.label, label: x.label, value: x.rupees, display: `₹${x.rupees}` }))} emptyText="Nothing collected" legendColumns={1} />
            )}
            {f.spentMinor > f.collectedMinor && f.collectedMinor > 0 && <p className="mt-4 text-sm text-bad-text">Spending was more than what was collected.</p>}
          </Panel>
        </div>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Panel title="By category" description={`${name} against ${before}. Budgets are for running costs.`} body="flush">
            {r.categories.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-muted-foreground sm:px-6">No expenses in these two months.</p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Category</TableHead>
                      <TableHead className="text-right">{name}</TableHead>
                      <TableHead className="text-right">{before}</TableHead>
                      <TableHead className="text-right">Budget used</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {r.categories.map((c) => (
                      <TableRow key={c.id}>
                        <TableCell>
                          <Link href={`${base}/expenses?category=${c.id}${r.isCurrentMonth ? "" : `&month=${r.month}`}`} className="font-medium hover:underline">
                            {c.name}
                          </Link>
                          {c.countsAs === "BIG_PURCHASE" && <span className="block text-xs text-muted-foreground">Big purchase, shown apart</span>}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{money(c.nowMinor)}</TableCell>
                        <TableCell className="text-right text-muted-foreground tabular-nums">{money(c.beforeMinor)}</TableCell>
                        <TableCell className={cn("text-right tabular-nums", c.budgetPercent !== null && c.budgetPercent >= 100 ? "text-bad-text" : c.budgetPercent !== null && c.budgetPercent >= 80 ? "text-warn-text" : undefined)}>
                          {c.budgetPercent === null ? <span className="text-muted-foreground">—</span> : `${c.budgetPercent}% of ${money(c.budgetMinor ?? 0)}`}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Panel>

          <div className="grid content-start gap-6">
            <Panel title="Went up the most">
              {r.biggestRises.length === 0 ? (
                <p className="text-sm text-muted-foreground">No category cost more than in {before}.</p>
              ) : (
                <ul className="grid gap-2 text-sm">
                  {r.biggestRises.map((x) => (
                    <li key={x.name} className="flex justify-between gap-3">
                      <span>{x.name}</span>
                      <span className="font-medium tabular-nums">+{money(x.changeMinor)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title="Paid the most">
              {r.topVendors.length === 0 ? (
                <p className="text-sm text-muted-foreground">No expenses with a vendor this month.</p>
              ) : (
                <ul className="grid gap-2 text-sm">
                  {r.topVendors.map((x) => (
                    <li key={x.name} className="flex justify-between gap-3">
                      <span className="truncate">{x.name}</span>
                      <span className="font-medium tabular-nums">{money(x.amountMinor)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title="How it was paid">
              {r.byMethod.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing spent this month.</p>
              ) : (
                <ul className="grid gap-2 text-sm">
                  {r.byMethod.map((x) => (
                    <li key={x.method} className="flex justify-between gap-3">
                      <span>{EXPENSE_METHOD_LABELS[x.method]}</span>
                      <span className="font-medium tabular-nums">{money(x.amountMinor)}</span>
                    </li>
                  ))}
                  {r.gstMinor > 0 && (
                    <li className="flex justify-between gap-3 border-t pt-2 text-muted-foreground">
                      <span>GST on bills (for your accountant)</span>
                      <span className="tabular-nums">{money(r.gstMinor)}</span>
                    </li>
                  )}
                </ul>
              )}
            </Panel>
          </div>
        </div>

        <Panel title="The last 12 months" body="flush">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Month</TableHead>
                  <TableHead className="text-right">Collected</TableHead>
                  <TableHead className="text-right">Running costs</TableHead>
                  <TableHead className="text-right">Big purchases</TableHead>
                  <TableHead className="text-right">Profit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...r.series].reverse().map((s) => (
                  <TableRow key={s.month} className={s.month === r.month ? "bg-muted/50" : undefined}>
                    <TableCell>
                      <Link href={href(s.month)} className="font-medium hover:underline" aria-current={s.month === r.month ? "page" : undefined}>
                        {monthLabel(s.month)}
                      </Link>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{money(s.collectedMinor)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(s.runningMinor)}</TableCell>
                    <TableCell className="text-right text-muted-foreground tabular-nums">{s.bigMinor ? money(s.bigMinor) : "—"}</TableCell>
                    <TableCell className={cn("text-right font-medium tabular-nums", s.profitMinor < 0 && "text-bad-text")}>{signed(s.profitMinor)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Panel>
      </div>
    </>
  );
}
