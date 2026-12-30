"use client";

import Link from "next/link";
import { useState } from "react";
import { MessageCircle, Phone } from "lucide-react";
import { MemberAvatar } from "@/components/members/member-avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatInvoiceNumber } from "@/domain/billing";
import { formatDate } from "@/domain/dates";
import { duesReminder, type DueTone } from "@/domain/dues";
import { formatMemberNumber } from "@/domain/member-search";
import { formatMoney } from "@/domain/money";
import { ALL_PAYMENT_METHOD_LABELS } from "@/lib/validation/payments";
import { cn } from "@/lib/utils";
import type { DuesList } from "@/server/services/billing/dues";
import { RecordPaymentButton } from "../../invoices/[invoiceId]/invoice-actions";

type Row = DuesList["rows"][number];
type Shared = { gymSlug: string; base: string; gymName: string; currency: string; timeZone: string; canRecord: boolean };

const REFUND_NOTE: Partial<Record<string, string>> = { REFUNDED: " (refunded)", PARTIALLY_REFUNDED: " (part refunded)" };

const TONE: Record<DueTone, string> = {
  bad: "bg-bad/10 text-bad-text",
  warn: "bg-warn/12 text-warn-text",
  muted: "bg-muted text-muted-foreground",
};

function DueChip({ due }: { due: { text: string; tone: DueTone } }) {
  return <span className={cn("mt-1 inline-flex rounded-full px-2 py-0.5 text-xs font-medium", TONE[due.tone])}>{due.text}</span>;
}

/** Call and a WhatsApp reminder ready to send (staff press send in WhatsApp themselves). */
function Contact({ row, s, labelled = false }: { row: Row; s: Shared; labelled?: boolean }) {
  const wa = duesReminder({ name: row.name, phone: row.phone, pendingMinor: row.pendingMinor, currency: s.currency, gymName: s.gymName });
  if (!row.phone) return labelled ? <p className="text-sm text-muted-foreground">No phone number on file.</p> : null;
  return (
    <>
      <Button asChild variant="outline" size={labelled ? "default" : "icon"} className={labelled ? "flex-1" : "size-8"}>
        <a href={`tel:${row.phone.replace(/\s+/g, "")}`} aria-label={labelled ? undefined : `Call ${row.name}`}>
          <Phone aria-hidden /> {labelled && "Call"}
        </a>
      </Button>
      {wa.url && (
        <Button asChild variant="outline" size={labelled ? "default" : "icon"} className={labelled ? "flex-1" : "size-8"}>
          <a href={wa.url} target="_blank" rel="noopener noreferrer" aria-label={labelled ? undefined : `Send ${row.name} a WhatsApp reminder`}>
            <MessageCircle aria-hidden className="text-good-text" /> {labelled && "WhatsApp reminder"}
          </a>
        </Button>
      )}
    </>
  );
}

/** Everything a member owes: each open invoice, what was paid on it, and Collect. */
function MemberPanel({ row, s, open, onOpenChange }: { row: Row; s: Shared; open: boolean; onOpenChange: (o: boolean) => void }) {
  const money = (m: number) => formatMoney(m, s.currency);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-0 right-0 left-auto h-dvh max-w-none translate-x-0 translate-y-0 content-start overflow-y-auto rounded-none rounded-l-[22px] sm:max-w-md data-[state=open]:slide-in-from-right-4 data-[state=open]:zoom-in-100">
        <DialogHeader className="pr-8">
          <DialogTitle>{row.name}</DialogTitle>
          <DialogDescription>
            {formatMemberNumber(row.memberNumber)}
            {row.phone ? ` · ${row.phone}` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          <Contact row={row} s={s} labelled />
          <Button asChild variant="outline" className="flex-1">
            <Link href={`${s.base}/members/${row.memberId}`}>Open profile</Link>
          </Button>
        </div>
        <p className="rounded-2xl bg-bad/8 px-4 py-3 text-sm">
          <span className="type-fig text-2xl">{money(row.pendingMinor)}</span> pending on {row.invoices.length} {row.invoices.length === 1 ? "invoice" : "invoices"}
        </p>
        {row.invoices.map((i) => (
          <section key={i.id} className="grid gap-3 rounded-2xl border p-4">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{i.description ?? "Invoice"}</p>
                <Link href={`${s.base}/invoices/${i.id}`} className="font-mono text-xs text-muted-foreground underline-offset-4 hover:underline">
                  {formatInvoiceNumber(i.number)}
                </Link>
              </div>
              <DueChip due={i.due} />
            </div>
            <dl className="grid grid-cols-3 gap-2 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Total</dt>
                <dd className="tabular-nums">{money(i.totalMinor)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Paid</dt>
                <dd className="tabular-nums">{money(i.amountPaidMinor)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Pending</dt>
                <dd className="font-semibold tabular-nums">{money(i.pendingMinor)}</dd>
              </div>
            </dl>
            <p className="text-xs text-muted-foreground">
              Due {formatDate(i.dueDate)} ·{" "}
              {i.payments.length === 0
                ? "no payments yet"
                : i.payments
                    .map((p) => `${money(p.amountMinor)} ${ALL_PAYMENT_METHOD_LABELS[p.method].toLowerCase()} on ${formatDate(p.receivedAt, s.timeZone)}${REFUND_NOTE[p.status] ?? ""}`)
                    .join(", ")}
            </p>
            {s.canRecord && (
              <div>
                <RecordPaymentButton gymSlug={s.gymSlug} invoiceId={i.id} outstandingMinor={i.pendingMinor} currency={s.currency} label={`Collect ${money(i.pendingMinor)}`} size="sm" context={`${row.name}, ${i.description ?? formatInvoiceNumber(i.number)}`} />
              </div>
            )}
          </section>
        ))}
      </DialogContent>
    </Dialog>
  );
}

function DuesRow({ row, s }: { row: Row; s: Shared }) {
  const [open, setOpen] = useState(false);
  const money = (m: number) => formatMoney(m, s.currency);
  const first = row.invoices[0];
  return (
    <TableRow>
      <TableCell>
        <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-3 text-left">
          <MemberAvatar name={row.name} gymSlug={s.gymSlug} photoFileId={row.photoFileId} size="sm" shape="square" />
          <span className="min-w-0">
            <span className="block font-medium underline decoration-border underline-offset-4 hover:decoration-foreground">{row.name}</span>
            <span className="block text-xs text-muted-foreground">
              {formatMemberNumber(row.memberNumber)}
              {row.phone ? ` · ${row.phone}` : ""}
            </span>
          </span>
        </button>
        <MemberPanel row={row} s={s} open={open} onOpenChange={setOpen} />
      </TableCell>
      <TableCell>
        <span className="block">{first.description ?? formatInvoiceNumber(first.number)}</span>
        <span className="text-xs text-muted-foreground">
          {row.invoices.length > 1 ? `+${row.invoices.length - 1} more ${row.invoices.length === 2 ? "invoice" : "invoices"}` : formatInvoiceNumber(first.number)}
        </span>
      </TableCell>
      <TableCell className="text-right tabular-nums">{money(row.totalMinor)}</TableCell>
      <TableCell className="text-right tabular-nums text-muted-foreground">{money(row.paidMinor)}</TableCell>
      <TableCell className="text-right font-semibold tabular-nums">{money(row.pendingMinor)}</TableCell>
      <TableCell>
        <span className="block text-sm">{formatDate(row.oldestDueDate)}</span>
        <DueChip due={row.due} />
      </TableCell>
      <TableCell className="text-sm">
        {row.lastPayment ? (
          <>
            <span className="block">{formatDate(row.lastPayment.receivedAt, s.timeZone)}</span>
            <span className="text-xs text-muted-foreground">
              {money(row.lastPayment.amountMinor)} {ALL_PAYMENT_METHOD_LABELS[row.lastPayment.method].toLowerCase()}
            </span>
          </>
        ) : (
          <span className="text-muted-foreground">None yet</span>
        )}
      </TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-1.5">
          {s.canRecord && (
            <RecordPaymentButton gymSlug={s.gymSlug} invoiceId={first.id} outstandingMinor={first.pendingMinor} currency={s.currency} label="Collect" size="sm" context={`${row.name}, ${first.description ?? formatInvoiceNumber(first.number)}`} />
          )}
          <Contact row={row} s={s} />
        </div>
      </TableCell>
    </TableRow>
  );
}

/** One row per member who owes; Collect takes the oldest invoice, the name opens all of them. */
export function DuesTable({ rows, ...s }: Shared & { rows: Row[] }) {
  return (
    <Table className="min-w-[960px]">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-[22%]">Member</TableHead>
          <TableHead className="w-[17%]">For</TableHead>
          <TableHead className="w-[9%] text-right">Total</TableHead>
          <TableHead className="w-[9%] text-right">Paid</TableHead>
          <TableHead className="w-[10%] text-right">Pending</TableHead>
          <TableHead className="w-[12%]">Due</TableHead>
          <TableHead className="w-[11%]">Last payment</TableHead>
          <TableHead className="w-[10%]">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <DuesRow key={r.memberId} row={r} s={s} />
        ))}
      </TableBody>
    </Table>
  );
}
