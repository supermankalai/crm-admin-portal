import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { JoinCallButton, placeLabel } from "@/components/live/live-ui";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { WeekNav } from "@/components/week-nav";
import { weekDays, weekStart } from "@/domain/classes";
import { classFill } from "@/domain/classes-view";
import { addDays, isDateString, localDate, localTime } from "@/domain/dates";
import { hasVideoRoom } from "@/domain/live";
import { cn } from "@/lib/utils";
import { todayFor } from "@/server/services/members/shared";
import { mySchedule } from "@/server/services/staff";
import { hasPermission, requireGymAccess } from "@/server/tenant";

export const metadata: Metadata = { title: "My schedule" };

const SHORT = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const WEEKDAY = new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "UTC" });
const DAY = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
const utc = (d: string) => new Date(`${d}T00:00:00Z`);

export default async function SchedulePage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<{ week?: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "schedule.view")) return <AccessDenied what="schedules" />;
  const sp = await searchParams;
  const today = todayFor(ctx);
  const monday = weekStart(sp.week && isDateString(sp.week) ? sp.week : today);
  const { shifts, classes, pts } = await mySchedule(ctx, monday);
  const tz = ctx.gym.timezone;
  const slug = ctx.gym.slug;
  const base = `${gymBase(slug)}/schedule`;
  const time = (d: Date) => localTime(d, tz);

  return (
    <>
      <PageHeader
        title="My schedule"
        description="Your shifts, the classes you teach and your personal training sessions this week."
        actions={
          ctx.staffId ? (
            <Button asChild variant="outline">
              <Link href={`${gymBase(slug)}/staff/${ctx.staffId}`}>My profile</Link>
            </Button>
          ) : undefined
        }
      />
      <div className="mb-6">
        <WeekNav
          label={`${SHORT.format(utc(monday))} – ${SHORT.format(utc(addDays(monday, 6)))}`}
          prevHref={`${base}?week=${addDays(monday, -7)}`}
          nextHref={`${base}?week=${addDays(monday, 7)}`}
          currentHref={base}
          isCurrent={monday === weekStart(today)}
        />
      </div>
      <div className="grid grid-cols-1 gap-3">
        {weekDays(monday).map((day, i) => {
          const onDay = (d: Date) => localDate(d, tz) === day;
          const row = "flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0";
          const what = "order-last min-w-0 basis-full truncate sm:order-none sm:flex-1 sm:basis-auto";
          const span = (from: Date, to: Date) => (
            <span className="type-fig shrink-0 tabular-nums sm:w-28">
              {time(from)}–{time(to)}
            </span>
          );
          // Shifts, classes and PT sessions in one list, in the order they happen.
          const rows: { at: number; node: ReactNode }[] = [
            ...shifts.filter((s) => onDay(s.startsAt)).map((s) => ({
              at: s.startsAt.getTime(),
              node: (
                <li key={s.id} className={row}>
                  {span(s.startsAt, s.endsAt)}
                  <span className={what}>{s.location.name}</span>
                  <StatusDot tone="neutral" className="ml-auto sm:ml-0">Shift</StatusDot>
                </li>
              ),
            })),
            ...classes.filter((c) => onDay(c.startsAt)).map((c) => {
              const cancelled = c.status === "CANCELLED";
              const fill = classFill(c._count.bookings, c.capacity, cancelled);
              return {
                at: c.startsAt.getTime(),
                node: (
                  <li key={c.id} className={row}>
                    {span(c.startsAt, c.endsAt)}
                    <Link href={`${gymBase(slug)}/classes/${c.id}`} className={cn(what, "flex items-center gap-2.5 hover:underline", cancelled && "opacity-65")}>
                      <span className="h-5 w-1 shrink-0 rounded-full" style={{ backgroundColor: c.classType.color }} aria-hidden />
                      <span className="min-w-0 truncate">
                        <span className={cn("font-medium", cancelled && "line-through")}>{c.classType.name}</span>
                        <span className="text-muted-foreground">, {placeLabel(c.deliveryMode, c.room?.name)}</span>
                      </span>
                    </Link>
                    <StatusDot tone={fill.tone} className="ml-auto sm:ml-0">
                      {cancelled ? "Cancelled" : `${c._count.bookings}/${c.capacity} booked`}
                    </StatusDot>
                    {c.status === "SCHEDULED" && hasVideoRoom(c.deliveryMode) && <JoinCallButton gymSlug={slug} kind="class" sessionId={c.id} startsAt={c.startsAt} endsAt={c.endsAt} timeZone={tz} />}
                  </li>
                ),
              };
            }),
            ...pts.filter((p) => onDay(p.startsAt)).map((p) => ({
              at: p.startsAt.getTime(),
              node: (
                <li key={p.id} className={row}>
                  {span(p.startsAt, p.endsAt)}
                  <span className={what}>
                    <span className="font-medium">
                      {p.member.firstName} {p.member.lastName}
                    </span>
                    {p.focus && <span className="text-muted-foreground">, {p.focus}</span>}
                  </span>
                  <StatusDot tone="info" className="ml-auto sm:ml-0">
                    {p.deliveryMode === "ONLINE" ? "PT, online" : "PT"}
                  </StatusDot>
                  {p.status === "SCHEDULED" && p.deliveryMode === "ONLINE" && <JoinCallButton gymSlug={slug} kind="pt" sessionId={p.id} startsAt={p.startsAt} endsAt={p.endsAt} timeZone={tz} />}
                </li>
              ),
            })),
          ].sort((x, y) => x.at - y.at);
          const isToday = day === today;
          return (
            <section
              key={day}
              aria-label={DAY.format(utc(day))}
              className={cn(
                "animate-row-in grid min-w-0 gap-x-6 gap-y-3 rounded-[22px] border px-5 py-4 sm:grid-cols-[9rem_1fr] sm:px-6",
                isToday ? "bg-card shadow-card ring-1 ring-foreground/10" : rows.length === 0 ? "bg-muted/45" : "bg-card shadow-card"
              )}
              style={{ "--i": i } as CSSProperties}
            >
              <h2 className="flex items-baseline gap-2 sm:flex-col sm:gap-0.5">
                <span className="type-fig text-2xl">{utc(day).getUTCDate()}</span>
                <span className="text-sm text-muted-foreground">
                  {WEEKDAY.format(utc(day))}
                  {isToday && <span className="ml-2 rounded-full bg-foreground px-2 py-0.5 text-xs font-medium text-background sm:mt-1 sm:ml-0 sm:inline-block">Today</span>}
                </span>
              </h2>
              {rows.length === 0 ? <p className="self-center text-sm text-muted-foreground">Nothing scheduled.</p> : <ul className="min-w-0 divide-y text-sm">{rows.map((r) => r.node)}</ul>}
            </section>
          );
        })}
      </div>
    </>
  );
}
