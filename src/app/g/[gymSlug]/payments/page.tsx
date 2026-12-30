import { gymBase } from "@/lib/gym-url";
import { cn } from "@/lib/utils";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { CreditCard, FileText, Plus } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { LinkTabs } from "@/components/link-tabs";
import { ShareBar } from "@/components/charts/share-bar";
import { Pagination } from "@/components/pagination";
import { StatusDot } from "@/components/status-dot";
import { TestBadge } from "@/components/test-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatInvoiceNumber } from "@/domain/billing";
import { presetFor, RANGE_PRESET_LABELS, RANGE_PRESETS, rangePreset } from "@/domain/date-range";
import { formatDate, formatDateTime } from "@/domain/dates";
import type { RowTone } from "@/domain/member-list";
import { formatMoney, formatMoneyFigure } from "@/domain/money";
import { ALL_PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from "@/lib/validation/payments";
import { INVOICE_FILTERS, listInvoices, listPayments, type InvoiceFilter } from "@/server/services/billing/queries";
import { todayFor } from "@/server/services/members/shared";
import { ONLINE_PURCHASE_FILTERS, listOnlinePurchases, type OnlinePurchaseFilter } from "@/server/services/online-pay/staff";
import { CheckPurchaseButton } from "./online-purchases";
import { hasPermission, requireGymAccess, type TenantContext } from "@/server/tenant";

export const metadata: Metadata = { title: "Payments" };

type Search = { view?: string; range?: string; from?: string; to?: string; method?: string; status?: string; page?: string };

const STATUS: Record<string, { text: string; tone: RowTone }> = {
  COMPLETED: { text: "Received", tone: "good" },
  PARTIALLY_REFUNDED: { text: "Part refunded", tone: "warn" },
  REFUNDED: { text: "Refunded", tone: "bad" },
  VOID: { text: "Void", tone: "neutral" },
};
const INVOICE_LABELS: Record<InvoiceFilter, string> = { open: "Open", overdue: "Overdue", paid: "Paid", void: "Void", all: "All" };

/** A query string from the set values only. */
function qs(params: Record<string, string | undefined>): string {
  const s = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString();
  return s ? `?${s}` : "";
}

function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("overflow-hidden rounded-[22px] border bg-card shadow-card", className)}>{children}</section>;
}

export default async function PaymentsPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<Search> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "payments.view")) return <AccessDenied what="payments" />;
  const sp = await searchParams;
  // Online purchases: when the gym's plan includes online payments, for staff who record payments.
  const online = !!ctx.plan?.features.onlinePayments && hasPermission(ctx, "payments.record");
  const view = sp.view === "invoices" ? "invoices" : sp.view === "online" && online ? "online" : "payments";
  const base = `${gymBase(ctx.gym.slug)}/payments`;
  const canSell = hasPermission(ctx, "payments.record") && ctx.access.writable && !ctx.supportSessionId;

  return (
    <>
      <PageHeader
        title="Payments"
        actions={
          canSell && (
            <Button asChild>
              <Link href={`${base}/sell`}>
                <Plus aria-hidden /> Sell membership
              </Link>
            </Button>
          )
        }
      />
      <LinkTabs
        label="Payments views"
        active={view}
        tabs={[
          { key: "payments", label: "Payments", href: base },
          { key: "invoices", label: "Invoices", href: `${base}?view=invoices` },
          ...(online ? [{ key: "online", label: "Online purchases", href: `${base}?view=online` }] : []),
        ]}
      />
      <div key={view} className="mt-6 animate-page-in">
        {view === "payments" ? (
          <PaymentsView ctx={ctx} sp={sp} base={base} online={online} />
        ) : view === "invoices" ? (
          <InvoicesView ctx={ctx} sp={sp} base={base} />
        ) : (
          <OnlinePurchasesView ctx={ctx} sp={sp} base={base} />
        )}
      </div>
    </>
  );
}

async function PaymentsView({ ctx, sp, base, online }: { ctx: TenantContext; sp: Search; base: string; online: boolean }) {
  const slug = ctx.gym.slug;
  const tz = ctx.gym.timezone;
  const currency = ctx.gym.currency;
  const methods = online ? ([...PAYMENT_METHODS, "ONLINE"] as const) : PAYMENT_METHODS;
  const method = (methods as readonly string[]).includes(sp.method ?? "") ? (sp.method as (typeof methods)[number]) : undefined;
  const result = await listPayments(ctx, { from: sp.from, to: sp.to, method, page: Number(sp.page) || 1 });
  const today = todayFor(ctx);
  const preset = sp.range === "custom" ? "custom" : presetFor(result.from, result.to, today);
  const figure = (minor: number) => formatMoneyFigure(minor, currency);
  const custom = preset === "custom" ? "custom" : undefined;

  const rangeItems = [
    ...RANGE_PRESETS.map((key) => {
      const r = rangePreset(key, today);
      return { key, label: RANGE_PRESET_LABELS[key], href: `${base}${qs({ from: r.from, to: r.to, method })}` };
    }),
    { key: "custom", label: RANGE_PRESET_LABELS.custom, href: `${base}${qs({ range: "custom", from: result.from, to: result.to, method })}` },
  ];
  const methodItems = [
    { key: "all", label: "All methods", href: `${base}${qs({ range: custom, from: result.from, to: result.to })}` },
    ...methods.map((m) => ({ key: m, label: ALL_PAYMENT_METHOD_LABELS[m], href: `${base}${qs({ range: custom, from: result.from, to: result.to, method: m })}` })),
  ];

  return (
    <div className="grid grid-cols-1 gap-6">
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 sm:px-7">
          <Segmented label="Period" items={rangeItems} active={preset} className="min-w-0 shrink" />
          <p className="text-sm text-muted-foreground">
            {formatDate(result.from)} to {formatDate(result.to)}
          </p>
        </div>
        {preset === "custom" && (
          <form className="flex flex-wrap items-end gap-3 px-5 pt-4 sm:px-7">
            <input type="hidden" name="range" value="custom" />
            {method && <input type="hidden" name="method" value={method} />}
            <div className="grid gap-1">
              <Label htmlFor="from" className="text-xs">
                From
              </Label>
              <Input id="from" name="from" type="date" defaultValue={result.from} className="w-40" />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="to" className="text-xs">
                To
              </Label>
              <Input id="to" name="to" type="date" defaultValue={result.to} className="w-40" />
            </div>
            <Button type="submit" variant="secondary">
              Show
            </Button>
          </form>
        )}
        <div className="grid gap-8 px-5 py-6 sm:px-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-12">
          <div>
            <p className="type-label text-muted-foreground">{method ? `Net received by ${ALL_PAYMENT_METHOD_LABELS[method].toLowerCase()}` : "Net received"}</p>
            <p className="type-fig mt-3 text-[2.75rem] sm:text-[3.25rem]">{figure(result.totals.netMinor)}</p>
            <dl className="mt-6 grid max-w-md divide-y sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              {[
                { label: "Received", value: figure(result.totals.grossMinor) },
                { label: "Refunded", value: figure(result.totals.refundsMinor) },
                { label: "Payments", value: result.total.toLocaleString("en-IN") },
              ].map((f) => (
                <div key={f.label} className="flex items-baseline justify-between gap-3 py-2.5 first:pt-0 last:pb-0 sm:block sm:px-4 sm:py-0 sm:first:pl-0">
                  <dt className="text-xs text-muted-foreground">{f.label}</dt>
                  <dd className="text-[1.0625rem] font-semibold tabular-nums sm:mt-1.5">{f.value}</dd>
                </div>
              ))}
            </dl>
            {result.totals.discountedSales > 0 && (
              <p className="mt-5 text-[13px] text-muted-foreground">
                <span className="font-semibold text-foreground tabular-nums">{figure(result.totals.discountsMinor)}</span> given in discounts on{" "}
                {result.totals.discountedSales.toLocaleString("en-IN")} {result.totals.discountedSales === 1 ? "sale" : "sales"} in this period.
              </p>
            )}
          </div>
          <div>
            <h2 className="type-label mb-3 text-muted-foreground">By method</h2>
            <ShareBar
              emptyText="No payments in this period"
              items={methods.map((m) => ({ key: m, label: ALL_PAYMENT_METHOD_LABELS[m], value: result.totals.byMethod[m] ?? 0, display: figure(result.totals.byMethod[m] ?? 0) }))}
            />
          </div>
        </div>
      </Panel>

      <Panel>
        <div className="border-b px-4 py-3.5 sm:px-5">
          <Segmented label="Payment method" items={methodItems} active={method ?? "all"} className="min-w-0 shrink" />
        </div>
        {result.rows.length === 0 ? (
          <EmptyState icon={<CreditCard />} title="No payments in this period" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Received</TableHead>
                <TableHead>Member</TableHead>
                <TableHead>For</TableHead>
                <TableHead>Method</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.rows.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="text-xs">
                    {formatDateTime(p.receivedAt, tz)}
                    <span className="block text-muted-foreground">by {p.recordedBy}</span>
                  </TableCell>
                  <TableCell>
                    <Link href={`${gymBase(slug)}/members/${p.member.id}`} className="font-medium underline-offset-4 hover:underline">
                      {p.memberName}
                    </Link>
                    <span className="block font-mono text-xs text-muted-foreground">{p.memberNumber}</span>
                  </TableCell>
                  <TableCell className="text-xs">
                    {p.invoice ? (
                      <Link href={`${gymBase(slug)}/invoices/${p.invoice.id}`} className="underline-offset-4 hover:underline">
                        <span className="font-mono">{formatInvoiceNumber(p.invoice.number)}</span>
                        <span className="block text-muted-foreground">{p.invoice.description}</span>
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">No invoice</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs">
                    {ALL_PAYMENT_METHOD_LABELS[p.method]}
                    {p.isTest && <TestBadge />}
                    {p.reference && <span className="block text-muted-foreground">{p.reference}</span>}
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {formatMoney(p.amountMinor, currency)}
                    {p.refundedMinor > 0 && <span className="block text-xs font-normal text-muted-foreground">{formatMoney(p.refundedMinor, currency)} refunded</span>}
                  </TableCell>
                  <TableCell>
                    <StatusDot tone={STATUS[p.status].tone}>{STATUS[p.status].text}</StatusDot>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pagination page={result.page} pageCount={result.pageCount} total={result.total} noun="payments" basePath={base} params={{ range: custom, from: result.from, to: result.to, method }} />
      </Panel>
    </div>
  );
}

async function InvoicesView({ ctx, sp, base }: { ctx: TenantContext; sp: Search; base: string }) {
  const slug = ctx.gym.slug;
  const currency = ctx.gym.currency;
  const status = (INVOICE_FILTERS as readonly string[]).includes(sp.status ?? "") ? (sp.status as InvoiceFilter) : "open";
  const result = await listInvoices(ctx, { status, page: Number(sp.page) || 1 });
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5">
        <Segmented label="Invoice status" items={INVOICE_FILTERS.map((f) => ({ key: f, label: INVOICE_LABELS[f], href: `${base}?view=invoices&status=${f}` }))} active={status} className="min-w-0 shrink" />
        {(status === "open" || status === "overdue") && (
          <p className="flex items-baseline gap-2.5 text-sm text-muted-foreground">
            Outstanding <span className="type-fig text-[1.625rem] text-foreground">{formatMoneyFigure(result.outstandingMinor, currency)}</span>
          </p>
        )}
      </div>
      {result.rows.length === 0 ? (
        <EmptyState icon={<FileText />} title={status === "overdue" ? "Nothing overdue" : "No invoices here"} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Invoice</TableHead>
              <TableHead>Member</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">Outstanding</TableHead>
              <TableHead>Due</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.rows.map((i) => {
              const s: { text: string; tone: RowTone } = i.overdue
                ? { text: "Overdue", tone: "bad" }
                : i.status === "PAID"
                  ? { text: "Paid", tone: "good" }
                  : i.status === "VOID"
                    ? { text: "Void", tone: "neutral" }
                    : { text: "Open", tone: "warn" };
              return (
                <TableRow key={i.id}>
                  <TableCell>
                    <Link href={`${gymBase(slug)}/invoices/${i.id}`} className="font-mono font-medium underline-offset-4 hover:underline">
                      {formatInvoiceNumber(i.number)}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{i.description}</span>
                  </TableCell>
                  <TableCell>
                    <Link href={`${gymBase(slug)}/members/${i.member.id}`} className="underline-offset-4 hover:underline">
                      {i.memberName}
                    </Link>
                    <span className="block font-mono text-xs text-muted-foreground">{i.memberNumber}</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(i.totalMinor, currency)}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{i.status === "OPEN" ? formatMoney(i.outstandingMinor, currency) : <span className="font-normal text-muted-foreground">None</span>}</TableCell>
                  <TableCell className="text-xs">{formatDate(i.dueDate)}</TableCell>
                  <TableCell>
                    <StatusDot tone={s.tone}>{s.text}</StatusDot>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Pagination page={result.page} pageCount={result.pageCount} total={result.total} noun="invoices" basePath={base} params={{ view: "invoices", status }} />
    </Panel>
  );
}

const PURCHASE_FILTER_LABELS: Record<OnlinePurchaseFilter, string> = { open: "Open", problem: "Needs attention", all: "All" };

function purchaseState(p: { status: string; applyError: string | null }): { text: string; tone: RowTone } {
  if (p.status === "PAID") return { text: "Paid", tone: "good" };
  if (p.applyError) return { text: "Received, not applied", tone: "bad" };
  if (p.status === "FAILED") return { text: "Failed", tone: "neutral" };
  if (p.status === "EXPIRED") return { text: "Expired", tone: "neutral" };
  return { text: "Waiting for payment", tone: "warn" };
}

async function OnlinePurchasesView({ ctx, sp, base }: { ctx: TenantContext; sp: Search; base: string }) {
  const slug = ctx.gym.slug;
  const tz = ctx.gym.timezone;
  const status = (ONLINE_PURCHASE_FILTERS as readonly string[]).includes(sp.status ?? "") ? (sp.status as OnlinePurchaseFilter) : "open";
  const result = await listOnlinePurchases(ctx, { status, page: Number(sp.page) || 1 });
  const canAct = ctx.access.writable && !ctx.supportSessionId;
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5">
        <Segmented
          label="Online purchase status"
          items={ONLINE_PURCHASE_FILTERS.map((f) => ({ key: f, label: PURCHASE_FILTER_LABELS[f], href: `${base}?view=online&status=${f}`, count: f === "all" ? undefined : result.counts[f] }))}
          active={status}
          className="min-w-0 shrink"
        />
        <p className="text-sm text-muted-foreground">Members paying for a plan in the app, through your Razorpay account.</p>
      </div>
      {result.rows.length === 0 ? (
        <EmptyState icon={<CreditCard />} title={status === "problem" ? "Nothing needs attention" : status === "open" ? "No payments waiting" : "No online purchases yet"} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Started</TableHead>
              <TableHead>Member</TableHead>
              <TableHead>Plan</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.rows.map((p) => {
              const state = purchaseState(p);
              return (
                <TableRow key={p.id}>
                  <TableCell className="text-xs">
                    {formatDateTime(p.createdAt, tz)}
                    <span className="block font-mono text-muted-foreground">{p.orderId}</span>
                  </TableCell>
                  <TableCell>
                    <Link href={`${gymBase(slug)}/members/${p.memberId}`} className="font-medium underline-offset-4 hover:underline">
                      {p.memberName}
                    </Link>
                    <span className="block font-mono text-xs text-muted-foreground">{p.memberNumber}</span>
                  </TableCell>
                  <TableCell className="text-xs">
                    {p.planName}
                    {p.testMode && <TestBadge />}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(p.totalMinor, ctx.gym.currency)}</TableCell>
                  <TableCell className="max-w-xs">
                    <StatusDot tone={state.tone}>{state.text}</StatusDot>
                    {(p.applyError ?? p.failureReason) && <span className="mt-1 block text-xs text-muted-foreground">{p.applyError ?? p.failureReason}</span>}
                    {p.status === "PAID" && p.invoiceId && (
                      <Link href={`${gymBase(slug)}/invoices/${p.invoiceId}`} className="mt-1 block text-xs font-medium underline-offset-4 hover:underline">
                        View invoice
                      </Link>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {p.status !== "PAID" && <CheckPurchaseButton gymSlug={slug} purchaseId={p.id} apply={!!p.applyError} disabled={!canAct} />}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Pagination page={result.page} pageCount={result.pageCount} total={result.total} noun="purchases" basePath={base} params={{ view: "online", status }} />
    </Panel>
  );
}
