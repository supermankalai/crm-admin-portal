import Link from "next/link";
import { ChevronLeft, ChevronRight, FileText, ImageIcon } from "lucide-react";
import { StatusDot } from "@/components/status-dot";
import { EXPENSE_STATUS_LABELS, monthLabel, type ExpenseStatus, type MonthString } from "@/domain/expenses";
import type { RowTone } from "@/domain/member-list";
import { cn } from "@/lib/utils";

/** Pieces shared by the expense pages (server-safe). */

/** A query string from the set values only. */
export function qs(params: Record<string, string | undefined | null>): string {
  const s = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString();
  return s ? `?${s}` : "";
}

const STATUS_TONE: Record<ExpenseStatus, RowTone> = { APPROVED: "good", PENDING: "warn", DECLINED: "bad" };

export function ExpenseStatusDot({ status, className }: { status: ExpenseStatus; className?: string }) {
  return (
    <StatusDot tone={STATUS_TONE[status]} className={className}>
      {EXPENSE_STATUS_LABELS[status]}
    </StatusDot>
  );
}

/** ‹ December 2026 › with links to the months either side (never past this month). */
export function MonthNav({ month, prev, next, href, className }: { month: MonthString; prev: MonthString; next: MonthString | null; href: (m: MonthString) => string; className?: string }) {
  const arrow = "inline-flex size-8 items-center justify-center rounded-full border bg-card text-muted-foreground transition-colors hover:text-foreground";
  return (
    <nav aria-label="Month" className={cn("flex items-center gap-2", className)}>
      <Link href={href(prev)} className={arrow} aria-label={`Show ${monthLabel(prev)}`}>
        <ChevronLeft className="size-4" aria-hidden />
      </Link>
      <span className="min-w-36 text-center font-medium tabular-nums">{monthLabel(month)}</span>
      {next ? (
        <Link href={href(next)} className={arrow} aria-label={`Show ${monthLabel(next)}`}>
          <ChevronRight className="size-4" aria-hidden />
        </Link>
      ) : (
        <span className={cn(arrow, "opacity-40")} aria-hidden>
          <ChevronRight className="size-4" />
        </span>
      )}
    </nav>
  );
}

/** "₹2,300 more than November" / "₹2,300 less than November" / "Same as November". */
export function changeText(nowMinor: number, beforeMinor: number, fig: (m: number) => string, beforeName: string) {
  const d = nowMinor - beforeMinor;
  if (d === 0) return `Same as ${beforeName}`;
  return `${fig(Math.abs(d))} ${d > 0 ? "more" : "less"} than ${beforeName}`;
}

/** Opens the bill photo (or PDF) in a new tab. */
export function ReceiptLink({ slug, receipt }: { slug: string; receipt: { id: string; pdf: boolean } }) {
  const Icon = receipt.pdf ? FileText : ImageIcon;
  return (
    <a href={`/api/g/${slug}/files/${receipt.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Open the bill photo">
      <Icon className="size-4" aria-hidden />
    </a>
  );
}
