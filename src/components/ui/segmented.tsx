"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useSlidingPill } from "@/components/motion/use-sliding-pill";
import { cn } from "@/lib/utils";

export type SegmentedItem = { key: string; label: ReactNode; href?: string; count?: number };

/**
 * A row of chips with an ink pill that slides to the chosen one. Items with an href are links
 * (filters kept in the address, `aria-current`); items without are buttons (`aria-pressed`).
 */
export function Segmented({
  label,
  items,
  active,
  onSelect,
  className,
}: {
  label: string;
  items: SegmentedItem[];
  active: string | null;
  onSelect?: (key: string) => void;
  className?: string;
}) {
  const { register, pill } = useSlidingPill(active);
  const links = items.some((i) => i.href);
  const Wrapper = links ? "nav" : "div";

  return (
    <Wrapper aria-label={label} role={links ? undefined : "group"} className={cn("shrink-0", className)}>
      <div className="relative flex flex-wrap gap-0.5">
        {pill && (
          <span
            aria-hidden
            className="absolute top-0 left-0 rounded-full bg-primary transition-[transform,width,height] duration-300 ease-[cubic-bezier(.2,.7,.2,1)]"
            style={{ width: pill.w, height: pill.h, transform: `translate(${pill.x}px, ${pill.y}px)` }}
          />
        )}
        {items.map((item) => {
          const on = item.key === active;
          const cls = cn(
            "relative inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold whitespace-nowrap transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
            on ? "text-primary-foreground" : "text-muted-foreground hover:bg-black/5 hover:text-foreground dark:hover:bg-white/5",
            on && !pill && "bg-primary"
          );
          const body = (
            <>
              {item.label}
              {item.count !== undefined && <span className={cn("tabular-nums", on ? "opacity-75" : "opacity-80")}>{item.count.toLocaleString("en-IN")}</span>}
            </>
          );
          return item.href ? (
            <Link key={item.key} ref={register(item.key)} href={item.href} scroll={false} aria-current={on ? "page" : undefined} className={cls}>
              {body}
            </Link>
          ) : (
            <button key={item.key} ref={register(item.key)} type="button" aria-pressed={on} onClick={() => onSelect?.(item.key)} className={cls}>
              {body}
            </button>
          );
        })}
      </div>
    </Wrapper>
  );
}
