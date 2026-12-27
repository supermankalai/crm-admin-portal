import type { ReactNode } from "react";
import type { RowTone } from "@/domain/member-list";
import { cn } from "@/lib/utils";

const DOT: Record<RowTone, string> = {
  good: "bg-good",
  warn: "bg-warn",
  bad: "bg-bad",
  info: "bg-ring",
  neutral: "bg-muted-foreground/45",
};

/** A status as a coloured dot followed by words (never colour alone). */
export function StatusDot({ tone, children, className }: { tone: RowTone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[12.5px] whitespace-nowrap text-muted-foreground", className)}>
      <span aria-hidden className={cn("size-[7px] shrink-0 rounded-full", DOT[tone])} />
      {children}
    </span>
  );
}
