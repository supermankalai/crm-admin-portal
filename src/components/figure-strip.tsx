import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

export type Figure = { label: string; value: ReactNode; hint?: ReactNode; lead?: boolean };

const COLS: Record<number, string> = { 1: "", 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-2 xl:grid-cols-4", 5: "sm:grid-cols-2 xl:grid-cols-5" };

/**
 * Several big figures in one card, separated by hairlines, instead of a row of separate tiles.
 * A `lead` figure is set larger (the one number the page is about).
 */
export function FigureStrip({ items, className }: { items: Figure[]; className?: string }) {
  return (
    <dl className={cn("grid gap-px overflow-hidden rounded-[22px] border bg-border shadow-card", COLS[items.length] ?? "sm:grid-cols-2 xl:grid-cols-4", className)}>
      {items.map((f, i) => (
        <div key={f.label} className="animate-rise-in flex min-w-0 flex-col bg-card px-6 py-5" style={{ "--i": i } as CSSProperties}>
          <dt className="type-label text-muted-foreground">{f.label}</dt>
          <dd className={cn("type-fig mt-3 truncate", f.lead ? "text-[2.5rem]" : "text-[2rem]")}>{f.value}</dd>
          {f.hint && <dd className="mt-2 text-xs text-muted-foreground">{f.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}
