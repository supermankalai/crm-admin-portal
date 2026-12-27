import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A content panel in the new style: a rounded card with an optional title row (title, short line,
 * action on the right). `body`: "padded" for text and lists, "chart" for charts (less side padding,
 * axes bring their own), "flush" for tables, whose first and last columns line up with the title.
 */
export function Panel({
  title,
  description,
  action,
  body = "padded",
  className,
  children,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  body?: "padded" | "chart" | "flush";
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("min-w-0 overflow-hidden rounded-[22px] border bg-card shadow-card", className)}>
      {(title || action) && (
        <div className={cn("flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-5 sm:px-6", body === "flush" && "pb-3")}>
          <div className="min-w-0">
            {title && <h2 className="type-section">{title}</h2>}
            {description && <p className="mt-1 text-[13px] text-muted-foreground">{description}</p>}
          </div>
          {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
        </div>
      )}
      <div
        className={cn(
          body === "flush" && "[&_tr>*:first-child]:pl-5 [&_tr>*:last-child]:pr-5 sm:[&_tr>*:first-child]:pl-6 sm:[&_tr>*:last-child]:pr-6",
          body === "chart" && "px-3 pt-4 pb-5 sm:px-4",
          body === "padded" && cn("px-5 pb-5 sm:px-6", title || action ? "pt-4" : "pt-5")
        )}
      >
        {children}
      </div>
    </section>
  );
}
