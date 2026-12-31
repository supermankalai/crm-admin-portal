import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { StatusDot } from "@/components/status-dot";
import { TestBadge } from "@/components/test-badge";
import { canVoid, discountPercentLabel, formatInvoiceNumber, paidInvoiceLabel } from "@/domain/billing";
import { formatDate, formatDateTime, toDateString } from "@/domain/dates";
import type { RowTone } from "@/domain/member-list";
import { formatMemberNumber } from "@/domain/member-search";
import { formatMoney, formatMoneyFigure } from "@/domain/money";
import { ALL_PAYMENT_METHOD_LABELS } from "@/lib/validation/payments";
import { cn } from "@/lib/utils";
import { NotFoundError } from "@/server/errors";
import { getInvoice } from "@/server/services/billing/queries";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { PrintButton, RecordPaymentButton, RefundButton, VoidInvoiceButton } from "./invoice-actions";

export const metadata: Metadata = { title: "Invoice" };

function Line({ label, value, strong, muted, className }: { label: ReactNode; value: ReactNode; strong?: boolean; muted?: boolean; className?: string }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4 py-2 text-sm", strong && "font-semibold", className)}>
      <dt className={cn(muted && "text-muted-foreground")}>{label}</dt>
      <dd className="text-right tabular-nums">{value}</dd>
    </div>
  );
}

/** A dashed tear line across the receipt, with notches cut into both edges. */
function TearLine() {
  return (
    <div aria-hidden className="relative my-1 h-6 print:hidden">
      <span className="absolute top-1/2 left-6 right-6 border-t-2 border-dashed" />
      <span className="absolute top-1/2 -left-3 size-6 -translate-y-1/2 rounded-full border-r bg-background" />
      <span className="absolute top-1/2 -right-3 size-6 -translate-y-1/2 rounded-full border-l bg-background" />
    </div>
  );
}

export default async function InvoicePage({ params }: { params: Promise<{ gymSlug: string; invoiceId: string }> }) {
  const { gymSlug, invoiceId } = await params;
  const ctx = await requireGymAccess(gymSlug);
  if (!hasPermission(ctx, "payments.view")) return <AccessDenied what="invoices" />;
  const { invoice, gym, payments } = await getInvoice(ctx, invoiceId).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const money = (v: number) => formatMoney(v, invoice.currency);
  const refundedMinor = payments.reduce((s, p) => s + p.refundedMinor, 0);
  const writable = ctx.access.writable && !ctx.supportSessionId;
  const tz = ctx.gym.timezone;
  const status: { text: string; tone: RowTone } = invoice.overdue
    ? { text: "Overdue", tone: "bad" }
    : invoice.status === "PAID"
      ? { text: "Paid", tone: "good" }
      : invoice.status === "VOID"
        ? { text: "Void", tone: "neutral" }
        : { text: "Open", tone: "warn" };
  const hero =
    invoice.status === "OPEN"
      ? { label: invoice.overdue ? `Overdue since ${formatDate(invoice.dueDate)}` : `Due by ${formatDate(invoice.dueDate)}`, value: formatMoneyFigure(invoice.outstandingMinor, invoice.currency) }
      : invoice.status === "PAID"
        ? { label: paidInvoiceLabel(invoice.amountPaidMinor, refundedMinor), value: formatMoneyFigure(invoice.totalMinor, invoice.currency) }
        : { label: "Void, nothing to pay", value: formatMoneyFigure(invoice.totalMinor, invoice.currency) };

  return (
    <div className="max-w-3xl">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`${gymBase(gymSlug)}/payments?view=invoices`} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden /> Invoices
        </Link>
        <div className="flex flex-wrap gap-2">
          <PrintButton />
          {writable && canVoid(invoice) && hasPermission(ctx, "payments.refund") && (
            <VoidInvoiceButton gymSlug={gymSlug} invoiceId={invoice.id} isMembershipSale={!!invoice.membershipId && !invoice.isExtension && !invoice.description?.startsWith("Cancellation fee")} isExtension={invoice.isExtension} isPtPackage={!!invoice.ptPurchase} />
          )}
          {writable && invoice.status === "OPEN" && hasPermission(ctx, "payments.record") && (
            <RecordPaymentButton gymSlug={gymSlug} invoiceId={invoice.id} outstandingMinor={invoice.outstandingMinor} currency={invoice.currency} />
          )}
        </div>
      </div>

      <article aria-labelledby="invoice-number" className="animate-rise-in overflow-hidden rounded-[22px] border bg-card shadow-card print:border-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-4 px-6 pt-6 sm:px-8 sm:pt-8">
          <div className="min-w-0">
            <p className="text-[15px] font-semibold">{gym.name}</p>
            {gym.address && <p className="mt-0.5 text-[13px] text-muted-foreground">{gym.address}</p>}
            <p className="text-[13px] text-muted-foreground">{[gym.email, gym.phone].filter(Boolean).join(", ")}</p>
          </div>
          <div className="text-right">
            <h1 id="invoice-number" className="font-mono text-[15px] font-semibold tabular-nums">
              {formatInvoiceNumber(invoice.number)}
            </h1>
            <div className="mt-1.5 flex flex-wrap justify-end gap-x-3 gap-y-1">
              <StatusDot tone={status.tone} className="text-[13px] font-medium text-foreground">
                {status.text}
              </StatusDot>
              {refundedMinor > 0 && <StatusDot tone="bad">{refundedMinor >= invoice.amountPaidMinor ? "Refunded" : "Part refunded"}</StatusDot>}
              {invoice.isTest && <TestBadge />}
            </div>
          </div>
        </header>

        <div className="px-6 pt-8 pb-6 sm:px-8">
          <p className="type-label text-muted-foreground">{hero.label}</p>
          <p className={cn("type-fig mt-3 text-[3rem] sm:text-[3.5rem]", invoice.status === "VOID" && "text-muted-foreground line-through decoration-2")}>{hero.value}</p>
        </div>

        <dl className="grid gap-4 border-y px-6 py-5 text-sm sm:grid-cols-3 sm:px-8">
          <div>
            <dt className="text-xs text-muted-foreground">Billed to</dt>
            <dd className="mt-1">
              <Link href={`${gymBase(gymSlug)}/members/${invoice.member.id}`} className="font-semibold underline-offset-4 hover:underline print:no-underline">
                {invoice.member.firstName} {invoice.member.lastName}
              </Link>
              <span className="block font-mono text-xs text-muted-foreground">{formatMemberNumber(invoice.member.memberNumber)}</span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Issued</dt>
            <dd className="mt-1">{formatDate(invoice.issuedAt, tz)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Due</dt>
            <dd className="mt-1">{formatDate(invoice.dueDate)}</dd>
          </div>
        </dl>

        <dl className="px-6 py-4 sm:px-8">
          <Line
            label={
              <>
                <span className="font-medium">{invoice.description ?? "Membership"}</span>
                {invoice.membership && (
                  <span className="block text-xs text-muted-foreground">
                    {formatDate(toDateString(invoice.membership.startDate))} to {formatDate(toDateString(invoice.membership.endDate))}
                  </span>
                )}
              </>
            }
            value={money(invoice.subtotalMinor + invoice.discountMinor)}
          />
          {invoice.discountMinor > 0 && (
            <>
              <Line
                label={
                  <>
                    Discount ({discountPercentLabel(invoice.discountMinor, invoice.subtotalMinor + invoice.discountMinor)})
                    {invoice.discountReason && <span className="block text-xs text-muted-foreground">{invoice.discountReason}</span>}
                  </>
                }
                value={<span className="text-good-text">−{money(invoice.discountMinor)}</span>}
              />
              <Line label="Subtotal" value={money(invoice.subtotalMinor)} muted className="border-t pt-3" />
            </>
          )}
          <Line label={`Tax (${(gym.taxRateBps / 100).toFixed(2)}%)`} value={money(invoice.taxMinor)} muted />
          <Line label="Total" value={money(invoice.totalMinor)} strong className="mt-1 border-t pt-3" />
          <Line label="Paid" value={money(invoice.amountPaidMinor)} muted />
          {refundedMinor > 0 && <Line label="Refunded" value={<span className="text-bad-text">{money(refundedMinor)}</span>} muted />}
          {invoice.status === "OPEN" && <Line label="Balance due" value={money(invoice.outstandingMinor)} strong className="border-t pt-3" />}
        </dl>

        <TearLine />

        <section aria-labelledby="payments-heading" className="px-6 pt-2 pb-7 sm:px-8">
          <h2 id="payments-heading" className="mb-3 text-[15px] font-semibold">
            Payments
          </h2>
          {payments.length === 0 ? (
            <p className="text-sm text-muted-foreground">No payments yet.</p>
          ) : (
            <ul className="grid divide-y rounded-[14px] border">
              {payments.map((p) => (
                <li key={p.id} className="px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <span>
                      <span className="font-semibold tabular-nums">{money(p.amountMinor)}</span>
                      <span className="text-muted-foreground">, {ALL_PAYMENT_METHOD_LABELS[p.method]}</span>
                      {p.reference && <span className="text-muted-foreground">, {p.reference}</span>}
                    </span>
                    <span className="flex items-center gap-2 text-xs text-muted-foreground">
                      {formatDateTime(p.receivedAt, tz)}, {p.recordedBy}
                      {writable && p.refundableMinor > 0 && hasPermission(ctx, "payments.refund") && (
                        <RefundButton gymSlug={gymSlug} invoiceId={invoice.id} paymentId={p.id} refundableMinor={p.refundableMinor} currency={p.currency} hasMembership={!!invoice.membershipId} isExtension={invoice.isExtension} hasPtPackage={!!invoice.ptPurchase && !invoice.ptPurchase.cancelledAt} />
                      )}
                    </span>
                  </div>
                  {p.refunds.map((r) => (
                    <p key={r.id} className="mt-1.5">
                      <StatusDot tone="bad" className="whitespace-normal">
                        Refunded {money(r.amountMinor)} on {formatDate(r.refundedAt, tz)}: {r.reason}
                      </StatusDot>
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </section>
      </article>
    </div>
  );
}
