"use client";

import { TrendingUp } from "lucide-react";
import { useId, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { monthName, niceScale, storyHeadline, type Story, type StoryKey } from "@/domain/desk";
import { formatMoneyWhole } from "@/domain/money";
import { cn } from "@/lib/utils";
import { DeskCard } from "./desk-card";
import { useReducedMotion } from "./use-reduced-motion";

const TAB: Record<StoryKey, string> = { members: "Members", revenue: "Revenue", visits: "Workouts" };

/**
 * "Your gym's progress": opens on the trend that truly went up (see buildStories) and lets the
 * owner flip between members, revenue and workouts. The current month is still running, so for
 * monthly totals its segment is dashed instead of looking like a drop.
 */
export function GrowthCard({ stories, defaultKey, currency, index, className }: { stories: Story[]; defaultKey: StoryKey; currency: string; index: number; className?: string }) {
  const [key, setKey] = useState<StoryKey>(defaultKey);
  const reduced = useReducedMotion();
  const gradient = `growth-${useId().replace(/:/g, "")}`;
  const story = stories.find((s) => s.key === key) ?? stories[0];

  const money = (v: number) => formatMoneyWhole(v, currency);
  const show = (v: number) => (story.key === "revenue" ? money(v) : v.toLocaleString("en-IN"));
  const head = storyHeadline(story, money);
  const partial = story.key !== "members" && !story.cumulative;
  const n = story.points.length;
  const data = story.points.map((p, i) => ({
    label: monthName(p.month, true),
    value: p.value,
    full: partial && i === n - 1 ? null : p.value,
    rest: partial && i >= n - 2 ? p.value : null,
  }));
  const axis = (v: number) =>
    story.key === "revenue"
      ? new Intl.NumberFormat("en-IN", { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(v / 100)
      : new Intl.NumberFormat("en-IN", { notation: "compact" }).format(v);
  // Fit the scale to the data (the axis shows it) so a real rise of 402 to 431 isn't drawn flat.
  const scale = niceScale(story.points.map((p) => p.value));
  const what = story.key === "members" ? "active members" : story.key === "revenue" ? "revenue" : story.cumulative ? "workouts in total" : "workouts";

  return (
    <DeskCard
      id="desk-growth"
      title="Your gym's progress"
      index={index}
      className={className}
      aside={
        stories.length > 1 && (
          <div role="group" aria-label="Show progress for" className="inline-flex rounded-full bg-secondary p-1">
            {stories.map((s) => (
              <button
                key={s.key}
                type="button"
                aria-pressed={s.key === story.key}
                onClick={() => setKey(s.key)}
                className={cn(
                  "rounded-full px-3 py-1.5 text-[13px] font-semibold transition-[color,background-color,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  s.key === story.key ? "bg-card text-foreground shadow-[0_1px_3px_rgb(16_24_40/12%)]" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {TAB[s.key]}
              </button>
            ))}
          </div>
        )
      }
    >
      <div className="px-5 pb-5 sm:px-6 sm:pb-6">
        <div aria-live="polite">
          {head ? (
            <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-2">
                {story.up && <TrendingUp aria-label="Up" className="size-6 text-good-text" strokeWidth={2.25} />}
                <span className="type-fig text-[2.75rem]">{head.figure}</span>
              </span>
              <span className="text-sm text-muted-foreground">{head.caption}</span>
            </p>
          ) : (
            <div className="grid h-[262px] place-items-center rounded-2xl border border-dashed px-6 text-center text-sm text-muted-foreground">
              This chart fills in as members join and train.
            </div>
          )}
        </div>

        {head && (
          <div className="mt-4" role="img" aria-label={`${TAB[story.key]} by month: ${data.map((d) => `${d.label} ${show(d.value)}`).join(", ")}`}>
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.12} />
                    <stop offset="100%" stopColor="var(--brand)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="label" stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis domain={scale.domain} ticks={scale.ticks} allowDecimals={false} width={48} stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} tickFormatter={axis} />
                <Tooltip
                  cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "4 4" }}
                  content={({ active, payload, label }) =>
                    active && payload?.length ? (
                      <div className="rounded-xl border bg-popover px-3 py-2 text-xs shadow-float">
                        <div className="font-semibold text-foreground">
                          {label}
                          {partial && label === data[n - 1]?.label ? " so far" : ""}
                        </div>
                        <div className="text-muted-foreground">
                          <span className="font-semibold text-foreground tabular-nums">{show(Number(payload[0].payload.value))}</span> {what}
                        </div>
                      </div>
                    ) : null
                  }
                />
                <Area
                  type="monotone"
                  dataKey="full"
                  stroke="var(--brand)"
                  strokeWidth={2}
                  fill={/* a wash only when the scale starts at zero */ scale.domain[0] === 0 ? `url(#${gradient})` : "transparent"}
                  isAnimationActive={!reduced}
                  animationDuration={900}
                  dot={{ r: 4, fill: "var(--brand)", stroke: "var(--card)", strokeWidth: 2 }}
                  activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 2 }}
                />
                {partial && (
                  <Area
                    type="monotone"
                    dataKey="rest"
                    stroke="var(--brand)"
                    strokeWidth={2}
                    strokeDasharray="5 5"
                    fill="transparent"
                    isAnimationActive={!reduced}
                    // Only the running month gets a (hollow) marker; the last full month already has one.
                    dot={(p: { cx?: number; cy?: number; index?: number }) =>
                      p.index === n - 1 ? (
                        <circle key="running" cx={p.cx} cy={p.cy} r={4} fill="var(--card)" stroke="var(--brand)" strokeWidth={2} />
                      ) : (
                        <g key={`none-${p.index}`} />
                      )
                    }
                    activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 2 }}
                  />
                )}
              </AreaChart>
            </ResponsiveContainer>
            {partial && <p className="mt-1 text-xs text-muted-foreground">Dashed: {monthName(story.points[n - 1].month)} so far</p>}
          </div>
        )}
      </div>
    </DeskCard>
  );
}
