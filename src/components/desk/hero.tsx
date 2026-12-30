import type { CSSProperties } from "react";
import Link from "next/link";
import type { Tone } from "@/domain/desk";
import { formatMoneyWhole } from "@/domain/money";
import { cn } from "@/lib/utils";
import { CountUp } from "./count-up";
import { HourBars } from "./hour-bars";

/**
 * Font size for a hero figure: as large as the design allows (--fig-max), but small enough for the
 * whole figure to fit its column, so "₹60,000" or "₹1,20,000" is never cut to "₹14,…".
 * Figures are about 0.75em a character (the ₹ sign wider); 0.8 leaves room; cqi is the column's width.
 */
function figureSize(f: { value: number; currency?: string }): string {
  const text = f.currency ? formatMoneyWhole(f.value, f.currency) : f.value.toLocaleString("en-IN");
  return `min(var(--fig-max), ${(100 / (Math.max(text.length, 3) * 0.8)).toFixed(1)}cqi)`;
}

/** "New members in December": the count, joins by week of the month, and how it compares with last month. */
export type HeroJoins = { month: string; days: number; value: number; weeks: number[]; currentWeek: number; note: { text: string; tone: Tone }; active: number };

export type HeroFigure = { label: string; value: number; currency?: string; note: string; tone: Tone; link?: { href: string; label: string } };

// Note colours tuned for the dark hero surface.
const TONE: Record<Tone, string> = {
  good: "text-[#5DD6A6]",
  warn: "text-[#F7B55E]",
  bad: "text-[#FF8FA8]",
  muted: "text-hero-muted",
};

/** The Desk's dark opening card: greeting, three live figures, new members this month and today's hours. */
export function DeskHero({
  dateLabel,
  greeting,
  updatedAt,
  figures,
  joins,
  hours,
}: {
  dateLabel: string;
  greeting: string;
  updatedAt: string;
  figures: HeroFigure[];
  joins: HeroJoins;
  hours: { hours: { hour: number; today: number; usual: number }[]; nowHour: number; weekday: string; hasUsual: boolean };
}) {
  return (
    <section
      aria-labelledby="desk-title"
      className="relative isolate animate-rise-in overflow-hidden rounded-[26px] bg-hero p-6 text-hero-foreground shadow-[0_28px_56px_-28px_rgb(16_24_40/55%)] sm:p-8"
      style={{ "--i": 0, "--hero-bar": "color-mix(in oklch, var(--brand) 82%, white)" } as CSSProperties}
    >
      <div aria-hidden className="pointer-events-none absolute -top-28 -right-20 -z-10 size-96 rounded-full opacity-25 blur-3xl" style={{ background: "var(--brand)" }} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_250px] lg:items-end">
        <div className="min-w-0">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div>
              <p className="text-sm text-hero-muted">{dateLabel}</p>
              <h1 id="desk-title" className="type-title mt-2 text-hero-foreground">
                {greeting}
              </h1>
            </div>
            <p className="inline-flex items-center gap-2 text-[13px] text-hero-muted">
              <span aria-hidden className="size-2 animate-live rounded-full bg-[#5DD6A6]" />
              Live, updated {updatedAt}
            </p>
          </div>

          <dl className="mt-8 grid gap-6 sm:grid-cols-3 sm:gap-0">
            {figures.map((f, i) => (
              <div key={f.label} className={cn("@container min-w-0", i > 0 && "sm:border-l sm:border-white/10 sm:pl-7", i < figures.length - 1 && "sm:pr-7")}>
                <dt className="type-label text-hero-muted">{f.label}</dt>
                <dd className="type-fig mt-3 truncate [--fig-max:2.75rem] lg:[--fig-max:3.25rem]" style={{ fontSize: figureSize(f) }}>
                  <CountUp value={f.value} currency={f.currency} />
                </dd>
                <dd className={cn("mt-2.5 text-[13px] leading-snug", TONE[f.tone])}>
                  {f.note}
                  {f.link && (
                    <>
                      {" "}
                      <Link href={f.link.href} className="font-semibold text-hero-foreground underline decoration-white/30 underline-offset-4 hover:decoration-white">
                        {f.link.label}
                      </Link>
                    </>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <JoinsPanel {...joins} />
      </div>

      <div className="mt-8 border-t border-white/10 pt-6">
        <HourBars {...hours} />
      </div>
    </section>
  );
}

function JoinsPanel({ month, days, value, weeks, currentWeek, note, active }: HeroJoins) {
  const most = Math.max(1, ...weeks);
  return (
    <div className="rounded-[18px] border border-white/12 bg-white/[0.06] p-4 sm:p-5">
      <p className="type-label text-hero-muted">New members in {month}</p>
      <div className="mt-2 flex items-end justify-between gap-4">
        <p className="type-fig text-[2.75rem] leading-none lg:text-[3.25rem]">
          <CountUp value={value} />
        </p>
        <ul aria-label={`By week: ${weeks.join(", ")}`} className="flex h-11 items-end gap-1.5">
          {weeks.map((n, i) => (
            <li
              key={i}
              title={`${month} ${i * 7 + 1}–${Math.min(i * 7 + 7, days)}: ${n} joined`}
              className="w-3 rounded-[4px]"
              style={{
                height: i > currentWeek ? "8%" : `${Math.max(8, Math.round((n / most) * 100))}%`,
                background: i > currentWeek ? "rgb(255 255 255 / 10%)" : "var(--hero-bar)",
                opacity: i < currentWeek ? 0.55 : 1,
              }}
            />
          ))}
        </ul>
      </div>
      <p className={cn("mt-2.5 text-[13px] leading-snug", TONE[note.tone])}>{note.text}</p>
      <p className="mt-0.5 text-[13px] leading-snug text-hero-muted">{active.toLocaleString("en-IN")} active members in all</p>
    </div>
  );
}
