import type { Tone } from "@/domain/desk";
import { cn } from "@/lib/utils";
import { CountUp } from "./count-up";
import { DeskCard } from "./desk-card";

const TONE: Record<Tone, string> = { good: "text-good-text", warn: "text-warn-text", bad: "text-bad-text", muted: "text-muted-foreground" };

/** A single big figure with one line of context, e.g. "December so far". */
export function FigureCard({
  id,
  title,
  value,
  currency,
  note,
  tone = "muted",
  index,
  className,
}: {
  id: string;
  title: string;
  value: number;
  currency?: string;
  note: string;
  tone?: Tone;
  index: number;
  className?: string;
}) {
  return (
    <DeskCard id={id} title={title} index={index} className={className}>
      <div className="px-5 pb-6 sm:px-6">
        <p className="type-fig mt-1 truncate text-[2.75rem]">
          <CountUp value={value} currency={currency} />
        </p>
        <p className={cn("mt-2.5 text-[13px] leading-snug", TONE[tone])}>{note}</p>
      </div>
    </DeskCard>
  );
}
