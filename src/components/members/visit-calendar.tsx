import type { CSSProperties } from "react";
import type { CalendarCell } from "@/domain/member-list";
import { monthName } from "@/domain/desk";
import { cn } from "@/lib/utils";

const DAY_LABELS = ["Mon", "", "Wed", "", "Fri", "", "Sun"];

/**
 * A member's visits over the last weeks: one square per day (Monday at the top), visit days in
 * the gym colour, today ringed. The picture is described in `summary` for screen readers.
 */
export function VisitCalendar({ columns, summary }: { columns: CalendarCell[][]; summary: string }) {
  const grid: CSSProperties = { gridTemplateColumns: `28px repeat(${columns.length}, minmax(0, 1fr))` };
  // A month's name sits over the first week that starts in it; the first column's name is
  // dropped when the next month begins too close to it.
  const changes = columns.flatMap((col, i) => (i > 0 && monthName(col[0].date) !== monthName(columns[i - 1][0].date) ? [i] : []));
  const labels = (changes[0] ?? Infinity) >= 3 ? [0, ...changes] : changes;

  return (
    <div className="max-w-[500px]">
      <div role="img" aria-label={summary} className="grid grid-flow-col grid-rows-7 gap-[3px]" style={grid}>
        {DAY_LABELS.map((d, i) => (
          <span key={`d${i}`} className="self-center text-[10.5px] leading-none text-muted-foreground">
            {d}
          </span>
        ))}
        {columns.flat().map((c) => (
          <span
            key={c.date}
            className={cn(
              "aspect-square rounded-[3px]",
              c.future ? "bg-transparent" : c.visited ? "bg-brand" : "bg-muted",
              c.today && "ring-2 ring-foreground/70 ring-offset-1 ring-offset-card"
            )}
          />
        ))}
      </div>
      <div aria-hidden className="mt-1.5 grid gap-[3px] text-[11px] text-muted-foreground" style={grid}>
        {labels.map((col) => (
          <span key={col} className="whitespace-nowrap" style={{ gridColumnStart: col + 2, gridRowStart: 1 }}>
            {monthName(columns[col][0].date, true)}
          </span>
        ))}
      </div>
    </div>
  );
}
