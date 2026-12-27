import type { CSSProperties } from "react";
import { CalendarCheck, Dumbbell, Fingerprint, IndianRupee } from "lucide-react";
import { cn } from "@/lib/utils";

/** What GymPilot does, as product features: no members, names or amounts on a public page. */
const FEATURES = [
  { icon: Fingerprint, title: "Fingerprint and face check-in", detail: "Attendance marks itself at the door", chip: "bg-good/20 text-good", motion: "scan" },
  { icon: CalendarCheck, title: "Class bookings with waitlists", detail: "Members book a spot from their phone", chip: "bg-ring/20 text-ring", motion: "gf-icon-pop" },
  { icon: Dumbbell, title: "Workout plans and personal training", detail: "Trainers track every client's progress", chip: "bg-white/10 text-hero-foreground", motion: "gf-icon-lift" },
  { icon: IndianRupee, title: "Memberships, invoices and dues", detail: "Know who to call before they lapse", chip: "bg-brand/20 text-brand", motion: "gf-icon-flip" },
] as const;

/** Older cards fade towards the bottom, where they slide out. */
const FADE: CSSProperties = {
  maskImage: "linear-gradient(to bottom, #000 45%, transparent)",
  WebkitMaskImage: "linear-gradient(to bottom, #000 45%, transparent)",
};

/**
 * The sign-in page's feature cards. Every 2.5 s the stack slides down a place: a card enters at the
 * top and the oldest slides out under the fade (globals.css, .gf-*). Each icon has its own small
 * motion (a fingerprint scan, a tick that pops, a lift, a coin flip). With reduced motion the first
 * three cards sit still. Decorative, so hidden from assistive technology.
 */
export function FeatureCards({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("relative h-[204px] w-full max-w-[400px] overflow-hidden", className)} style={FADE}>
      {FEATURES.map((f, i) => (
        <div
          key={f.title}
          data-slot={i}
          className="gf-card absolute inset-x-0 top-0 flex h-[60px] items-center gap-3 rounded-[16px] border border-white/10 bg-[color-mix(in_oklab,var(--hero)_88%,white)] px-3.5"
          style={{ "--slot": i, animationDelay: `${-2.5 * i}s` } as CSSProperties}
        >
          <span className={cn("relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-full", f.chip)}>
            <f.icon className={cn("size-[18px]", f.motion !== "scan" && f.motion)} />
            {f.motion === "scan" && <span className="gf-scan absolute inset-x-2 top-2 h-[2px] rounded-full bg-current" />}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-hero-foreground">{f.title}</span>
            <span className="block truncate text-xs text-hero-muted">{f.detail}</span>
          </span>
        </div>
      ))}
    </div>
  );
}
