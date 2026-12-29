import { cn } from "@/lib/utils";

export type LineFigure = { value: string; label: string };

/** A page's key numbers as one thin line ("3 classes this week · 0 of 34 spots booked"), in place of a row of cards. */
export function FigureLine({ label, items, className }: { label: string; items: LineFigure[]; className?: string }) {
  return (
    <ul aria-label={label} className={cn("flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground", className)}>
      {items.map((f) => (
        <li key={f.label}>
          <span className="font-semibold text-foreground tabular-nums">{f.value}</span> {f.label}
        </li>
      ))}
    </ul>
  );
}
