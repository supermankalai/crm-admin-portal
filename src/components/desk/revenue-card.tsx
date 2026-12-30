"use client";

import { TrendingDown, TrendingUp } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Area, AreaChart, Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { addDays } from "@/domain/dates";
import { monthName, niceScale } from "@/domain/desk";
import { formatMoneyWhole } from "@/domain/money";
import { BREAKDOWN_LABELS, cumulative } from "@/domain/revenue-compare";
import { cn } from "@/lib/utils";
import type { RevenueCardData } from "@/server/services/desk-revenue";
import { CountUp } from "./count-up";
import { DeskCard } from "./desk-card";
import { useReducedMotion } from "./use-reduced-motion";

type Range = "month" | "six" | "year";
type View = "running" | "daily" | "table";

const SEG = "rounded-full px-3 py-1.5 text-[13px] font-semibold transition-[color,background-color,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const ON = "bg-card text-foreground shadow-[0_1px_3px_rgb(16_24_40/12%)]";
const OFF = "text-muted-foreground hover:text-foreground";

function Pills<K extends string>({ label, items, value, onChange }: { label: string; items: [K, string][]; value: K; onChange: (k: K) => void }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-full bg-secondary p-1">
      {items.map(([k, text]) => (
        <button key={k} type="button" aria-pressed={k === value} onClick={() => onChange(k)} className={cn(SEG, k === value ? ON : OFF)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/**
 * Desk: revenue this month against the same days of last month, as a running total (the "stock
 * chart"), per day, or over 6/12 months; then what changed by what was sold. Design:
 * https://claude.ai/artifact/QohuPYxUsSDv5wN3ZnTzBJ
 */
export function RevenueCard({
  data,
  currency,
  pending,
  index,
  className,
}: {
  data: RevenueCardData;
  currency: string;
  pending: { amountMinor: number; members: number; href: string } | null;
  index: number;
  className?: string;
}) {
  const [range, setRange] = useState<Range>("month");
  const [view, setView] = useState<View>("running");
  const reduced = useReducedMotion();
  const c = data.compare;
  const money = (v: number) => formatMoneyWhole(v, currency);
  const axisMoney = (v: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(v / 100);
  const thisShort = monthName(data.today, true);
  const lastFirst = `${addDays(`${data.today.slice(0, 8)}01`, -1).slice(0, 8)}01`;
  const lastShort = monthName(lastFirst, true);
  const comparing = c.diff !== null && c.lastLabel !== null;
  const ahead = (c.diff ?? 0) >= 0;
  const isMonths = range !== "month";
  const shownView: View = isMonths && view === "daily" ? "running" : view;

  // ── Running total / per day ──
  const thisC = cumulative(data.thisDaily);
  const lastC = cumulative(data.lastDaily);
  const dayRows = Array.from({ length: c.daysInMonth }, (_, i) => {
    const d = i + 1;
    return {
      d,
      label: `${d} ${thisShort}`,
      thisC: d <= c.day ? thisC[i] : null,
      lastC: c.firstMonth || i >= lastC.length ? null : lastC[i],
      pace: c.pace !== null && d >= c.day ? thisC[c.day - 1] + ((c.pace - thisC[c.day - 1]) * (d - c.day)) / Math.max(1, c.daysInMonth - c.day) : null,
      thisDay: d <= c.day ? data.thisDaily[i] : null,
      lastDay: c.firstMonth || d > data.lastDaily.length ? null : data.lastDaily[i],
    };
  });
  const months = range === "six" ? data.months.slice(6) : data.months;
  const monthRows = months.map((m, i) => ({ label: monthName(m.month, true), net: m.net, partial: i === months.length - 1 }));
  const runningScale = niceScale([0, ...thisC, ...(c.firstMonth ? [] : lastC), ...(c.pace !== null ? [c.pace] : [])]);
  const dailyScale = niceScale([0, ...data.thisDaily, ...(c.firstMonth ? [] : data.lastDaily)]);
  const monthScale = niceScale([0, ...months.map((m) => m.net)]);

  const headline = c.firstMonth
    ? c.firstDay
      ? `collected since you started on ${Number(c.firstDay.slice(8, 10))} ${monthName(c.firstDay, true)}. Next month you'll see it against this one.`
      : "No payments yet. Next month you'll see this month against the last."
    : c.diff === 0
      ? `level with ${c.lastLabel} (${money(c.lastSameSpan ?? 0)})`
      : `${ahead ? "ahead of" : "behind"} ${c.lastLabel} (${money(c.lastSameSpan ?? 0)})${!ahead && c.pace !== null ? `. On pace for ${money(c.pace)} by ${c.daysInMonth} ${thisShort}.` : ""}`;
  const changeText = c.diff === null ? null : `${money(Math.abs(c.diff))}${c.pct !== null ? ` (${c.diff >= 0 ? "+" : "−"}${Math.abs(c.pct).toFixed(1)}%)` : ""}`;
  const maxDelta = Math.max(1, ...data.breakdown.map((b) => Math.abs(b.delta)));
  const split = data.memberships;
  const splitTotal = split.new.amount + split.renewal.amount;

  const tooltipBox = "rounded-xl border bg-popover px-3 py-2 text-xs shadow-float";
  const deltaLine = (a: number, b: number, word: [string, string]) => {
    const d = a - b;
    return <div className={cn("font-semibold", d >= 0 ? "text-good-text" : "text-bad-text")}>{`${d >= 0 ? "▲" : "▼"} ${money(Math.abs(d))} ${d >= 0 ? word[0] : word[1]}`}</div>;
  };

  return (
    <DeskCard
      id="desk-revenue"
      title="Revenue"
      index={index}
      className={className}
      aside={
        // Full width: the period sits next to the title, the view choice at the right edge.
        <div className="flex flex-1 flex-wrap justify-between gap-2">
          <Pills label="Period" items={[["month", "This month vs last"], ["six", "6 months"], ["year", "12 months"]]} value={range} onChange={setRange} />
          <Pills
            label="Show as"
            items={isMonths ? [["running", "Chart"], ["table", "Table"]] : [["running", "Running total"], ["daily", "Per day"], ["table", "Table"]]}
            value={shownView}
            onChange={setView}
          />
        </div>
      }
    >
      <div className="grid gap-5 px-5 pb-5 sm:px-6 sm:pb-6">
        <div className="flex flex-wrap items-end gap-x-7 gap-y-3">
          <div>
            <p className="text-[13px] text-muted-foreground">Collected {c.thisLabel}, less refunds</p>
            <p className="type-fig mt-0.5 text-[2.75rem]">
              <CountUp value={c.net} currency={currency} />
            </p>
          </div>
          <div className="grid gap-1 pb-1" aria-live="polite">
            {changeText && (
              <span className={cn("inline-flex items-center gap-1.5 justify-self-start rounded-full px-2.5 py-1 text-[15px] font-bold tabular-nums", ahead ? "bg-good/12 text-good-text" : "bg-bad/12 text-bad-text")}>
                {ahead ? <TrendingUp aria-label="Up" className="size-4" /> : <TrendingDown aria-label="Down" className="size-4" />}
                {changeText}
              </span>
            )}
            <span className="max-w-md text-[13px] text-muted-foreground">{headline}</span>
          </div>
          <dl className="flex flex-wrap gap-x-7 gap-y-2 text-[13px] xl:ml-auto">
            {c.pace !== null && ahead && (
              <div>
                <dt className="text-muted-foreground">On pace for</dt>
                <dd className="mt-0.5 text-base font-semibold tabular-nums">
                  {money(c.pace)} <span className="text-[13px] font-normal text-muted-foreground">by {c.daysInMonth} {thisShort}</span>
                </dd>
              </div>
            )}
            {c.lastMonthTotal !== null && (
              <div>
                <dt className="text-muted-foreground">{c.lastMonthName} in full</dt>
                <dd className="mt-0.5 text-base font-semibold tabular-nums">{money(c.lastMonthTotal)}</dd>
              </div>
            )}
            {c.bestDay && (
              <div>
                <dt className="text-muted-foreground">Best day</dt>
                <dd className="mt-0.5 text-base font-semibold tabular-nums">
                  {c.bestDay.day} {thisShort} · {money(c.bestDay.net)}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-muted-foreground">Average a day</dt>
              <dd className="mt-0.5 text-base font-semibold tabular-nums">{money(c.averageADay)}</dd>
            </div>
          </dl>
        </div>

        {shownView !== "table" && !isMonths && (
          <div>
            <ul className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
              <li className="flex items-center gap-1.5">
                <span aria-hidden className={cn("inline-block w-4 bg-brand", shownView === "daily" ? "h-2.5 rounded-sm" : "h-[3px] rounded")} />
                {shownView === "daily" ? `Each day of ${monthName(data.today)}` : `${monthName(data.today)}, running total`}
              </li>
              {!c.firstMonth && (
                <li className="flex items-center gap-1.5">
                  <span aria-hidden className="inline-block w-4 border-t-2 border-dashed border-muted-foreground" />
                  {shownView === "daily" ? `Same day of ${c.lastMonthName}` : `${c.lastMonthName}, running total`}
                </li>
              )}
              {shownView === "running" && c.pace !== null && (
                <li className="flex items-center gap-1.5">
                  <span aria-hidden className="inline-block w-4 border-t-2 border-dotted border-brand" />
                  On pace
                </li>
              )}
            </ul>
            <div role="img" aria-label={`${monthName(data.today)} revenue so far, ${money(c.net)}${comparing ? `, against ${money(c.lastSameSpan ?? 0)} for ${c.lastLabel}` : ""}`}>
              <ResponsiveContainer width="100%" height={280}>
                <ComposedChart data={dayRows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="d" stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} ticks={[1, 5, 10, 15, 20, 25, c.daysInMonth]} tickFormatter={(d: number) => `${d} ${thisShort}`} />
                  <YAxis
                    domain={(shownView === "daily" ? dailyScale : runningScale).domain}
                    ticks={(shownView === "daily" ? dailyScale : runningScale).ticks}
                    width={56}
                    stroke="var(--muted-foreground)"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={axisMoney}
                  />
                  <Tooltip
                    cursor={shownView === "daily" ? { fill: "var(--muted)" } : { stroke: "var(--muted-foreground)", strokeDasharray: "4 4" }}
                    content={({ active, payload }) => {
                      const row = active && payload?.length ? (payload[0].payload as (typeof dayRows)[number]) : null;
                      if (!row || row.d > c.day) return null;
                      return shownView === "daily" ? (
                        <div className={tooltipBox}>
                          <div className="font-semibold text-foreground">{row.label}</div>
                          <div>Received {money(row.thisDay ?? 0)}</div>
                          {row.lastDay !== null && <div className="text-muted-foreground">{`${row.d} ${lastShort}: ${money(row.lastDay)}`}</div>}
                          {row.lastDay !== null && deltaLine(row.thisDay ?? 0, row.lastDay, ["", ""])}
                        </div>
                      ) : (
                        <div className={tooltipBox}>
                          <div className="font-semibold text-foreground">{`1–${row.d} ${thisShort}`}</div>
                          <div>This month {money(row.thisC ?? 0)}</div>
                          {row.lastC !== null && <div className="text-muted-foreground">Same days of {c.lastMonthName} {money(row.lastC)}</div>}
                          {row.lastC !== null && deltaLine(row.thisC ?? 0, row.lastC, ["ahead", "behind"])}
                        </div>
                      );
                    }}
                  />
                  {shownView === "daily" ? (
                    <>
                      <Bar dataKey="thisDay" fill="var(--brand)" radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={!reduced} />
                      {!c.firstMonth && <Line dataKey="lastDay" stroke="var(--muted-foreground)" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={!reduced} />}
                    </>
                  ) : (
                    <>
                      {!c.firstMonth && <Line dataKey="lastC" stroke="var(--muted-foreground)" strokeWidth={2} strokeDasharray="6 5" dot={false} isAnimationActive={!reduced} />}
                      <Area dataKey="thisC" stroke="var(--brand)" strokeWidth={2.5} fill="var(--brand)" fillOpacity={0.1} dot={false} activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 2 }} isAnimationActive={!reduced} />
                      {c.pace !== null && <Line dataKey="pace" stroke="var(--brand)" strokeWidth={2} strokeDasharray="2 4" dot={false} isAnimationActive={false} />}
                    </>
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {shownView !== "table" && isMonths && (
          <div role="img" aria-label={`Revenue by month: ${monthRows.map((m) => `${m.label} ${money(m.net)}`).join(", ")}`}>
            <ResponsiveContainer width="100%" height={280}>
              <AreaChart data={monthRows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="label" stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis domain={monthScale.domain} ticks={monthScale.ticks} width={56} stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} tickFormatter={axisMoney} />
                <Tooltip
                  cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "4 4" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload as (typeof monthRows)[number];
                    const i = monthRows.indexOf(row);
                    return (
                      <div className={tooltipBox}>
                        <div className="font-semibold text-foreground">
                          {row.label}
                          {row.partial ? " so far" : ""}
                        </div>
                        <div>Revenue {money(row.net)}</div>
                        {i > 0 && <div className="text-muted-foreground">Month before {money(monthRows[i - 1].net)}</div>}
                      </div>
                    );
                  }}
                />
                <Area dataKey="net" stroke="var(--brand)" strokeWidth={2.5} fill="var(--brand)" fillOpacity={0.1} dot={{ r: 3, fill: "var(--brand)", stroke: "var(--card)", strokeWidth: 2 }} isAnimationActive={!reduced} />
              </AreaChart>
            </ResponsiveContainer>
            <p className="mt-1 text-xs text-muted-foreground">{monthName(data.today)} is still running.</p>
          </div>
        )}

        {shownView === "table" && (
          <div className="max-h-[330px] overflow-auto rounded-2xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[28%]">{isMonths ? "Month" : "Day"}</TableHead>
                  <TableHead className="w-[24%] text-right">{isMonths ? "Revenue" : `${monthName(data.today)}, running total`}</TableHead>
                  <TableHead className="w-[24%] text-right">{isMonths ? "Month before" : `${c.lastMonthName}, running total`}</TableHead>
                  <TableHead className="w-[24%] text-right">Difference</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(isMonths
                  ? monthRows.map((m, i) => ({ k: `${m.label}${m.partial ? " (so far)" : ""}`, a: m.net, b: i > 0 ? monthRows[i - 1].net : null }))
                  : dayRows.filter((r) => r.d <= c.day).map((r) => ({ k: r.label, a: r.thisC ?? 0, b: r.lastC }))
                )
                  .reverse()
                  .map((r) => (
                    <TableRow key={r.k}>
                      <TableCell>{r.k}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(r.a)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{r.b === null ? "—" : money(r.b)}</TableCell>
                      <TableCell className={cn("text-right font-semibold tabular-nums", r.b === null ? "text-muted-foreground" : r.a >= r.b ? "text-good-text" : "text-bad-text")}>
                        {r.b === null ? "—" : `${r.a >= r.b ? "▲" : "▼"} ${money(Math.abs(r.a - r.b))}`}
                      </TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </div>
        )}

        <div className="flex flex-wrap gap-4 border-t pt-5">
          {comparing && data.breakdown.length > 0 && (
            <div className="min-w-0 flex-[2_1_420px]">
              <h3 className="text-sm font-semibold">
                Where the {money(Math.abs(c.diff ?? 0))} {ahead ? "came from" : "went"}
              </h3>
              <p className="mb-3 text-xs text-muted-foreground">
                {c.thisLabel} against {c.lastLabel}, by what was sold
              </p>
              <ul className="grid gap-2.5">
                {data.breakdown.map((b) => {
                  const w = (Math.abs(b.delta) / maxDelta) * 50;
                  return (
                    <li key={b.key} className="grid grid-cols-[130px_minmax(0,1fr)_96px] items-center gap-3 text-[13px]">
                      <span>
                        <span className="block font-semibold">{BREAKDOWN_LABELS[b.key]}</span>
                        <span className="text-xs text-muted-foreground">
                          {money(b.now)} vs {money(b.before)}
                        </span>
                      </span>
                      <span aria-hidden className="relative h-3">
                        <span className="absolute inset-y-[-4px] left-1/2 border-l" />
                        <span className={cn("absolute inset-y-0 rounded", b.delta >= 0 ? "bg-good" : "bg-bad")} style={{ left: b.delta >= 0 ? "50%" : `${50 - w}%`, width: `${w}%` }} />
                      </span>
                      <span className={cn("text-right font-bold tabular-nums", b.delta >= 0 ? "text-good-text" : "text-bad-text")}>
                        {b.delta >= 0 ? "+" : "−"}
                        {money(Math.abs(b.delta))}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <div className="grid flex-[1_1_260px] content-start gap-2.5">
            {splitTotal > 0 && (
              <div className="rounded-2xl bg-muted/60 px-4 py-3.5">
                <p className="text-xs text-muted-foreground">Memberships this month</p>
                <div aria-hidden className="my-2.5 flex h-2 gap-0.5 overflow-hidden rounded">
                  <span className="bg-brand" style={{ flex: split.new.amount }} />
                  <span className="bg-foreground/80" style={{ flex: split.renewal.amount }} />
                </div>
                <p className="flex flex-wrap justify-between gap-2 text-[13px]">
                  <span>
                    <strong>{money(split.new.amount)}</strong> new · {split.new.people} {split.new.people === 1 ? "person" : "people"}
                  </span>
                  <span>
                    <strong>{money(split.renewal.amount)}</strong> renewals · {split.renewal.people}
                  </span>
                </p>
              </div>
            )}
            {pending && pending.amountMinor > 0 && (
              <Link href={pending.href} className="block rounded-2xl bg-bad/8 px-4 py-3.5 transition-colors hover:bg-bad/12 focus-visible:outline-2 focus-visible:outline-ring">
                <span className="block text-xs text-bad-text">Still to collect</span>
                <span className="mt-1 block text-[13px]">
                  <strong className="text-base">{money(pending.amountMinor)}</strong> pending from {pending.members} {pending.members === 1 ? "member" : "members"} · open Pending payments
                </span>
              </Link>
            )}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Revenue is money received less refunds, by the day it was received. Test payments are left out.</p>
      </div>
    </DeskCard>
  );
}

