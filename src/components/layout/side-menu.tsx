import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The slim menu on the left of a section on wide screens (xl and up): the section's pages, or a
 * page's own views (the members list's filters). Smaller screens show the same choices as chips
 * above the page instead.
 */
export function SideMenu({ label, heading, className, children }: { label: string; heading?: string; className?: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className={cn("hidden w-[216px] shrink-0 flex-col gap-0.5 xl:sticky xl:top-[84px] xl:flex print:hidden", className)}>
      {heading && <p className="px-3 pt-1 pb-2.5 text-[13px] font-medium text-muted-foreground">{heading}</p>}
      {children}
    </nav>
  );
}

/** A heading over a run of items (Grow: Find members, Talk to members, Sell more). */
export function SideMenuGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="mt-3 flex flex-col gap-0.5 first:mt-0">
      <p aria-hidden className="px-3 pb-1.5 text-xs font-medium text-muted-foreground">
        {label}
      </p>
      {children}
    </div>
  );
}

/** Classes for one item, a link or a button: the open one is a raised card. */
export function sideMenuItemClass(active: boolean): string {
  return cn(
    "flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-left text-sm transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
    active ? "bg-card font-semibold text-foreground shadow-card" : "text-muted-foreground hover:bg-black/[0.04] hover:text-foreground dark:hover:bg-white/5"
  );
}

/** The small square in front of an item's label: an icon, or a coloured dot. */
export function SideMenuMark({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <span
      aria-hidden
      className={cn("grid size-7 shrink-0 place-items-center rounded-[9px] [&_svg]:size-4", active ? "bg-brand/12 text-brand" : "bg-muted text-muted-foreground")}
    >
      {children}
    </span>
  );
}
