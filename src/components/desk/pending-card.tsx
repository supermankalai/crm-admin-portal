import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { DUE_SOON_DAYS, type DueTone, type DuesTotals } from "@/domain/dues";
import { formatMoneyWhole } from "@/domain/money";
import { cn } from "@/lib/utils";
import { CountUp } from "./count-up";
import { DeskCard } from "./desk-card";

type Top = { memberId: string; name: string; pendingMinor: number; due: { text: string; tone: DueTone } };

const TONE: Record<DueTone, string> = { bad: "text-bad-text", warn: "text-warn-text", muted: "text-muted-foreground" };

/**
 * What members still owe: the total, how much is overdue, and the three who owe the most. The card
 * and "See all" open Money → Pending payments.
 */
export function PendingCard({ totals, top, href, currency, index, className }: { totals: DuesTotals; top: Top[]; href: string; currency: string; index: number; className?: string }) {
  const later = Math.max(totals.pendingMinor - totals.overdueMinor, 0);
  return (
    <DeskCard
      id="desk-pending"
      title="Pending payments"
      index={index}
      className={className}
      aside={
        totals.members > 0 && (
          <Link href={href} className="text-sm font-medium underline-offset-4 hover:underline">
            See all {totals.members}
          </Link>
        )
      }
    >
      {totals.members === 0 ? (
        <p className="px-5 pt-1 pb-6 text-sm text-muted-foreground sm:px-6">Nothing pending. Every invoice is paid in full.</p>
      ) : (
        <div className="px-5 pb-4 sm:px-6">
          <p className="type-fig mt-1 truncate text-[2.75rem]">
            <CountUp value={totals.pendingMinor} currency={currency} />
          </p>
          <p className="mt-1 text-[13px] text-muted-foreground">
            from {totals.members} {totals.members === 1 ? "member" : "members"}
            {totals.overdueMinor > 0 && (
              <>
                {" · "}
                <span className="font-medium text-bad-text">{formatMoneyWhole(totals.overdueMinor, currency)} overdue</span>
              </>
            )}
          </p>
          <div role="img" aria-label={`${formatMoneyWhole(totals.overdueMinor, currency)} overdue of ${formatMoneyWhole(totals.pendingMinor, currency)}`} className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full">
            {totals.overdueMinor > 0 && <span className="rounded-full bg-bad" style={{ flexGrow: totals.overdueMinor }} />}
            {later > 0 && <span className="rounded-full bg-warn" style={{ flexGrow: later }} />}
          </div>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="size-2 rounded-[2px] bg-bad" /> Overdue
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="size-2 rounded-[2px] bg-warn" /> Not yet due ({formatMoneyWhole(totals.dueSoonMinor, currency)} in the next {DUE_SOON_DAYS} days)
            </span>
          </p>
          <ul className="mt-3 divide-y divide-border/70 border-t border-border/70">
            {top.map((t) => (
              <li key={t.memberId}>
                <Link href={`${href}?q=${encodeURIComponent(t.name)}`} className="group flex items-center gap-3 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{t.name}</span>
                    <span className={cn("text-xs", TONE[t.due.tone])}>{t.due.text}</span>
                  </span>
                  <span className="text-sm font-semibold tabular-nums">{formatMoneyWhole(t.pendingMinor, currency)}</span>
                  <ChevronRight aria-hidden className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </DeskCard>
  );
}
