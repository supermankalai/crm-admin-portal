import type { Metadata } from "next";
import { CalendarCheck } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { FigureStrip } from "@/components/figure-strip";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { diffDays, formatDate } from "@/domain/dates";
import { EXPENSE_METHOD_LABELS, type DueGroup } from "@/domain/expenses";
import { formatMoney, formatMoneyFigure } from "@/domain/money";
import { cn } from "@/lib/utils";
import { listBills } from "@/server/services/expenses/bills";
import { expenseFormOptions } from "@/server/services/expenses/setup";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { BillDialog, PayDueButton, SkipDueButton, StopBillButton } from "./bill-controls";

export const metadata: Metadata = { title: "Bills to pay" };

const GROUPS: { key: DueGroup; title: string; empty: string }[] = [
  { key: "overdue", title: "Overdue", empty: "Nothing overdue." },
  { key: "week", title: "Due this week", empty: "Nothing due in the next 7 days." },
  { key: "later", title: "Later this month", empty: "Nothing else in the next 31 days." },
];

function dueText(dueOn: string, today: string) {
  const d = diffDays(today, dueOn);
  if (d === 0) return "Due today";
  if (d === 1) return "Due tomorrow";
  if (d < 0) return `${-d} ${d === -1 ? "day" : "days"} late`;
  return `In ${d} days`;
}

/** Bills to pay: what's due (overdue, this week, later) and the repeating bills behind them. */
export default async function BillsPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "expenses.manage")) return <AccessDenied what="bills to pay" />;
  const [b, o] = await Promise.all([listBills(ctx), expenseFormOptions(ctx)]);
  const slug = ctx.gym.slug;
  const writable = ctx.access.writable && !ctx.supportSessionId;
  const money = (m: number) => formatMoney(m, b.currency);
  const fig = (m: number) => formatMoneyFigure(m, b.currency);
  const by = (g: DueGroup) => b.dues.filter((d) => d.group === g);
  const sum = (g: DueGroup) => by(g).reduce((t, d) => t + (d.leftMinor ?? 0), 0);
  const unknown = (g: DueGroup) => by(g).some((d) => d.leftMinor === null);
  const value = (g: DueGroup) => `${fig(sum(g))}${unknown(g) ? "+" : ""}`;

  return (
    <>
      <PageHeader title="Bills to pay" actions={writable && <BillDialog gymSlug={slug} categories={o.categories} today={b.today} />} />

      {b.bills.length === 0 ? (
        <section className="rounded-[22px] border bg-card shadow-card">
          <EmptyState
            icon={<CalendarCheck />}
            title="No repeating bills yet"
            description="Add rent, salaries, the EB bill or internet once. GymPilot reminds you before each is due, and paying it adds the expense for you."
            action={writable ? <BillDialog gymSlug={slug} categories={o.categories} today={b.today} /> : undefined}
          />
        </section>
      ) : (
        <>
          <FigureStrip
            className="mb-6"
            items={[
              { label: "Overdue", value: <span className={by("overdue").length ? "text-bad-text" : undefined}>{value("overdue")}</span>, hint: by("overdue").length ? `${by("overdue").length} ${by("overdue").length === 1 ? "bill" : "bills"} past the due date` : "Nothing late", lead: true },
              { label: "Due this week", value: value("week"), hint: `${by("week").length} ${by("week").length === 1 ? "bill" : "bills"}` },
              { label: "Later this month", value: value("later"), hint: `${by("later").length} ${by("later").length === 1 ? "bill" : "bills"}` },
              { label: "Paid this month", value: String(b.paidThisMonth), hint: "Bills due this month already paid" },
            ]}
          />

          <div className="mb-6 grid gap-6 lg:grid-cols-3">
            {GROUPS.map((g) => (
              <Panel key={g.key} title={g.title} body="flush" className={cn(g.key === "overdue" && by("overdue").length > 0 && "border-bad/40")}>
                {by(g.key).length === 0 ? (
                  <p className="px-5 pb-5 text-sm text-muted-foreground sm:px-6">{g.empty}</p>
                ) : (
                  <ul className="divide-y border-t">
                    {by(g.key).map((d) => (
                      <li key={d.id} className="grid gap-2 px-5 py-3 sm:px-6">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-medium">{d.name}</p>
                            <p className={cn("text-xs", d.group === "overdue" ? "text-bad-text" : "text-muted-foreground")}>
                              {dueText(d.dueOn, b.today)}, {formatDate(d.dueOn)}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="font-medium tabular-nums">{d.leftMinor === null ? "Amount varies" : money(d.leftMinor)}</p>
                            {d.paidMinor > 0 && <p className="text-xs text-muted-foreground">{money(d.paidMinor)} paid</p>}
                          </div>
                        </div>
                        {writable && (
                          <div className="flex justify-end gap-1">
                            {d.paidMinor === 0 && <SkipDueButton gymSlug={slug} dueId={d.id} name={d.name} />}
                            <PayDueButton gymSlug={slug} today={b.today} currency={b.currency} due={{ id: d.id, name: d.name, dueOn: d.dueOn, amountMinor: d.amountMinor, paidMinor: d.paidMinor, leftMinor: d.leftMinor, method: d.method }} />
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            ))}
          </div>

          <Panel title="Repeating bills" description="Reminders reach owners 3 days before and on the due day." body="flush">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Bill</TableHead>
                    <TableHead>Repeats</TableHead>
                    <TableHead>Paid with</TableHead>
                    <TableHead>Next due</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {b.bills.map((x) => (
                    <TableRow key={x.id}>
                      <TableCell className="min-w-48">
                        <p className="font-medium">{x.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {x.category.name}
                          {x.vendor && `, ${x.vendor}`}
                          {x.autoRecord && ", records itself"}
                        </p>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{x.repeats}</TableCell>
                      <TableCell className="whitespace-nowrap">{x.method ? EXPENSE_METHOD_LABELS[x.method] : <span className="text-muted-foreground">—</span>}</TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">{x.nextDue ? formatDate(x.nextDue) : "—"}</TableCell>
                      <TableCell className="text-right whitespace-nowrap tabular-nums">{x.amountMinor === null ? <span className="text-muted-foreground">Varies</span> : money(x.amountMinor)}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {writable && (
                          <>
                            <BillDialog gymSlug={slug} categories={o.categories} today={b.today} bill={{ id: x.id, name: x.name, categoryId: x.category.id, vendor: x.vendor, amountMinor: x.amountMinor, frequency: x.frequency, dueDay: x.dueDay, method: x.method, autoRecord: x.autoRecord, nextDue: x.nextDue }} />
                            <StopBillButton gymSlug={slug} billId={x.id} name={x.name} />
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Panel>
        </>
      )}
    </>
  );
}
