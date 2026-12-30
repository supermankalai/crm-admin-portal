import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { CalendarDays, Plus, Settings2 } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { placeLabel } from "@/components/live/live-ui";
import { EmptyState } from "@/components/empty-state";
import { FigureLine } from "@/components/figure-line";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { UpgradeNotice } from "@/components/upgrade-notice";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { WeekNav } from "@/components/week-nav";
import { weekDays, weekStart } from "@/domain/classes";
import { classFill, classRowStatus, weekSegments } from "@/domain/classes-view";
import { addDays, isDateString, localTime } from "@/domain/dates";
import { featureMessage } from "@/domain/plan-limits";
import { cn } from "@/lib/utils";
import { hasFeature, planLimitsOf } from "@/server/plan/limits";
import { listClassSetup } from "@/server/services/classes/setup";
import { listWeek, ownSessionsOnly } from "@/server/services/classes/sessions";
import { todayFor } from "@/server/services/members/shared";
import { hasPermission, requireGymAccess } from "@/server/tenant";

export const metadata: Metadata = { title: "Classes" };

const SHORT = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const WEEKDAY = new Intl.DateTimeFormat("en-IN", { weekday: "short", timeZone: "UTC" });
const DAY = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const utc = (d: string) => new Date(`${d}T00:00:00Z`);
const LONG_WEEKDAY = new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "UTC" });
/** "Tuesday 29", for the folded empty days. */
const dayName = (d: string) => `${LONG_WEEKDAY.format(utc(d))} ${utc(d).getUTCDate()}`;
/** "3 classes", "1 class", "1 cancelled" (a day whose only class was called off), "No classes". */
const dayCount = (going: number, all: number) => (going ? `${going} ${going === 1 ? "class" : "classes"}` : all ? `${all} cancelled` : "No classes");
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

export default async function ClassesPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<{ week?: string; trainer?: string; location?: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "classes.view")) return <AccessDenied what="classes" />;
  const sp = await searchParams;
  const today = todayFor(ctx);
  const monday = weekStart(sp.week && isDateString(sp.week) ? sp.week : today);
  const own = ownSessionsOnly(ctx);
  const [sessions, setup] = await Promise.all([listWeek(ctx, monday, { trainerId: own ? undefined : sp.trainer || undefined, locationId: sp.location || undefined }), listClassSetup(ctx)]);
  const days = weekDays(monday);
  const base = `${gymBase(ctx.gym.slug)}/classes`;
  const q = (week: string) => `${base}?week=${week}${sp.trainer ? `&trainer=${sp.trainer}` : ""}${sp.location ? `&location=${sp.location}` : ""}`;
  const canManage = hasPermission(ctx, "classes.manage") && ctx.access.writable && !ctx.supportSessionId;
  const tz = ctx.gym.timezone;
  const now = new Date(); // server component: once per request

  // The week at a glance, from classes that go ahead.
  const running = sessions.filter((s) => s.status !== "CANCELLED");
  const booked = running.reduce((sum, s) => sum + s.booked, 0);
  const spots = running.reduce((sum, s) => sum + s.capacity, 0);
  const waiting = running.reduce((sum, s) => sum + s.waitlisted, 0);
  const full = running.filter((s) => s.capacity > 0 && s.booked >= s.capacity).length;

  return (
    <>
      <PageHeader
        title={own ? "My classes" : "Classes"}
        toolbar={
          <>
            <WeekNav
              label={`${SHORT.format(utc(monday))} – ${SHORT.format(utc(addDays(monday, 6)))}`}
              prevHref={q(addDays(monday, -7))}
              nextHref={q(addDays(monday, 7))}
              currentHref={`${q(weekStart(today))}#today`}
              isCurrent={monday === weekStart(today)}
              currentLabel="Today"
              alwaysShowCurrent
            />
            {!own && (
              <form className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="week" value={monday} />
                <NativeSelect name="trainer" defaultValue={sp.trainer ?? ""} className="w-40" aria-label="Filter by trainer">
                  <option value="">All trainers</option>
                  {setup.trainers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </NativeSelect>
                {setup.locations.length > 1 && (
                  <NativeSelect name="location" defaultValue={sp.location ?? ""} className="w-40" aria-label="Filter by location">
                    <option value="">All locations</option>
                    {setup.locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </NativeSelect>
                )}
                <Button type="submit" variant="secondary">
                  Show classes
                </Button>
                {(sp.trainer || sp.location) && (
                  <Button asChild variant="ghost">
                    <Link href={`${base}?week=${monday}`}>Clear</Link>
                  </Button>
                )}
              </form>
            )}
          </>
        }
        actions={
          canManage && (
            <>
              <Button asChild variant="outline">
                <Link href={`${base}/setup`}>
                  <Settings2 aria-hidden /> Class types &amp; rooms
                </Link>
              </Button>
              <Button asChild>
                <Link href={`${base}/new`}>
                  <Plus aria-hidden /> Schedule class
                </Link>
              </Button>
            </>
          )
        }
      />
      {!hasFeature(ctx, "classBookings") && (
        <div className="mb-4">
          <UpgradeNotice message={featureMessage(planLimitsOf(ctx), "classBookings")} canManageBilling={hasPermission(ctx, "billing.manage")} />
        </div>
      )}

      {sessions.length === 0 ? (
        <Panel>
          <EmptyState icon={<CalendarDays />} title="No classes this week" description={canManage ? "Schedule a class to get started." : undefined} />
        </Panel>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {/* The week at a glance: one chip per day, linking to its classes below. */}
          <nav aria-label="Days of this week" className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {days.map((day) => {
              const all = sessions.filter((s) => s.date === day);
              const going = all.filter((s) => s.status !== "CANCELLED");
              const cap = going.reduce((n, s) => n + s.capacity, 0);
              const fill = cap > 0 ? going.reduce((n, s) => n + s.booked, 0) / cap : 0;
              const isToday = day === today;
              const inner = (
                <>
                  <span className={cn("text-[13px] font-semibold", isToday ? "text-background/75" : "text-muted-foreground")}>
                    {WEEKDAY.format(utc(day))}
                    <span className="hidden sm:inline">{isToday && " · Today"}</span>
                  </span>
                  <span className={cn("type-fig text-[1.375rem] leading-tight", !all.length && "text-muted-foreground")}>{utc(day).getUTCDate()}</span>
                  <span className={cn("hidden text-[13px] sm:block", !all.length && "text-muted-foreground")}>{dayCount(going.length, all.length)}</span>
                  <span aria-hidden className={cn("mt-1.5 block h-1 overflow-hidden rounded-full", isToday ? "bg-background/20" : "bg-muted")}>
                    {fill > 0 && <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.max(6, Math.round(fill * 100))}%` }} />}
                  </span>
                </>
              );
              const chip = cn(
                "flex min-w-0 flex-col gap-0.5 rounded-[14px] border px-2.5 py-2.5 sm:px-3.5",
                isToday ? "border-foreground bg-foreground text-background" : all.length ? "bg-card" : "border-dashed bg-transparent"
              );
              return all.length ? (
                <a key={day} href={`#day-${day}`} className={cn(chip, "transition-shadow hover:shadow-card focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none")} aria-label={`${DAY.format(utc(day))}: ${dayCount(going.length, all.length)}`}>
                  {inner}
                </a>
              ) : (
                <span key={day} className={chip}>
                  {inner}
                </span>
              );
            })}
          </nav>

          <FigureLine
            label="This week"
            items={[
              { value: running.length.toLocaleString("en-IN"), label: running.length === 1 ? "class this week" : "classes this week" },
              ...(sessions.length > running.length ? [{ value: (sessions.length - running.length).toLocaleString("en-IN"), label: "cancelled" }] : []),
              { value: spots > 0 ? `${booked.toLocaleString("en-IN")} of ${spots.toLocaleString("en-IN")}` : booked.toLocaleString("en-IN"), label: "spots booked" },
              { value: full.toLocaleString("en-IN"), label: "full" },
              { value: waiting.toLocaleString("en-IN"), label: "on waitlists" },
            ]}
          />

          {weekSegments(days, (d) => sessions.some((s) => s.date === d)).map((seg, i) => {
            if (seg.kind === "empty") {
              const label = seg.from === seg.to ? dayName(seg.from) : `${dayName(seg.from)} – ${dayName(seg.to)}`;
              const first = seg.from >= today ? seg.from : today;
              return (
                <p key={seg.from} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[14px] border border-dashed px-5 py-3 text-sm text-muted-foreground">
                  {label}: no classes
                  {canManage && seg.to >= today && (
                    <Link href={`${base}/new?date=${first}`} className="font-semibold text-foreground underline-offset-4 hover:underline">
                      Schedule one
                    </Link>
                  )}
                </p>
              );
            }
            const day = seg.day;
            const list = sessions.filter((s) => s.date === day);
            const going = list.filter((s) => s.status !== "CANCELLED").length;
            const isToday = day === today;
            // Today: a "Now" line before the first class that hasn't started (or after the last).
            const nowAt = isToday ? list.findIndex((s) => s.startsAt.getTime() > now.getTime()) : -2;
            const nowLine = (
              <li key="now" aria-hidden className="flex items-center gap-2.5 px-5 py-1">
                <span className="text-xs font-bold tabular-nums">Now {localTime(now, tz)}</span>
                <span className="h-0.5 flex-1 rounded-full bg-brand" />
              </li>
            );
            return (
              <section
                key={day}
                id={`day-${day}`}
                aria-labelledby={`day-${day}-title`}
                className={cn("animate-row-in scroll-mt-24 overflow-hidden rounded-[20px] border bg-card", isToday && "border-foreground/15 shadow-card")}
                style={{ "--i": i } as CSSProperties}
              >
                <h2 id={`day-${day}-title`} className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 px-5 pt-4 pb-3">
                  <span className="text-[17px] font-semibold">{DAY.format(utc(day))}</span>
                  {isToday && <span className="rounded-full bg-foreground px-2 py-0.5 text-[11px] font-semibold text-background">Today</span>}
                  <span className="text-[13px] font-normal text-muted-foreground">{dayCount(going, list.length)}</span>
                </h2>
                <ul>
                  {list.map((s, j) => {
                    const cancelled = s.status === "CANCELLED";
                    const status = classRowStatus({ ...s, cancelled }, now);
                    const fill = classFill(s.booked, s.capacity, cancelled);
                    const row = (
                      <li key={s.id}>
                        <Link
                          href={`${base}/${s.id}`}
                          className={cn(
                            "flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-5 py-3.5 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none",
                            (status.past || day < today) && "opacity-60"
                          )}
                        >
                          <span className="w-24 shrink-0 tabular-nums">
                            <span className="block text-[15px] font-semibold">{localTime(s.startsAt, tz)}</span>
                            <span className="block text-xs text-muted-foreground">to {localTime(s.endsAt, tz)}</span>
                          </span>
                          <span className="flex min-w-0 flex-[1_1_12rem] items-center gap-2.5 text-[15px] font-semibold">
                            <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: s.classType.color }} />
                            <span className={cn("truncate", cancelled && "line-through")}>{s.classType.name}</span>
                          </span>
                          <span className="flex w-40 min-w-0 items-center gap-2 text-sm text-foreground/80">
                            <span aria-hidden className="grid size-[26px] shrink-0 place-items-center rounded-full bg-muted text-[11px] font-semibold">
                              {initials(s.trainer.user.name)}
                            </span>
                            <span className="truncate">{s.trainer.user.name}</span>
                          </span>
                          <span className="w-28 truncate text-sm text-muted-foreground">{placeLabel(s.deliveryMode, s.room?.name)}</span>
                          <span className="w-32 text-[13px] tabular-nums">
                            {!cancelled && (s.capacity > 0 ? `${s.booked} / ${s.capacity}` : `${s.booked} booked`)}
                            {fill.fraction !== null && (
                              <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted">
                                <span className={cn("block h-full rounded-full", fill.tone === "warn" ? "bg-warn" : "bg-brand")} style={{ width: `${Math.round(fill.fraction * 100)}%` }} />
                              </span>
                            )}
                          </span>
                          <StatusDot tone={status.tone} className="w-44 text-[13px]">
                            {status.text}
                          </StatusDot>
                        </Link>
                      </li>
                    );
                    return j === nowAt ? [nowLine, row] : row;
                  })}
                  {isToday && nowAt === -1 && nowLine}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
