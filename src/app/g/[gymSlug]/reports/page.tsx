import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import { Download } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { BarChart } from "@/components/charts/bar-chart";
import { Heatmap } from "@/components/charts/heatmap";
import { LineChart } from "@/components/charts/line-chart";
import { EmptyState } from "@/components/empty-state";
import { FigureStrip } from "@/components/figure-strip";
import { PageHeader } from "@/components/layout/page-header";
import { LinkTabs } from "@/components/link-tabs";
import { UpgradeNotice } from "@/components/upgrade-notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney, formatMoneyFigure } from "@/domain/money";
import type { ReactNode } from "react";
import { featureMessage } from "@/domain/plan-limits";
import { activeHourSpan, busiestSlot, hourLabel, REPORT_KINDS, REPORT_LABELS, resolveRange, type DateRange, type ReportKind } from "@/domain/reports";
import { ALL_PAYMENT_METHOD_LABELS } from "@/lib/validation/payments";
import { cn } from "@/lib/utils";
import { hasFeature, planLimitsOf } from "@/server/plan/limits";
import { todayFor } from "@/server/services/members/shared";
import { attendanceReport, classReport, describeRange, rangePresets, retentionReport, revenueReport } from "@/server/services/reports";
import { trainerReport } from "@/server/services/pt/report";
import { hasPermission, requireGymAccess, type TenantContext } from "@/server/tenant";

export const metadata: Metadata = { title: "Reports" };

type Search = { tab?: string; range?: string; from?: string; to?: string };

/** One report block: a title and line, then a chart or a table (flush: the table runs edge to edge). */
function Panel({ title, description, children, flush }: { title?: string; description?: ReactNode; children: ReactNode; flush?: boolean }) {
  return (
    <section className="min-w-0 overflow-hidden rounded-[22px] border bg-card shadow-card">
      {title && (
        <div className={cn("px-5 pt-5 sm:px-6", flush && "pb-3")}>
          <h2 className="type-section">{title}</h2>
          {description && <p className="mt-1 text-[13px] text-muted-foreground">{description}</p>}
        </div>
      )}
      <div className={cn(flush ? "[&_tr>*:first-child]:pl-5 [&_tr>*:last-child]:pr-5 sm:[&_tr>*:first-child]:pl-6 sm:[&_tr>*:last-child]:pr-6" : "px-3 pt-4 pb-5 sm:px-4")}>{children}</div>
    </section>
  );
}

const pctText = (v: number | null) => (v === null ? "No data" : `${v}%`);

export default async function ReportsPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<Search> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "reports.view")) return <AccessDenied what="reports" />;
  const sp = await searchParams;
  const base = `${gymBase(ctx.gym.slug)}/reports`;

  if (!hasFeature(ctx, "reports")) {
    return (
      <>
        <PageHeader title="Reports" description="Revenue, attendance, retention and class popularity." />
        <UpgradeNotice message={featureMessage(planLimitsOf(ctx), "reports")} canManageBilling={hasPermission(ctx, "billing.manage")} />
      </>
    );
  }

  const tab: ReportKind = (REPORT_KINDS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as ReportKind) : "revenue";
  const range = resolveRange(sp.from, sp.to, todayFor(ctx));
  const qs = (t: ReportKind, r: DateRange = range) => `${base}?tab=${t}&from=${r.from}&to=${r.to}`;
  const canExport = hasPermission(ctx, "reports.export");
  const exportAllowed = canExport && hasFeature(ctx, "csvExport");
  const presets = rangePresets(ctx);
  const activePreset = sp.range === "custom" ? "custom" : (presets.find((p) => p.from === range.from && p.to === range.to)?.label ?? "custom");

  return (
    <>
      <PageHeader
        title="Reports"
        description={`${describeRange(range)}, times in ${ctx.gym.timezone}`}
        actions={
          canExport &&
          (exportAllowed ? (
            <Button asChild variant="outline">
              <a href={`/api/g/${ctx.gym.slug}/reports/${tab}?from=${range.from}&to=${range.to}`} download>
                <Download aria-hidden /> Export CSV
              </a>
            </Button>
          ) : (
            <Button variant="outline" disabled title={featureMessage(planLimitsOf(ctx), "csvExport")}>
              <Download aria-hidden /> Export CSV
            </Button>
          ))
        }
      />
      {canExport && !exportAllowed && (
        <div className="mb-4">
          <UpgradeNotice message={featureMessage(planLimitsOf(ctx), "csvExport")} canManageBilling={hasPermission(ctx, "billing.manage")} />
        </div>
      )}

      <div className="mb-6 grid gap-3">
        <Segmented
          label="Period"
          className="min-w-0 shrink"
          items={[...presets.map((p) => ({ key: p.label, label: p.label, href: qs(tab, p) })), { key: "custom", label: "Custom", href: `${qs(tab)}&range=custom` }]}
          active={activePreset}
        />
        {activePreset === "custom" && (
          <form className="flex flex-wrap items-end gap-3" action={base}>
            <input type="hidden" name="tab" value={tab} />
            <input type="hidden" name="range" value="custom" />
            <div className="grid gap-1.5">
              <Label htmlFor="report-from" className="text-xs">
                From
              </Label>
              <Input id="report-from" name="from" type="date" defaultValue={range.from} max={range.to} className="w-40" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="report-to" className="text-xs">
                To
              </Label>
              <Input id="report-to" name="to" type="date" defaultValue={range.to} max={todayFor(ctx)} className="w-40" />
            </div>
            <Button type="submit" variant="secondary">
              Show
            </Button>
          </form>
        )}
      </div>

      <LinkTabs label="Reports" active={tab} tabs={REPORT_KINDS.map((k) => ({ key: k, label: REPORT_LABELS[k], href: qs(k) }))} />
      <div key={tab} className="mt-6 animate-page-in">
        {tab === "revenue" && <Revenue ctx={ctx} range={range} />}
        {tab === "attendance" && <Attendance ctx={ctx} range={range} />}
        {tab === "retention" && <Retention ctx={ctx} range={range} />}
        {tab === "classes" && <Classes ctx={ctx} range={range} />}
        {tab === "trainers" && <Trainers ctx={ctx} range={range} />}
      </div>
    </>
  );
}

async function Revenue({ ctx, range }: { ctx: TenantContext; range: DateRange }) {
  const r = await revenueReport(ctx, range);
  const money = (v: number) => formatMoney(v, ctx.gym.currency);
  const figure = (v: number) => formatMoneyFigure(v, ctx.gym.currency);
  return (
    <div className="grid grid-cols-1 gap-6">
      <FigureStrip
        items={[
          { label: "Net revenue", value: figure(r.totals.netMinor), hint: "Received minus refunds", lead: true },
          { label: "Received", value: figure(r.totals.receivedMinor), hint: `${r.totals.payments.toLocaleString("en-IN")} payments` },
          { label: "Refunded", value: figure(r.totals.refundsMinor) },
          { label: "Average payment", value: figure(r.totals.averageMinor) },
        ]}
      />
      <Panel title={`Net revenue by ${r.grain}`} description="Money received minus refunds given, by the date it happened.">
        <BarChart data={r.series.map((s) => ({ label: s.label, value: s.netMinor }))} valueLabel="net revenue" format={{ kind: "currency", currency: ctx.gym.currency }} height={260} />
      </Panel>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="By payment method" flush>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Method</TableHead>
                <TableHead className="text-right">Payments</TableHead>
                <TableHead className="text-right">Received</TableHead>
                <TableHead className="text-right">Refunded</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.byMethod.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground">
                    No payments in this period.
                  </TableCell>
                </TableRow>
              )}
              {r.byMethod.map((m) => (
                <TableRow key={m.method}>
                  <TableCell>{ALL_PAYMENT_METHOD_LABELS[m.method]}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.payments.toLocaleString("en-IN")}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(m.receivedMinor)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(m.refundsMinor)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
        <Panel title="By membership plan" flush>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Plan</TableHead>
                <TableHead className="text-right">Payments</TableHead>
                <TableHead className="text-right">Received</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.byPlan.length === 0 && (
                <TableRow>
                  <TableCell colSpan={3} className="text-center text-muted-foreground">
                    No payments in this period.
                  </TableCell>
                </TableRow>
              )}
              {r.byPlan.map((p) => (
                <TableRow key={p.plan}>
                  <TableCell>{p.plan}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.payments.toLocaleString("en-IN")}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(p.receivedMinor)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      </div>
    </div>
  );
}

async function Attendance({ ctx, range }: { ctx: TenantContext; range: DateRange }) {
  const r = await attendanceReport(ctx, range);
  const busiest = busiestSlot(r.grid);
  const span = activeHourSpan(r.grid);
  return (
    <div className="grid grid-cols-1 gap-6">
      <FigureStrip
        items={[
          { label: "Check-ins", value: r.totals.allowed.toLocaleString("en-IN"), hint: `${r.totals.perDay} per day on average`, lead: true },
          { label: "Members who visited", value: r.totals.members.toLocaleString("en-IN") },
          { label: "Busiest time", value: busiest ? `${busiest.day} ${hourLabel(busiest.hour)}` : "None yet", hint: busiest ? `${busiest.n} check-ins in that hour` : undefined },
          { label: "Turned away at the door", value: r.totals.denied.toLocaleString("en-IN"), hint: "Expired, frozen or no membership" },
        ]}
      />
      <Panel title="Check-ins by day and hour" description="Darker cells are busier. Use it to plan staffing and class times.">
        <div className="px-2">{r.totals.allowed === 0 ? <EmptyState title="No check-ins in this period" /> : <Heatmap grid={r.grid} firstHour={span.first} lastHour={span.last} />}</div>
      </Panel>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Average check-ins per weekday">
          <BarChart data={r.byWeekday.map((d) => ({ label: d.label, value: d.average }))} valueLabel="check-ins on average" height={220} />
        </Panel>
        <Panel title="By location" flush>
          <Table>
            <TableBody>
              {r.byLocation.map((l) => (
                <TableRow key={l.name}>
                  <TableCell>{l.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{l.n.toLocaleString("en-IN")}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      </div>
    </div>
  );
}

async function Retention({ ctx, range }: { ctx: TenantContext; range: DateRange }) {
  const r = await retentionReport(ctx, range);
  const pct = (v: number | null) => (v === null ? "None" : `${v}%`);
  return (
    <div className="grid grid-cols-1 gap-6">
      <FigureStrip
        items={[
          { label: "Average monthly retention", value: pctText(r.averageRetention), hint: "Members active at the start of a month who were still active at its end", lead: true },
          { label: "Average monthly churn", value: pctText(r.averageChurn), hint: "Members who lapsed during the month" },
          { label: "Active members now", value: (r.series.at(-1)?.activeAtEnd ?? 0).toLocaleString("en-IN") },
        ]}
      />
      <Panel title="Monthly retention rate" description={r.currentMonthPartial ? "Completed months only. The current month is in the table, to date." : "Months in the selected range."}>
          {(() => {
            const complete = r.series.filter((m) => !m.partial && m.retentionRate !== null);
            return complete.length === 0 ? (
              <EmptyState title="No completed months in this range" description="Pick a longer range to see the trend." />
            ) : (
              <LineChart data={complete.map((m) => ({ label: m.label, value: m.retentionRate! }))} valueLabel="% retained" />
            );
          })()}
      </Panel>
      <Panel flush>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Month</TableHead>
              <TableHead className="text-right">Active at start</TableHead>
              <TableHead className="text-right">Retained</TableHead>
              <TableHead className="text-right">Churned</TableHead>
              <TableHead className="text-right">New or returning</TableHead>
              <TableHead className="text-right">Active at end</TableHead>
              <TableHead className="text-right">Retention</TableHead>
              <TableHead className="text-right">Churn</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {r.series.map((m) => (
              <TableRow key={m.month}>
                <TableCell>{m.label}</TableCell>
                <TableCell className="text-right tabular-nums">{m.activeAtStart}</TableCell>
                <TableCell className="text-right tabular-nums">{m.retained}</TableCell>
                <TableCell className="text-right tabular-nums">{m.churned}</TableCell>
                <TableCell className="text-right tabular-nums">{m.gained}</TableCell>
                <TableCell className="text-right tabular-nums">{m.activeAtEnd}</TableCell>
                <TableCell className="text-right tabular-nums">{pct(m.retentionRate)}</TableCell>
                <TableCell className="text-right tabular-nums">{pct(m.churnRate)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
    </div>
  );
}

async function Classes({ ctx, range }: { ctx: TenantContext; range: DateRange }) {
  const rows = await classReport(ctx, range);
  if (rows.length === 0) return <EmptyState title="No classes in this period" description="Schedule classes to see how popular each one is." />;
  const pct = (v: number | null) => (v === null ? "None" : `${v}%`);
  return (
    <div className="grid grid-cols-1 gap-6">
      <Panel title="Bookings by class" description="Confirmed spots (booked, attended or no-show) in classes that went ahead.">
        <BarChart data={rows.map((c) => ({ label: c.name, value: c.booked }))} valueLabel="bookings" layout="vertical" height={Math.max(160, rows.length * 40)} />
      </Panel>
      <Panel flush>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Class</TableHead>
              <TableHead className="text-right">Sessions</TableHead>
              <TableHead className="w-48">Fill rate</TableHead>
              <TableHead className="text-right">Full</TableHead>
              <TableHead className="text-right">Waitlisted</TableHead>
              <TableHead className="text-right">Attendance</TableHead>
              <TableHead className="text-right">Cancelled</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <span className="flex items-center gap-2">
                    <span className="size-2.5 rounded-full" style={{ backgroundColor: c.color }} aria-hidden />
                    {c.name}
                  </span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{c.sessions}</TableCell>
                <TableCell>
                  <span className="flex items-center gap-2">
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                      <span className={cn("block h-full rounded-full bg-[var(--chart-1)]")} style={{ width: `${Math.min(100, c.fillRate ?? 0)}%` }} />
                    </span>
                    <span className="w-12 text-right tabular-nums">{pct(c.fillRate)}</span>
                  </span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{c.fullSessions}</TableCell>
                <TableCell className="text-right tabular-nums">{c.waitlisted}</TableCell>
                <TableCell className="text-right tabular-nums" title="Of bookings whose attendance was marked">
                  {pct(c.attendanceRate)}
                </TableCell>
                <TableCell className="text-right tabular-nums">{c.cancelled}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
    </div>
  );
}

async function Trainers({ ctx, range }: { ctx: TenantContext; range: DateRange }) {
  const r = await trainerReport(ctx, range);
  if (r.rows.length === 0) return <EmptyState title="No trainers" description="Invite staff with the Trainer role to see personal training here." />;
  const money = (v: number) => formatMoney(v, ctx.gym.currency);
  const pct = (v: number | null) => (v === null ? "None" : `${v}%`);
  const t = r.totals;
  return (
    <div className="grid grid-cols-1 gap-6">
      <FigureStrip
        items={[
          { label: "PT clients now", value: t.clients.toLocaleString("en-IN"), hint: "Open trainer assignments", lead: true },
          { label: "PT sessions done", value: t.completed.toLocaleString("en-IN"), hint: `${t.noShows} no-show${t.noShows === 1 ? "" : "s"}, ${t.cancelled} cancelled` },
          { label: "No-show rate", value: pctText(t.noShowRate), hint: "Of sessions that were due to happen" },
          { label: "PT package sales", value: formatMoneyFigure(t.packageRevenueMinor, ctx.gym.currency), hint: `${t.packagesSold} package${t.packagesSold === 1 ? "" : "s"} invoiced${t.anyTrainerPackages ? ` (${t.anyTrainerPackages} for any trainer)` : ""}` },
        ]}
      />
      <Panel title="PT sessions done by trainer" description="Personal training sessions marked done in this period.">
        <BarChart data={r.rows.map((x) => ({ label: x.name, value: x.completed }))} valueLabel="sessions done" layout="vertical" height={Math.max(160, r.rows.length * 40)} />
      </Panel>
      <Panel flush>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Trainer</TableHead>
                <TableHead className="text-right">Clients now</TableHead>
                <TableHead className="text-right">New</TableHead>
                <TableHead className="text-right">Ended</TableHead>
                <TableHead className="text-right">Done</TableHead>
                <TableHead className="text-right">No-shows</TableHead>
                <TableHead className="text-right">No-show rate</TableHead>
                <TableHead className="text-right">Cancelled</TableHead>
                <TableHead className="text-right">Packages</TableHead>
                <TableHead className="text-right">Package sales</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.rows.map((x) => (
                <TableRow key={x.id}>
                  <TableCell>
                    {x.name}
                    {!x.active && <span className="ml-2 text-xs text-muted-foreground">(left)</span>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{x.clients}</TableCell>
                  <TableCell className="text-right tabular-nums">{x.newClients}</TableCell>
                  <TableCell className="text-right tabular-nums">{x.endedClients}</TableCell>
                  <TableCell className="text-right tabular-nums">{x.completed}</TableCell>
                  <TableCell className="text-right tabular-nums">{x.noShows}</TableCell>
                  <TableCell className="text-right tabular-nums">{pct(x.noShowRate)}</TableCell>
                  <TableCell className="text-right tabular-nums">{x.cancelled}</TableCell>
                  <TableCell className="text-right tabular-nums">{x.packagesSold}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(x.packageRevenueMinor)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Panel>
    </div>
  );
}
