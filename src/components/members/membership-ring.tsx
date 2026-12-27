import type { CSSProperties } from "react";
import type { RowTone } from "@/domain/member-list";

const STROKE: Record<RowTone, string> = {
  good: "var(--good)",
  warn: "var(--warn)",
  bad: "var(--bad)",
  info: "var(--ring)",
  neutral: "var(--muted-foreground)",
};

const R = 48;
const C = 2 * Math.PI * R;

/** Days left of a membership as a ring that draws round on load, with the number in the middle. */
export function MembershipRing({ left, total, tone }: { left: number; total: number; tone: RowTone }) {
  const fraction = total > 0 ? Math.min(Math.max(left / total, 0), 1) : 0;
  const unit = left === 1 ? "day left" : "days left";
  return (
    <div className="relative size-[120px] shrink-0">
      <svg viewBox="0 0 120 120" className="size-full" role="img" aria-label={`${left} ${unit} of ${total}`}>
        <circle cx="60" cy="60" r={R} fill="none" stroke="var(--muted)" strokeWidth="10" />
        {fraction > 0 && (
          <circle
            cx="60"
            cy="60"
            r={R}
            fill="none"
            stroke={STROKE[tone]}
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - fraction)}
            transform="rotate(-90 60 60)"
            className="animate-ring-draw"
            style={{ "--ring-from": C } as CSSProperties}
          />
        )}
      </svg>
      <div aria-hidden className="absolute inset-0 grid place-content-center text-center">
        <span className="type-fig text-[2.5rem]">{left}</span>
        <span className="mt-0.5 text-xs text-muted-foreground">{unit}</span>
      </div>
    </div>
  );
}
