import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { fromDateString, type DateString } from "@/domain/dates";
import { monthName, whenFrom } from "@/domain/desk";
import { formatMoneyWhole } from "@/domain/money";
import type { Dashboard } from "@/server/services/dashboard";
import { DeskCard } from "./desk-card";

type Row = Dashboard["toCall"][number];

const SHOWN = 6;

const shortDate = (d: DateString) => `${fromDateString(d).getUTCDate()} ${monthName(d, true)}`;

function detail(r: Row, today: DateString, currency: string) {
  if (r.reason === "expired") return `Ended ${whenFrom(r.date, today)}`;
  if (r.reason === "overdue") return `${formatMoneyWhole(r.amountDue ?? 0, currency)} due since ${shortDate(r.date)}`;
  return `Ends ${whenFrom(r.date, today)}`;
}

/** Who to ring today: lapsed this week, unpaid past the due date, or ending within three days. */
export function CallCard({ rows, today, base, currency, index, className }: { rows: Row[]; today: DateString; base: string; currency: string; index: number; className?: string }) {
  return (
    <DeskCard
      id="desk-calls"
      title="To call today"
      index={index}
      className={className}
      aside={rows.length > 0 && <span className="type-fig text-2xl text-muted-foreground">{rows.length}</span>}
    >
      {rows.length === 0 ? (
        <p className="px-5 pt-1 pb-6 text-sm text-muted-foreground sm:px-6">Nobody to chase today. Everyone is paid up and current.</p>
      ) : (
        <>
          <ul className={`divide-y divide-border/70 px-5 sm:px-6 ${rows.length > SHOWN ? "" : "pb-3"}`}>
            {rows.slice(0, SHOWN).map((r) => (
              <li key={r.memberId}>
                <Link href={`${base}/members/${r.memberId}`} className="group flex items-center gap-3 py-3">
                  <span aria-hidden className={`size-[7px] shrink-0 rounded-full ${r.reason === "ending" ? "bg-warn" : "bg-bad"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{r.name}</span>
                    <span className="block text-[12.5px] text-muted-foreground">{detail(r, today, currency)}</span>
                  </span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            ))}
          </ul>
          {rows.length > SHOWN && <p className="px-5 pt-1 pb-5 text-[12.5px] text-muted-foreground sm:px-6">and {rows.length - SHOWN} more</p>}
        </>
      )}
    </DeskCard>
  );
}
