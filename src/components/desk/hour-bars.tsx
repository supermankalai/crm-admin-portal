import type { CSSProperties } from "react";

type Hour = { hour: number; today: number; usual: number };

const hourLabel = (h: number) => (h === 0 ? "12 AM" : h < 12 ? `${h} AM` : h === 12 ? "12 PM" : `${h - 12} PM`);

/**
 * Check-ins per hour on the dark hero: today's bars in the gym's colour grow up in turn over a
 * faint "usual day" silhouette. The current hour is drawn at full strength.
 */
export function HourBars({ hours, nowHour, weekday, hasUsual }: { hours: Hour[]; nowHour: number; weekday: string; hasUsual: boolean }) {
  const max = Math.max(1, ...hours.map((h) => Math.max(h.today, h.usual)));
  const pct = (n: number) => `${Math.max(4, Math.round((n / max) * 100))}%`;
  const busiest = hours.reduce<Hour | null>((best, h) => (h.today > (best?.today ?? 0) ? h : best), null);
  const summary = busiest
    ? `Check-ins by hour today. Busiest so far was ${hourLabel(busiest.hour)} with ${busiest.today}.${hasUsual ? ` Fainter bars show a usual ${weekday}.` : ""}`
    : "No check-ins yet today.";
  const first = hours[0]?.hour ?? 0;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <p className="type-label text-hero-muted">Check-ins by hour</p>
        <div className="flex gap-4 text-xs text-hero-muted" aria-hidden>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-[2px]" style={{ background: "var(--hero-bar)" }} />
            Today
          </span>
          {hasUsual && (
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-[2px] bg-white/20" />
              Usual {weekday}
            </span>
          )}
        </div>
      </div>
      <div role="img" aria-label={summary} className="relative mt-4 flex h-[88px] items-end gap-[3px] sm:gap-[5px]">
        {hours.map((h, i) => (
          // Each hour is a slot; the bar inside is capped at 24px so the band keeps some air.
          <div key={h.hour} className="relative flex h-full flex-1 items-end justify-center">
            <div className="relative flex h-full w-full max-w-6 items-end">
              {h.usual > 0 && <div className="absolute inset-x-0 bottom-0 rounded-t-[4px] bg-white/12" style={{ height: pct(h.usual) }} />}
              {h.today > 0 && (
                <div
                  className={`relative w-full animate-bar-grow rounded-t-[4px] ${h.hour === nowHour ? "" : "opacity-90"}`}
                  style={{ height: pct(h.today), background: "var(--hero-bar)", "--i": i } as CSSProperties}
                />
              )}
            </div>
          </div>
        ))}
        {!busiest && <p className="absolute inset-x-0 bottom-6 text-center text-[13px] text-hero-muted">The first check-in of the day will show up here.</p>}
      </div>
      <div aria-hidden className="mt-2 flex gap-[3px] sm:gap-[5px]">
        {hours.map((h) => (
          <span key={h.hour} className="flex min-w-0 flex-1 justify-center text-[11px] whitespace-nowrap text-hero-muted">
            {(h.hour - first) % 3 === 0 ? hourLabel(h.hour) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}
