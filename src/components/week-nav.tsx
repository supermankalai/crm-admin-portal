import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Previous / next around the shown dates, and a way back to the current week when elsewhere.
 * All links, so the address keeps the week and any filters.
 */
export function WeekNav({
  label,
  prevHref,
  nextHref,
  currentHref,
  isCurrent,
  unit = "week",
  currentLabel = "This week",
  alwaysShowCurrent = false,
}: {
  label: string;
  prevHref: string;
  nextHref: string;
  currentHref: string;
  isCurrent: boolean;
  unit?: string;
  currentLabel?: string;
  /** Keep the jump-back button on the current period too (e.g. "Today" scrolls to today's column). */
  alwaysShowCurrent?: boolean;
}) {
  const arrow = "grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";
  return (
    <nav aria-label={`Choose ${unit}`} className="flex flex-wrap items-center gap-2">
      <div className="flex items-center rounded-full border bg-card p-1 shadow-xs">
        <Link href={prevHref} aria-label={`Previous ${unit}`} className={arrow}>
          <ChevronLeft className="size-4" aria-hidden />
        </Link>
        <span className="px-2 text-sm font-semibold whitespace-nowrap tabular-nums">{label}</span>
        <Link href={nextHref} aria-label={`Next ${unit}`} className={arrow}>
          <ChevronRight className="size-4" aria-hidden />
        </Link>
      </div>
      {(alwaysShowCurrent || !isCurrent) && (
        <Button asChild variant="outline" size="sm" className="rounded-full">
          <Link href={currentHref}>{currentLabel}</Link>
        </Button>
      )}
    </nav>
  );
}
