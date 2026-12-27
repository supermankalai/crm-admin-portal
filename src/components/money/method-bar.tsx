import { cn } from "@/lib/utils";

/** Chart colours in a fixed order: a method keeps its colour whatever else is in the period. */
const COLOURS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

export type MethodShare = { key: string; label: string; amountMinor: number; amount: string };

/**
 * How money came in, as one bar split by payment method, with a legend that names each method and
 * its amount (so colour is never the only cue). `items` come in the fixed method order.
 */
export function MethodBar({ items }: { items: MethodShare[] }) {
  const total = items.reduce((sum, m) => sum + Math.max(m.amountMinor, 0), 0);
  const pct = (m: MethodShare) => (total > 0 ? Math.round((Math.max(m.amountMinor, 0) / total) * 100) : 0);
  const summary = total > 0 ? items.map((m) => `${m.label} ${m.amount} (${pct(m)}%)`).join(", ") : "No payments in this period";

  return (
    <div>
      <div role="img" aria-label={summary} className={cn("flex h-3 gap-[2px] overflow-hidden rounded-full", total > 0 ? "animate-bar-reveal bg-card" : "bg-muted")}>
        {total > 0 &&
          items.map((m, i) =>
            m.amountMinor > 0 ? (
              <span
                key={m.key}
                title={`${m.label}: ${m.amount} (${pct(m)}%)`}
                className="h-full min-w-[3px]"
                style={{ flexGrow: m.amountMinor, flexBasis: 0, background: COLOURS[i % COLOURS.length] }}
              />
            ) : null
          )}
      </div>
      <ul className="mt-4 grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
        {items.map((m, i) => (
          <li key={m.key} className="flex min-w-0 items-baseline gap-2 text-sm">
            <span aria-hidden className="size-2 shrink-0 translate-y-[-1px] rounded-full" style={{ background: COLOURS[i % COLOURS.length] }} />
            <span className="min-w-0 truncate text-muted-foreground">{m.label}</span>
            <span className="ml-auto font-semibold tabular-nums">{m.amount}</span>
            <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">{pct(m)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
