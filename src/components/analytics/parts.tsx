import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import type { Insight, InsightTone } from "@/domain/analytics";
import { cn } from "@/lib/utils";

/** Building blocks shared by the Analytics pages. Server components; no client state. */

export type Tone = "good" | "bad" | "warn" | "flat";

const TONE: Record<Tone, string> = {
  good: "bg-[color-mix(in_oklab,var(--good)_12%,transparent)] text-[var(--good-text)]",
  bad: "bg-[color-mix(in_oklab,var(--bad)_12%,transparent)] text-[var(--bad-text)]",
  warn: "bg-[color-mix(in_oklab,var(--warn)_14%,transparent)] text-[var(--warn-text)]",
  flat: "bg-muted text-muted-foreground",
};

export function Chip({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums", TONE[tone], className)}>{children}</span>;
}

/** A 12-point trend line, drawn in the card's text colour at low contrast; no axes (the card names the figure). */
export function Sparkline({ values, label }: { values: (number | null)[]; label: string }) {
  const xs = values.map((v) => v ?? 0);
  if (xs.length < 2) return null;
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  const span = hi - lo || 1;
  const d = "M" + xs.map((v, i) => `${((i / (xs.length - 1)) * 100).toFixed(1)} ${(27 - ((v - lo) / span) * 24).toFixed(1)}`).join(" L");
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="mt-3 h-8 w-full overflow-visible" role="img" aria-label={label}>
      <path d={d} fill="none" stroke="var(--chart-1)" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export type Kpi = { label: string; value: string; change?: { text: string; tone: Tone; up: boolean } | null; note?: string; series?: (number | null)[] };

/** Number cards in a grid: the figure, its change against the period before, a note and a small trend. */
export function KpiGrid({ items, columns = 4 }: { items: Kpi[]; columns?: 3 | 4 }) {
  return (
    <dl className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2", columns === 4 ? "xl:grid-cols-4" : "xl:grid-cols-3")}>
      {items.map((k, i) => (
        <div key={k.label} className="animate-rise-in flex min-w-0 flex-col rounded-[22px] border bg-card px-5 py-4 shadow-card" style={{ "--i": i } as CSSProperties}>
          <dt className="type-label text-muted-foreground">{k.label}</dt>
          <dd className="mt-2 flex flex-wrap items-baseline gap-2">
            <span className="type-fig truncate text-[1.75rem]">{k.value}</span>
            {k.change && (
              <Chip tone={k.change.tone}>
                <span aria-hidden>{k.change.up ? "▲" : "▼"}</span>
                <span className="sr-only">{k.change.up ? "Up" : "Down"}</span> {k.change.text}
              </Chip>
            )}
          </dd>
          {k.note && <dd className="mt-1 text-xs text-muted-foreground">{k.note}</dd>}
          {k.series && <Sparkline values={k.series} label={`${k.label}, last 12 months`} />}
        </div>
      ))}
    </dl>
  );
}

/**
 * The change between two numbers as a chip. `goodWhenUp` says which way is good; equal is shown as
 * no chip. `unit` formats the difference (e.g. "%", " pts").
 */
export function change(now: number | null, before: number | null, opts: { goodWhenUp?: boolean; format?: (d: number) => string; percent?: boolean } = {}): Kpi["change"] {
  if (now === null || before === null || now === before) return null;
  const goodWhenUp = opts.goodWhenUp ?? true;
  const up = now > before;
  const diff = Math.abs(now - before);
  const text = opts.percent ? (before !== 0 ? `${Math.round((diff / Math.abs(before)) * 1000) / 10}%` : "") : opts.format ? opts.format(diff) : String(Math.round(diff * 10) / 10);
  if (!text) return null;
  return { text, up, tone: up === goodWhenUp ? "good" : "bad" };
}

/** Labelled horizontal bars with the figure at the end; the longest fills the width. */
export function BarList({ rows, muted }: { rows: { key: string; label: string; value: number; display?: string; hint?: string }[]; muted?: (key: string) => boolean }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="grid gap-3">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(7rem,11rem)_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate">{r.label}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <span className="animate-bar-reveal block h-full rounded-full" style={{ width: `${(Math.max(0, r.value) / max) * 100}%`, background: muted?.(r.key) ? "var(--muted-foreground)" : "var(--chart-1)" }} />
          </span>
          <span className="text-right tabular-nums">
            <span className="font-semibold">{r.display ?? r.value.toLocaleString("en-IN")}</span>
            {r.hint && <span className="ml-2 text-xs text-muted-foreground">{r.hint}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

const INSIGHT_TONE: Record<InsightTone, Tone> = { bad: "bad", warn: "warn", idea: "flat", info: "flat", good: "good" };
const INSIGHT_PATH: Record<Insight["page"], string> = { leaving: "leaving", visits: "visits", enquiries: "enquiries", classes: "classes", money: "money", members: "members" };

export function InsightList({ items, base }: { items: Insight[]; base: string }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">Nothing needs you right now. This list fills in as members, visits and enquiries come in.</p>;
  return (
    <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {items.map((n) => (
        <li key={n.title} className="flex flex-col gap-2 rounded-[18px] border bg-card p-4">
          <Chip tone={INSIGHT_TONE[n.tone]} className="self-start">
            {n.label}
          </Chip>
          <p className="font-semibold leading-snug">{n.title}</p>
          <p className="text-sm text-muted-foreground">{n.text}</p>
          <Link href={`${base}/${INSIGHT_PATH[n.page]}`} className="mt-auto text-sm font-semibold text-[var(--brand)] hover:underline">
            {n.cta}
          </Link>
        </li>
      ))}
    </ul>
  );
}
