import type { Metadata } from "next";
import Link from "next/link";
import { Download, Plus, ReceiptIndianRupee, Search, Upload } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { FigureStrip, type Figure } from "@/components/figure-strip";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/domain/dates";
import { addMonths, budgetPercent, EXPENSE_METHOD_LABELS, EXPENSE_METHODS, EXPENSE_STATUS_LABELS, EXPENSE_STATUSES, monthName, monthOf } from "@/domain/expenses";
import { formatMoney, formatMoneyFigure } from "@/domain/money";
import { gymBase } from "@/lib/gym-url";
import { expenseFiltersSchema } from "@/lib/validation/expenses";
import type { ExpenseRow } from "@/server/services/expenses/expenses";
import { listExpenses } from "@/server/services/expenses/expenses";
import { expenseFormOptions } from "@/server/services/expenses/setup";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { ApprovalButtons, FilterSelect } from "./expense-controls";
import { changeText, ExpenseStatusDot, MonthNav, qs, ReceiptLink } from "./expenses-shared";

export const metadata: Metadata = { title: "Expenses" };

type Search = Record<string, string | undefined>;

export default async function ExpensesPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<Search> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "expenses.add")) return <AccessDenied what="expenses" />;
  const f = expenseFiltersSchema.parse(await searchParams);
  const [d, options] = await Promise.all([listExpenses(ctx, f), expenseFormOptions(ctx)]);

  const slug = ctx.gym.slug;
  const base = gymBase(slug);
  const page = `${base}/expenses`;
  const fig = (m: number) => formatMoneyFigure(m, d.currency);
  const money = (m: number) => formatMoney(m, d.currency);
  const current = monthOf(d.today);
  const filters = { category: f.category, method: f.method, status: f.status, location: f.location, q: f.q };
  const monthParam = (m: string) => (m === current ? undefined : m);
  const filtered = Object.values(filters).some(Boolean);
  const writable = ctx.access.writable && !ctx.supportSessionId;
  const canExport = d.canManage && !!ctx.plan?.features.csvExport;
  const canImport = hasPermission(ctx, "expenses.admin") && writable;
  const before = monthName(addMonths(d.month, -1));

  const s = d.summary;
  const figures: Figure[] = s
    ? [
        { label: `Spent in ${monthName(d.month)}`, value: fig(s.spentMinor), hint: changeText(s.spentMinor, s.previousMinor, fig, before), lead: true },
        {
          label: "Budget used",
          value: s.budgetMinor ? `${budgetPercent(s.budgetSpentMinor, s.budgetMinor)}%` : "No budget",
          hint: s.budgetMinor ? `${fig(s.budgetSpentMinor)} of ${fig(s.budgetMinor)} in categories with a budget` : hasPermission(ctx, "expenses.admin") ? <Link href={`${base}/expense-setup`} className="underline underline-offset-2">Set monthly budgets</Link> : "The owner can set budgets",
        },
        {
          label: "Bills due this week",
          value: fig(s.billsDue.totalMinor),
          hint: s.billsDue.next ? (
            <Link href={`${page}/bills`} className="underline underline-offset-2">
              {s.billsDue.count} {s.billsDue.count === 1 ? "bill" : "bills"}, next {s.billsDue.next.name} on {formatDate(s.billsDue.next.dueOn)}
            </Link>
          ) : (
            "Nothing due in the next 7 days"
          ),
        },
        { label: "Waiting for approval", value: String(d.pending.length), hint: d.pending.length ? `${fig(d.pending.reduce((t, r) => t + r.amountMinor, 0))} from front desk, not counted yet` : "Nothing waiting" },
      ]
    : [
        { label: `You added in ${monthName(d.month)}`, value: fig(d.approvedTotalMinor), hint: `${d.approvedCount} saved`, lead: true },
        { label: "Waiting for the owner", value: String(d.pending.length), hint: `Over ${fig(options.deskLimitMinor)} the owner approves first` },
      ];

  return (
    <>
      <PageHeader
        title="Expenses"
        actions={
          <>
            {canImport && (
              <Button asChild variant="outline">
                <Link href={`${page}/import`}>
                  <Upload aria-hidden /> Import
                </Link>
              </Button>
            )}
            {canExport && d.rows.length > 0 && (
              <Button asChild variant="outline">
                <a href={`/api/g/${slug}/expenses/export${qs({ month: d.month, ...filters })}`} download>
                  <Download aria-hidden /> Export
                </a>
              </Button>
            )}
            {writable && (
              <Button asChild>
                <Link href={`${page}/new`}>
                  <Plus aria-hidden /> Add expense
                </Link>
              </Button>
            )}
          </>
        }
      />

      <MonthNav className="mb-4" month={d.month} prev={addMonths(d.month, -1)} next={d.month < current ? addMonths(d.month, 1) : null} href={(m) => `${page}${qs({ month: monthParam(m), ...filters })}`} />

      <FigureStrip className="mb-6" items={figures} />

      {d.pending.length > 0 && (
        <Panel className="mb-6" title={d.canApprove ? "Waiting for your approval" : "Waiting for the owner"} description={d.canApprove ? "Front desk added these over their limit. They count once you approve." : "These count once the owner approves them."} body="flush">
          <ul className="divide-y border-t">
            {d.pending.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 sm:px-6">
                <div className="min-w-0 flex-1">
                  <Link href={`${page}/${r.id}`} className="font-medium hover:underline">
                    {r.title ?? r.category.name}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {r.category.name}
                    {r.vendor && `, ${r.vendor.name}`}, {formatDate(r.spentOn)}, added by {r.addedBy}
                    {r.receipt ? ", bill photo attached" : ""}
                  </p>
                </div>
                <span className="type-fig text-lg tabular-nums">{money(r.amountMinor)}</span>
                {d.canApprove && writable && <ApprovalButtons gymSlug={slug} expenseId={r.id} what={r.title ?? r.category.name} />}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <section className="overflow-hidden rounded-[22px] border bg-card shadow-card">
        <form action={page} className="flex flex-wrap items-center gap-2 border-b px-4 py-3.5 sm:px-5">
          {d.month !== current && <input type="hidden" name="month" value={d.month} />}
          <FilterSelect name="category" value={f.category ?? ""} label="Category" className="w-44" options={[{ value: "", label: "All categories" }, ...options.categories.map((c) => ({ value: c.id, label: c.name }))]} />
          <FilterSelect name="method" value={f.method ?? ""} label="Paid with" className="w-40" options={[{ value: "", label: "Any payment" }, ...EXPENSE_METHODS.map((m) => ({ value: m, label: EXPENSE_METHOD_LABELS[m] }))]} />
          <FilterSelect name="status" value={f.status ?? ""} label="Status" className="w-48" options={[{ value: "", label: "Any status" }, ...EXPENSE_STATUSES.map((m) => ({ value: m, label: EXPENSE_STATUS_LABELS[m] }))]} />
          {options.locations.length > 0 && (
            <FilterSelect name="location" value={f.location ?? ""} label="Location" className="w-40" options={[{ value: "", label: "All locations" }, ...options.locations.map((l) => ({ value: l.id, label: l.name }))]} />
          )}
          <label className="relative ml-auto">
            <span className="sr-only">Search expenses</span>
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input name="q" defaultValue={f.q ?? ""} placeholder="What for, vendor or bill no." className="w-60 pl-9" />
          </label>
          {filtered && (
            <Button asChild variant="ghost" size="sm">
              <Link href={`${page}${qs({ month: monthParam(d.month) })}`}>Clear</Link>
            </Button>
          )}
        </form>
        {d.rows.length === 0 ? (
          <EmptyState
            icon={<ReceiptIndianRupee />}
            title={filtered ? "No expenses match" : `Nothing spent in ${monthName(d.month)} yet`}
            description={filtered ? undefined : "Add rent, salaries, the EB bill, repairs and everything else you pay for. Profit is what you collect minus these."}
            action={
              !filtered && writable ? (
                <Button asChild>
                  <Link href={`${page}/new`}>
                    <Plus aria-hidden /> Add expense
                  </Link>
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <ExpenseTable rows={d.rows} page={page} slug={slug} money={money} />
          </div>
        )}
        {d.rows.length > 0 && (
          <p className="border-t px-5 py-3 text-sm text-muted-foreground">
            {d.approvedCount} saved, <span className="font-medium text-foreground tabular-nums">{money(d.approvedTotalMinor)}</span>
            {filtered ? " (as filtered)" : ""}. Waiting and declined expenses don&apos;t count.
          </p>
        )}
      </section>
    </>
  );
}

function ExpenseTable({ rows, page, slug, money }: { rows: ExpenseRow[]; page: string; slug: string; money: (m: number) => string }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-5">Date</TableHead>
          <TableHead>What for</TableHead>
          <TableHead>Paid to</TableHead>
          <TableHead>Paid with</TableHead>
          <TableHead>Added by</TableHead>
          <TableHead className="text-right">Amount</TableHead>
          <TableHead className="w-10 pr-5">
            <span className="sr-only">Bill photo</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id} className={r.status === "DECLINED" ? "opacity-60" : undefined}>
            <TableCell className="pl-5 whitespace-nowrap tabular-nums">{formatDate(r.spentOn)}</TableCell>
            <TableCell className="min-w-56">
              <Link href={`${page}/${r.id}`} className="font-medium hover:underline">
                {r.title ?? r.category.name}
              </Link>
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                <span>{r.category.name}</span>
                {r.category.countsAs === "BIG_PURCHASE" && <span>(big purchase)</span>}
                {r.status !== "APPROVED" && <ExpenseStatusDot status={r.status} className="text-xs" />}
              </div>
              {r.status === "DECLINED" && r.declineReason && <p className="text-xs text-muted-foreground">Reason: {r.declineReason}</p>}
            </TableCell>
            <TableCell>{r.vendor?.name ?? <span className="text-muted-foreground">—</span>}</TableCell>
            <TableCell className="whitespace-nowrap">{EXPENSE_METHOD_LABELS[r.method]}</TableCell>
            <TableCell className="whitespace-nowrap text-muted-foreground">{r.addedBy}</TableCell>
            <TableCell className="text-right font-medium whitespace-nowrap tabular-nums">{money(r.amountMinor)}</TableCell>
            <TableCell className="pr-5">{r.receipt && <ReceiptLink slug={slug} receipt={r.receipt} />}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
