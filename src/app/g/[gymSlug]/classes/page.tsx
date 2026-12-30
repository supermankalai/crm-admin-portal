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
import { classFill } from "@/domain/classes-view";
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

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-7">
            {days.map((day, i) => {
              const list = sessions.filter((s) => s.date === day);
              const isToday = day === today;
              return (
                <section
                  key={day}
                  id={isToday ? "today" : undefined}
                  aria-label={DAY.format(utc(day))}
                  className={cn(
                    "animate-row-in min-w-0 scroll-mt-24 rounded-[18px] border p-2 lg:min-h-48",
                    isToday ? "border-foreground/15 bg-card shadow-card" : "bg-muted/45",
                    list.length === 0 && "hidden lg:block"
                  )}
                  style={{ "--i": i } as CSSProperties}
                >
                  <h2 className="flex items-baseline gap-2 px-2 pt-1.5 pb-2.5">
                    <span className={cn("text-[13px] font-semibold", isToday ? "text-foreground" : "text-muted-foreground")}>{WEEKDAY.format(utc(day))}</span>
                    <span className="type-fig text-[1.375rem]">{utc(day).getUTCDate()}</span>
                    {isToday && <span className="ml-auto rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">Today</span>}
                  </h2>
                  {list.length === 0 ? (
                    <p className="px-2 pb-2 text-xs text-muted-foreground">No classes</p>
                  ) : (
                    <ul className="grid gap-2">
                      {list.map((s) => {
                        const cancelled = s.status === "CANCELLED";
                        const fill = classFill(s.booked, s.capacity, cancelled);
                        return (
                          <li key={s.id}>
                            <Link
                              href={`${base}/${s.id}`}
                              className={cn(
                                "relative block overflow-hidden rounded-[14px] border bg-card py-2.5 pr-3 pl-4 text-xs shadow-xs transition-[box-shadow,transform] duration-150 hover:-translate-y-px hover:shadow-card focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                                (cancelled || day < today) && "opacity-65"
                              )}
                            >
                              <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: s.classType.color }} />
                              <span className="block font-semibold tabular-nums">
                                {localTime(s.startsAt, tz)}
                                <span className="font-normal text-muted-foreground">–{localTime(s.endsAt, tz)}</span>
                              </span>
                              <span className={cn("mt-0.5 block text-[13px] font-semibold", cancelled && "line-through")}>{s.classType.name}</span>
                              <span className="mt-0.5 block truncate text-muted-foreground">{s.trainer.user.name}</span>
                              <span className="block truncate text-muted-foreground">{placeLabel(s.deliveryMode, s.room?.name)}</span>
                              {fill.fraction !== null && (
                                <span aria-hidden className="mt-2.5 block h-1 overflow-hidden rounded-full bg-muted">
                                  <span className={cn("block h-full rounded-full", fill.tone === "warn" ? "bg-warn" : "bg-foreground/55")} style={{ width: `${Math.round(fill.fraction * 100)}%` }} />
                                </span>
                              )}
                              <span className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                                {!cancelled && (
                                  <span className="font-medium tabular-nums">
                                    {s.booked}/{s.capacity}
                                  </span>
                                )}
                                <StatusDot tone={fill.tone} className="text-xs">
                                  {fill.text}
                                  {!cancelled && s.waitlisted > 0 && `, ${s.waitlisted} waiting`}
                                </StatusDot>
                              </span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
