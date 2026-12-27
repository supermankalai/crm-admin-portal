import { cn } from "@/lib/utils";

/** Chart colours in a fixed order: callers pass parts in a stable order (or folded by size). */
const COLOURS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

export type SharePart = { key: string; label: string; value: number; display: string };

/**
 * Parts of a whole as one bar with a 2px gap between parts, and a legend naming each part with
 * its figure and percent (colour is never the only cue). At most five parts: fold the rest first
 * (`foldShares`). `summary` describes the bar for screen readers.
 */
export function ShareBar({ items, emptyText, legendColumns = 2 }: { items: SharePart[]; emptyText: string; legendColumns?: 1 | 2 }) {
  const total = items.reduce((sum, p) => sum + Math.max(p.value, 0), 0);
  const pct = (p: SharePart) => (total > 0 ? Math.round((Math.max(p.value, 0) / total) * 100) : 0);
  const summary = total > 0 ? items.map((p) => `${p.label} ${p.display} (${pct(p)}%)`).join(", ") : emptyText;

  return (
    <div>
      <div role="img" aria-label={summary} className={cn("flex h-3 gap-[2px] overflow-hidden rounded-full", total > 0 ? "animate-bar-reveal bg-card" : "bg-muted")}>
        {total > 0 &&
          items.map((p, i) =>
            p.value > 0 ? (
              <span
                key={p.key}
                title={`${p.label}: ${p.display} (${pct(p)}%)`}
                className="h-full min-w-[3px]"
                style={{ flexGrow: p.value, flexBasis: 0, background: COLOURS[i % COLOURS.length] }}
              />
            ) : null
          )}
      </div>
      <ul className={cn("mt-4 grid gap-x-6 gap-y-2.5", legendColumns === 2 && "sm:grid-cols-2")}>
        {items.map((p, i) => (
          <li key={p.key} className="flex min-w-0 items-baseline gap-2 text-sm">
            <span aria-hidden className="size-2 shrink-0 translate-y-[-1px] rounded-full" style={{ background: COLOURS[i % COLOURS.length] }} />
            <span className="min-w-0 truncate text-muted-foreground">{p.label}</span>
            <span className="ml-auto font-semibold tabular-nums">{p.display}</span>
            <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">{pct(p)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
