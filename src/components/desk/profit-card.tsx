import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { diffDays, formatDate } from "@/domain/dates";
import { monthName, type ProfitFigures } from "@/domain/expenses";
import { formatMoneyWhole } from "@/domain/money";
import { cn } from "@/lib/utils";
import { DeskCard } from "./desk-card";

type Snapshot = {
  today: string;
  previous: ProfitFigures & { month: string };
  current: ProfitFigures & { month: string };
  billsDue: { id: string; name: string; dueOn: string; leftMinor: number | null }[];
  pendingApprovals: number;
};

function dueText(dueOn: string, today: string) {
  const d = diffDays(today, dueOn);
  if (d < 0) return `${-d} ${d === -1 ? "day" : "days"} late`;
  if (d === 0) return "Today";
  if (d === 1) return "Tomorrow";
  return formatDate(dueOn);
}

/**
 * Owners and managers: this month's profit so far against last month's, the bills due this week,
 * and expenses waiting for approval. Opens Analytics › Profit and Bills to pay.
 */
export function ProfitCard({ data, currency, base, index, className }: { data: Snapshot; currency: string; base: string; index: number; className?: string }) {
  const money = (m: number) => formatMoneyWhole(m, currency);
  const signed = (m: number) => `${m < 0 ? "−" : ""}${money(Math.abs(m))}`;
  const c = data.current;
  const p = data.previous;
  const billsTotal = data.billsDue.reduce((t, b) => t + (b.leftMinor ?? 0), 0);
  return (
    <DeskCard
      id="desk-profit"
      title="Profit"
      index={index}
      className={className}
      aside={
        <Link href={`${base}/analytics/profit`} className="text-sm font-medium underline-offset-4 hover:underline">
          See the report
        </Link>
      }
    >
      <div className="grid gap-6 px-5 pb-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)]">
        <div>
          <p className="text-[13px] text-muted-foreground">{monthName(c.month)} so far</p>
          <p className={cn("type-fig mt-1 truncate text-[2.5rem]", c.profitMinor < 0 && "text-bad-text")}>{signed(c.profitMinor)}</p>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {money(c.collectedMinor)} collected − {money(c.spentMinor)} spent
          </p>
        </div>
        <div>
          <p className="text-[13px] text-muted-foreground">{monthName(p.month)}</p>
          <p className={cn("type-fig mt-1 truncate text-[2rem] text-muted-foreground", p.profitMinor < 0 && "text-bad-text")}>{signed(p.profitMinor)}</p>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {money(p.collectedMinor)} − {money(p.spentMinor)}
          </p>
          {data.pendingApprovals > 0 && (
            <Link href={`${base}/expenses?status=PENDING`} className="mt-3 inline-flex text-sm font-medium text-warn-text underline-offset-4 hover:underline">
              {data.pendingApprovals} {data.pendingApprovals === 1 ? "expense waits" : "expenses wait"} for approval
            </Link>
          )}
        </div>
        <div>
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-[13px] text-muted-foreground">Bills due this week</p>
            {data.billsDue.length > 0 && <p className="text-sm font-semibold tabular-nums">{money(billsTotal)}</p>}
          </div>
          {data.billsDue.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">Nothing due in the next 7 days.</p>
          ) : (
            <ul className="mt-1 divide-y divide-border/70">
              {data.billsDue.slice(0, 3).map((b) => (
                <li key={b.id}>
                  <Link href={`${base}/expenses/bills`} className="group flex items-center gap-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{b.name}</span>
                      <span className={cn("text-xs", diffDays(data.today, b.dueOn) < 0 ? "text-bad-text" : "text-muted-foreground")}>{dueText(b.dueOn, data.today)}</span>
                    </span>
                    <span className="text-sm tabular-nums">{b.leftMinor === null ? "Varies" : money(b.leftMinor)}</span>
                    <ChevronRight aria-hidden className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </DeskCard>
  );
}
