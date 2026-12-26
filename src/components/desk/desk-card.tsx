import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A Desk panel: titled section that rises in after the hero (`index` sets its turn). */
export function DeskCard({
  id,
  title,
  aside,
  index = 1,
  className,
  children,
}: {
  id: string;
  title: ReactNode;
  aside?: ReactNode;
  index?: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn("min-w-0 animate-rise-in rounded-[22px] border bg-card text-card-foreground shadow-card", className)}
      style={{ "--i": index } as CSSProperties}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 pt-5 pb-2 sm:px-6">
        <h2 id={id} className="type-section">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
