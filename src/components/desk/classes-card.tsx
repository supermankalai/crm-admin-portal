import Link from "next/link";
import { Fragment } from "react";
import type { Dashboard } from "@/server/services/dashboard";
import { cn } from "@/lib/utils";
import { DeskCard } from "./desk-card";

type Session = Dashboard["classesToday"][number];

/** Today's timetable read top to bottom, with a "Now" line between what's done and what's next. */
export function ClassesCard({
  sessions,
  base,
  timeZone,
  now,
  ownOnly,
  index,
  className,
}: {
  sessions: Session[];
  base: string;
  timeZone: string;
  now: number;
  ownOnly: boolean;
  index: number;
  className?: string;
}) {
  const fmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  const started = sessions.filter((s) => s.startsAt.getTime() <= now).length;
  // The "Now" line goes after the last class that has started, once at least one has.
  const nowAt = started > 0 ? started : -1;

  return (
    <DeskCard
      id="desk-classes"
      title={ownOnly ? "My classes today" : "Classes today"}
      index={index}
      className={className}
      aside={
        <Link href={`${base}/classes`} className="text-[13px] font-semibold text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          Timetable
        </Link>
      }
    >
      {sessions.length === 0 ? (
        <p className="my-auto px-5 pt-2 pb-6 text-sm text-muted-foreground sm:px-6">{ownOnly ? "You have no classes today." : "No classes on the timetable today."}</p>
      ) : (
        <ol className="px-5 pb-3 sm:px-6">
          {sessions.map((s, i) => {
            const done = s.endsAt.getTime() <= now;
            const live = !done && s.startsAt.getTime() <= now;
            const [clock, period] = fmt.format(s.startsAt).split(/\s/);
            const full = s.booked >= s.capacity;
            return (
              <Fragment key={s.id}>
                {i === nowAt && <NowLine />}
                <li className={cn("flex items-center gap-4 py-3", i > 0 && i !== nowAt && "border-t border-border/70", done && "text-muted-foreground")}>
                  <span className="type-fig w-[92px] shrink-0 text-2xl whitespace-nowrap tabular-nums">
                    {clock}
                    <span className="text-xs tracking-normal"> {period}</span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <Link href={`${base}/classes/${s.id}`} className="flex items-center gap-2 font-semibold underline-offset-4 hover:underline">
                      <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                      <span className="truncate">{s.name}</span>
                    </Link>
                    <div className="truncate text-[12.5px] text-muted-foreground">
                      {s.trainer}
                      {done ? `, ${s.booked} booked` : ""}
                    </div>
                    {!done && (
                      <div className="mt-2 h-1 overflow-hidden rounded-full bg-secondary" aria-hidden>
                        <div className="h-full rounded-full bg-primary" style={{ width: `${s.capacity ? Math.min(100, Math.round((s.booked / s.capacity) * 100)) : 0}%` }} />
                      </div>
                    )}
                  </div>
                  <span className={cn("shrink-0 text-[12.5px]", !done && "text-muted-foreground", full && !done && "font-semibold text-foreground")}>
                    {done ? "Done" : live ? "On now" : full ? "Full" : `${s.booked} of ${s.capacity}`}
                  </span>
                </li>
              </Fragment>
            );
          })}
          {nowAt === sessions.length && <NowLine />}
        </ol>
      )}
    </DeskCard>
  );
}

function NowLine() {
  return (
    <li className="flex items-center gap-2.5 py-1.5">
      <span className="text-xs font-semibold text-foreground">Now</span>
      <span aria-hidden className="h-px flex-1 bg-brand" />
      <span aria-hidden className="size-[7px] rounded-full bg-brand" />
    </li>
  );
}
