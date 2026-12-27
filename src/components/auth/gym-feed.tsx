import type { CSSProperties } from "react";
import { CalendarCheck, Fingerprint, IndianRupee, UserPlus } from "lucide-react";
import { cn } from "@/lib/utils";

/** What a gym's morning looks like in GymPilot. Illustrative only; no real members. */
const EVENTS = [
  { icon: Fingerprint, title: "Arjun checked in", detail: "Fingerprint at the front door", chip: "bg-good/20 text-good" },
  { icon: IndianRupee, title: "₹1,500 paid online", detail: "Monthly plan renewed in the app", chip: "bg-brand/20 text-brand" },
  { icon: CalendarCheck, title: "Yoga at 7 AM", detail: "12 of 15 spots booked", chip: "bg-ring/20 text-ring" },
  { icon: UserPlus, title: "New lead from Instagram", detail: "Weight loss, mornings", chip: "bg-white/10 text-hero-foreground" },
] as const;

/** Older cards fade towards the bottom, where they slide out. */
const FADE: CSSProperties = {
  maskImage: "linear-gradient(to bottom, #000 45%, transparent)",
  WebkitMaskImage: "linear-gradient(to bottom, #000 45%, transparent)",
};

/**
 * The sign-in page's animation: a live feed of gym activity. Each card slides in at the top, moves
 * down a place every 2.5 s and slides out under the fade at the bottom (globals.css, .gf-*). With reduced motion the
 * first three cards simply sit still. Decorative, so hidden from assistive technology.
 */
export function GymFeed({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("relative h-[204px] w-full max-w-[380px] overflow-hidden", className)} style={FADE}>
      {EVENTS.map((e, i) => (
        <div
          key={e.title}
          data-slot={i}
          className="gf-card absolute inset-x-0 top-0 flex h-[60px] items-center gap-3 rounded-[16px] border border-white/10 bg-white/[0.06] px-3.5"
          style={{ "--slot": i, animationDelay: `${-2.5 * i}s` } as CSSProperties}
        >
          <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", e.chip)}>
            <e.icon className="size-[18px]" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-hero-foreground">{e.title}</span>
            <span className="block truncate text-xs text-hero-muted">{e.detail}</span>
          </span>
        </div>
      ))}
    </div>
  );
}
