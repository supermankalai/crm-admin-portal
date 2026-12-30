import { gymBase } from "@/lib/gym-url";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ArrowLeft, Lock } from "lucide-react";
import { JoinCallButton } from "@/components/live/live-ui";
import { MemberStatusDot } from "@/components/members/member-badges";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { diffDays, formatDate, formatDateTime, localDate, localTime } from "@/domain/dates";
import { MEASUREMENTS } from "@/domain/progress";
import { PT_ENDING_SOON_DAYS, PT_GOAL_LABELS, PT_LOW_SESSIONS, ptPackageSummary } from "@/domain/pt";
import { cn, initials } from "@/lib/utils";
import { NotFoundError } from "@/server/errors";
import { todayFor } from "@/server/services/members/shared";
import { listTrainers, ptClient } from "@/server/services/pt/clients";
import { listPackages } from "@/server/services/pt/packages";
import { liveSessionsAvailable } from "@/server/services/live/join";
import { hasPermission } from "@/server/tenant";
import type { TenantContext } from "@/server/tenant/types";
import { AssignTrainerDialog, BookSessionDialog, EditGoalDialog, EndAssignmentButton, ProgressChart, PtNoteForm, SessionActions } from "./pt-forms";
import { SellPackageDialog } from "./package-forms";
import { PLAN_STATUS } from "../workouts/plan-shared";
import { MemberPackagesList, OnlineDot } from "./pt-shared";

const SUB = "text-[13px] font-semibold text-foreground/80";
const RECENT_SHOWN = 5;
/** A measurement this old means a new check is due. */
const CHECK_DUE_DAYS = 28;

const ahead = (days: number) => (days <= 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`);
const ago = (days: number) => (days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`);
const inDays = (days: number) => (days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`);

function Avatar({ name }: { name: string }) {
  return (
    <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-muted text-[13px] font-semibold text-foreground/80">
      {initials(name)}
    </span>
  );
}

function Tag({ tone, children }: { tone: "warn" | "bad"; children: ReactNode }) {
  return <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", tone === "warn" ? "bg-warn/15 text-warn-text" : "bg-bad/10 text-bad-text")}>{children}</span>;
}

function Bar({ percent, className, label }: { percent: number; className: string; label: string }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className={cn("animate-bar-reveal h-full rounded-full", className)} style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
    </div>
  );
}

/**
 * One PT client's whole picture, in two columns: trainer and goals, sessions, measurements and
 * workouts on the left; the PT package, trainer notes, photos and earlier trainers on the right.
 * Each card carries its own action (book, sell, assign). Shown on the PT client page and as the
 * member page's Personal training tab. The caller checks the viewer may coach (workouts.manage
 * and a staff record).
 */
export async function PtClientView({ ctx, gymSlug, memberId, variant }: { ctx: TenantContext; gymSlug: string; memberId: string; variant: "page" | "tab" }) {
  const isManager = hasPermission(ctx, "pt.manage");
  const canSell = hasPermission(ctx, "payments.record");
  const [d, allTrainers, catalog] = await Promise.all([
    ptClient(ctx, memberId).catch((error: unknown) => {
      if (error instanceof NotFoundError) notFound();
      throw error;
    }),
    isManager || canSell ? listTrainers(ctx) : Promise.resolve([]),
    canSell ? listPackages(ctx, { activeOnly: true }) : Promise.resolve([]),
  ]);
  const tz = ctx.gym.timezone;
  const today = todayFor(ctx);
  const canWrite = ctx.access.writable && !ctx.supportSessionId;
  const myAssignment = d.assignments.find((a) => a.mine);
  // Managers book with one of this client's trainers; a trainer books for themselves.
  const bookTrainers = isManager ? d.assignments.map((a) => ({ id: a.trainerId, name: a.trainerName })) : [];
  const canBook = canWrite && (isManager ? bookTrainers.length > 0 : !!myAssignment);
  const unassigned = allTrainers.filter((t) => !d.assignments.some((a) => a.trainerId === t.id));
  const now = new Date().getTime();
  const sessionLabel = (s: { startsAt: Date; trainer: { user: { name: string } } }) => `PT session on ${formatDateTime(s.startsAt, tz)} with ${s.trainer.user.name}`;
  const member = { id: d.member.id, name: d.member.name };

  // The package card: live packages added up, and the one in use (ends soonest with sessions left).
  const live = d.packages.filter((p) => p.state === "active" || p.state === "upcoming" || p.state === "used_up");
  const pkg = ptPackageSummary(d.packages, today);
  const inUse = [...live].sort((a, b) => (b.remaining > 0 ? 1 : 0) - (a.remaining > 0 ? 1 : 0) || a.expiresOn.localeCompare(b.expiresOn))[0];
  const low = !!pkg && pkg.left <= PT_LOW_SESSIONS;
  const ending = !!pkg && pkg.left > 0 && pkg.daysLeft <= PT_ENDING_SOON_DAYS;

  // Measurements: newest first, with the columns that have any value.
  const entries = [...d.progress.entries].reverse().slice(0, 5);
  const columns = MEASUREMENTS.filter((m) => entries.some((e) => e.values[m.key] !== undefined)).slice(0, 5);
  const lastMeasured = entries[0] ? diffDays(entries[0].recordedOn, today) : null;

  const activePlan = d.workouts.plans.find((p) => p.status === "ACTIVE") ?? null;
  const lastWorkout = d.workouts.recent[0] ?? null;

  const sellButton = canWrite && canSell && (
    <SellPackageDialog
      gymSlug={gymSlug}
      today={today}
      currency={ctx.gym.currency}
      taxRateBps={ctx.gym.taxRateBps}
      packages={catalog}
      trainers={allTrainers}
      member={member}
      defaultTrainerId={d.assignments.length === 1 ? d.assignments[0].trainerId : undefined}
    />
  );

  return (
    <>
      {variant === "page" && (
        <>
          <Link href={`${gymBase(gymSlug)}/pt/clients`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" aria-hidden /> PT clients
          </Link>
          <div className="mb-6">
            <h1 className="type-title">{d.member.name}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span>{d.member.memberNumber}</span>
              <MemberStatusDot status={d.member.status} />
              {d.member.membership && <span>{d.member.membership}</span>}
              {hasPermission(ctx, "members.viewAll") && (
                <Link href={`${gymBase(gymSlug)}/members/${d.member.id}?tab=pt`} className="font-medium text-foreground underline-offset-4 hover:underline">
                  Member profile
                </Link>
              )}
            </p>
          </div>
        </>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-4">
          {/* Trainer and goals */}
          <Panel
            title={d.assignments.length > 1 ? "Trainers and goals" : "Trainer and goals"}
            action={canWrite && isManager && unassigned.length > 0 && <AssignTrainerDialog gymSlug={gymSlug} trainers={unassigned} member={member} />}
          >
            {d.assignments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No trainer at the moment.{isManager ? " Assign one to set a goal and track progress." : ""}</p>
            ) : (
              <div className="grid gap-5 divide-y [&>*]:pt-5 [&>*:first-child]:pt-0">
                {d.assignments.map((a) => (
                  <div key={a.id} className="grid gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar name={a.trainerName} />
                        <div className="min-w-0">
                          <p className="font-semibold">
                            {a.trainerName}
                            {a.mine && <span className="font-normal text-muted-foreground"> (you)</span>}
                          </p>
                          <p className="text-[13px] text-muted-foreground">
                            Trainer since {formatDate(a.startedOn)}
                            {a.goal ? ` · ${PT_GOAL_LABELS[a.goal]}` : " · No goal set"}
                            {a.targets?.targetDate && ` · target date ${formatDate(a.targets.targetDate)}`}
                          </p>
                        </div>
                      </div>
                      {canWrite && isManager && (
                        <div className="flex gap-2">
                          <EditGoalDialog gymSlug={gymSlug} assignmentId={a.id} trainerName={a.trainerName} goal={a.goal} targets={a.targets} />
                          <EndAssignmentButton gymSlug={gymSlug} assignmentId={a.id} memberName={d.member.name} trainerName={a.trainerName} />
                        </div>
                      )}
                    </div>
                    {a.targets?.note && <p className="text-sm whitespace-pre-wrap">{a.targets.note}</p>}
                    {a.progress.length > 0
                      ? a.progress.map((p) => (
                          <div key={p.metric} className="grid gap-1.5">
                            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
                              <span>
                                <span className="font-semibold">{p.label}</span>{" "}
                                <span className="tabular-nums">
                                  {p.start} {p.unit} → target {p.target} {p.unit}
                                </span>
                              </span>
                              <span className="text-muted-foreground tabular-nums">
                                Now <span className="font-semibold text-foreground">{`${p.current} ${p.unit}`}</span>
                                {p.reached ? " · target reached" : ` · ${p.remaining} ${p.unit} to go`}
                              </span>
                            </div>
                            <Bar percent={p.percent} className={p.reached ? "bg-good" : "bg-primary"} label={`${p.label} target progress`} />
                          </div>
                        ))
                      : (a.targets?.targetWeightKg !== undefined || a.targets?.targetBodyFatPct !== undefined) && (
                          <p className="text-sm text-muted-foreground">Targets are set. Progress shows once the member logs a measurement.</p>
                        )}
                  </div>
                ))}
              </div>
            )}
          </Panel>

          {/* Sessions */}
          <Panel
            title="PT sessions"
            description={
              <>
                {d.sessions.counts.completed} done, {d.sessions.counts.noShow} missed, {d.sessions.counts.cancelled} cancelled
                {d.sessions.noShowRate !== null && ` (${d.sessions.noShowRate}% missed)`}
              </>
            }
            action={canBook && <BookSessionDialog canBookOnline={liveSessionsAvailable(ctx)} gymSlug={gymSlug} today={today} trainers={bookTrainers} member={member} canComplimentary={isManager} creditsLeft={d.creditsLeft} />}
          >
            <div className="grid gap-5">
              <div className="grid gap-1">
                <p className={SUB}>Coming up</p>
                {d.sessions.upcoming.length === 0 ? (
                  <p className="py-2 text-sm text-muted-foreground">Nothing booked.</p>
                ) : (
                  <ul className="divide-y text-sm">
                    {d.sessions.upcoming.map((s) => (
                      <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                        <span className="w-44 shrink-0 font-semibold tabular-nums">
                          {formatDate(s.startsAt, tz)}, {localTime(s.startsAt, tz)}
                        </span>
                        <span className="min-w-0 flex-1">
                          With {s.trainer.user.name}
                          {s.focus && <span className="text-muted-foreground"> · {s.focus}</span>}
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                            {s.purchase ? `Uses ${s.purchase.name}` : s.complimentary ? "Complimentary" : <StatusDot tone="warn">Not covered by a package</StatusDot>}
                            <OnlineDot mode={s.deliveryMode} />
                          </span>
                        </span>
                        <span className="text-[13px] font-semibold">{ahead(diffDays(today, localDate(s.startsAt, tz)))}</span>
                        <span className="flex flex-wrap items-center gap-1 empty:hidden">
                          {s.deliveryMode === "ONLINE" && s.trainerId === d.viewer.staffId && <JoinCallButton gymSlug={gymSlug} kind="pt" sessionId={s.id} startsAt={s.startsAt} endsAt={s.endsAt} timeZone={tz} />}
                          {canWrite && (isManager || s.trainerId === d.viewer.staffId) && <SessionActions gymSlug={gymSlug} sessionId={s.id} started={false} label={sessionLabel(s)} />}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="grid gap-1">
                <p className={SUB}>Recent</p>
                {d.sessions.past.length === 0 ? (
                  <p className="py-2 text-sm text-muted-foreground">No sessions in the last 4 months.</p>
                ) : (
                  <SessionList
                    rows={d.sessions.past.map((s) => (
                      <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                        <span className="w-44 shrink-0 tabular-nums">
                          {formatDate(s.startsAt, tz)}, {localTime(s.startsAt, tz)}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
                          {s.focus ?? <span className="text-muted-foreground">PT session</span>}
                          <span className="text-muted-foreground">with {s.trainer.user.name}</span>
                          <OnlineDot mode={s.deliveryMode} />
                        </span>
                        {s.status === "SCHEDULED" && s.startsAt.getTime() < now && canWrite && (isManager || s.trainerId === d.viewer.staffId) ? (
                          <span className="flex flex-wrap items-center gap-1">
                            {s.deliveryMode === "ONLINE" && s.trainerId === d.viewer.staffId && <JoinCallButton gymSlug={gymSlug} kind="pt" sessionId={s.id} startsAt={s.startsAt} endsAt={s.endsAt} timeZone={tz} />}
                            <SessionActions gymSlug={gymSlug} sessionId={s.id} started label={sessionLabel(s)} />
                          </span>
                        ) : s.status === "COMPLETED" ? (
                          <StatusDot tone="good" className="font-semibold text-good-text">Attended</StatusDot>
                        ) : s.status === "NO_SHOW" ? (
                          <StatusDot tone="bad" className="font-semibold text-bad-text">{s.purchase ? "Missed · session used" : "Missed"}</StatusDot>
                        ) : s.status === "CANCELLED" ? (
                          <StatusDot tone="neutral">Cancelled</StatusDot>
                        ) : (
                          <StatusDot tone="info">Booked</StatusDot>
                        )}
                      </li>
                    ))}
                  />
                )}
              </div>
            </div>
          </Panel>

          {/* Measurements */}
          <Panel title="Measurements" description="Members log these in the app.">
            {entries.length === 0 ? (
              <p className="text-sm text-muted-foreground">No measurements yet. Ask the member to log their weight in the app, so progress toward the goal shows here.</p>
            ) : (
              <div className="grid gap-4">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[420px] text-sm">
                    <thead>
                      <tr className="border-b text-left text-[13px] text-muted-foreground">
                        <th scope="col" className="py-2 pr-3 font-semibold">
                          Date
                        </th>
                        {columns.map((m) => (
                          <th key={m.key} scope="col" className="py-2 pr-3 font-semibold">
                            {m.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {entries.map((e) => (
                        <tr key={e.id}>
                          <td className="py-2.5 pr-3 whitespace-nowrap">{formatDate(e.recordedOn)}</td>
                          {columns.map((m) => (
                            <td key={m.key} className="py-2.5 pr-3 tabular-nums whitespace-nowrap">
                              {e.values[m.key] === undefined ? <span className="text-muted-foreground">–</span> : `${e.values[m.key]} ${m.unit}`}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {lastMeasured !== null && (
                  <p className={cn("text-[13px]", lastMeasured >= CHECK_DUE_DAYS ? "font-medium text-warn-text" : "text-muted-foreground")}>
                    Last measured {ago(lastMeasured)}.{lastMeasured >= CHECK_DUE_DAYS && " A new check is due."}
                  </p>
                )}
                {d.progress.entries.length >= 3 && (
                  <details className="group">
                    <summary className="cursor-pointer text-sm font-semibold text-foreground/80 hover:text-foreground">Show the chart</summary>
                    <div className="mt-3">
                      <ProgressChart entries={d.progress.entries} />
                    </div>
                  </details>
                )}
              </div>
            )}
          </Panel>

          {/* Workouts */}
          <Panel title="Workouts">
            <div className="grid gap-4">
              <dl className="grid gap-4 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-[13px] text-muted-foreground">Plan</dt>
                  <dd className="mt-0.5 font-semibold">
                    {activePlan ? (
                      <Link href={`${gymBase(gymSlug)}/workouts/${activePlan.id}`} className="underline-offset-4 hover:underline">
                        {activePlan.title}, {activePlan.dayCount} day{activePlan.dayCount === 1 ? "" : "s"} a week
                      </Link>
                    ) : (
                      <span className="font-normal text-muted-foreground">No active plan</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[13px] text-muted-foreground">Last logged</dt>
                  <dd className="mt-0.5 font-semibold">
                    {lastWorkout ? `${formatDate(lastWorkout.completedAt, tz)} · ${lastWorkout.day}` : <span className="font-normal text-muted-foreground">Nothing yet</span>}
                  </dd>
                </div>
                <div>
                  <dt className="text-[13px] text-muted-foreground">Last 4 weeks</dt>
                  <dd className="mt-0.5 font-semibold">
                    {d.workouts.last28Days} workout{d.workouts.last28Days === 1 ? "" : "s"}
                    {d.workouts.completionRate !== null && <span className="font-normal text-muted-foreground"> · {d.workouts.completionRate}% of plan</span>}
                  </dd>
                </div>
              </dl>
              {d.workouts.plans.length === 0 ? (
                <Link href={`${gymBase(gymSlug)}/workouts`} className="text-sm font-semibold underline-offset-4 hover:underline">
                  Make a workout plan
                </Link>
              ) : (
                d.workouts.plans.length > 1 && (
                  <ul className="divide-y border-t text-sm">
                    {d.workouts.plans.map((p) => (
                      <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                        <Link href={`${gymBase(gymSlug)}/workouts/${p.id}`} className="min-w-0 truncate font-medium underline-offset-4 hover:underline">
                          {p.title}
                        </Link>
                        <StatusDot tone={PLAN_STATUS[p.status].tone}>{PLAN_STATUS[p.status].label}</StatusDot>
                      </li>
                    ))}
                  </ul>
                )
              )}
            </div>
          </Panel>
        </div>

        <div className="grid min-w-0 gap-4">
          {/* PT package */}
          <Panel title="PT package" action={pkg && (pkg.left === 0 ? <Tag tone="bad">Used up</Tag> : low ? <Tag tone="warn">Low on sessions</Tag> : ending ? <Tag tone="warn">Ending soon</Tag> : null)}>
            {pkg && inUse ? (
              <div className="grid gap-4">
                <div>
                  <p className="font-semibold">
                    {inUse.name}
                    {inUse.trainer && ` with ${inUse.trainer.name}`}
                  </p>
                  <p className="text-[13px] text-muted-foreground">
                    {inUse.state === "upcoming" ? `Starts ${formatDate(inUse.startsOn)}` : `Started ${formatDate(inUse.startsOn)}`}
                    {inUse.invoice.status === "OPEN" && " · unpaid"}
                    {live.length > 1 && ` · ${live.length} packages added up`}
                  </p>
                </div>
                <div className="grid gap-1.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span>
                      <span className="type-fig text-[28px] leading-none font-semibold tabular-nums">{pkg.left}</span> <span className="text-sm">left</span>
                    </span>
                    <span className="text-[13px] text-muted-foreground tabular-nums">
                      {pkg.total - pkg.left} of {pkg.total} used
                    </span>
                  </div>
                  <Bar percent={pkg.total ? ((pkg.total - pkg.left) / pkg.total) * 100 : 0} className={low ? "bg-warn" : "bg-primary"} label={`${pkg.total - pkg.left} of ${pkg.total} sessions used or booked`} />
                </div>
                <p className={cn("text-sm", ending && "text-warn-text")}>
                  Ends <span className="font-semibold">{formatDate(pkg.endsOn)}</span>, {inDays(pkg.daysLeft)}
                </p>
                {(low || ending) && <p className="rounded-[12px] bg-muted/60 px-3 py-2.5 text-sm">Good time to offer the next package.</p>}
                {sellButton && <div className="[&>button]:w-full">{sellButton}</div>}
              </div>
            ) : (
              <div className="grid gap-4">
                <p className="text-sm text-muted-foreground">No PT package running. Sell one so the sessions are paid for.</p>
                {sellButton && <div className="[&>button]:w-full">{sellButton}</div>}
              </div>
            )}
            {d.packages.length > 0 && (
              <details className="mt-4 border-t pt-3">
                <summary className="cursor-pointer text-sm font-semibold text-foreground/80 hover:text-foreground">All packages ({d.packages.length})</summary>
                <div className="mt-3">
                  <MemberPackagesList packages={d.packages} slug={gymSlug} showInvoices={hasPermission(ctx, "payments.view")} />
                </div>
              </details>
            )}
          </Panel>

          {/* Trainer notes */}
          <Panel
            title="Trainer notes"
            action={
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Lock className="size-3.5" aria-hidden /> Private to trainers
              </span>
            }
          >
            <div className="grid gap-4">
              {d.notes.length === 0 ? (
                <p className="text-sm text-muted-foreground">No notes yet.</p>
              ) : (
                <ul className="grid divide-y text-sm">
                  {d.notes.map((n) => (
                    <li key={n.id} className="grid gap-1 py-3 first:pt-0">
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(n.createdAt, tz)} · {n.mine ? "You" : n.author}
                      </p>
                      <p className="whitespace-pre-wrap">{n.body}</p>
                    </li>
                  ))}
                </ul>
              )}
              {canWrite && (isManager || d.viewer.isTrainer) && <PtNoteForm gymSlug={gymSlug} memberId={d.member.id} />}
            </div>
          </Panel>

          {/* Photos */}
          <Panel title="Progress photos">
            {d.photoCount === null ? (
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <Lock className="mt-0.5 size-4 shrink-0" aria-hidden /> Private to the member and their assigned trainers.
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                {d.photoCount === 0 ? "No photos yet." : `${d.photoCount} photo${d.photoCount === 1 ? "" : "s"}.`} Trainers see them in the trainer app (each view is recorded).
              </p>
            )}
          </Panel>

          {d.history.length > 0 && (
            <Panel title="Earlier trainers">
              <ul className="grid gap-2 text-sm">
                {d.history.map((h) => (
                  <li key={h.id}>
                    <span className="font-semibold">{h.trainerName}</span>
                    <span className="text-muted-foreground">
                      {" "}
                      · {formatDate(h.startedOn)} – {formatDate(h.endedAt, tz)}
                      {h.goal && ` · ${PT_GOAL_LABELS[h.goal]}`}
                      {h.endReason && `, ${h.endReason}`}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}

/** The latest few rows, with the rest behind "See all". */
function SessionList({ rows }: { rows: ReactNode[] }) {
  return (
    <>
      <ul className="divide-y text-sm">{rows.slice(0, RECENT_SHOWN)}</ul>
      {rows.length > RECENT_SHOWN && (
        <details>
          <summary className="cursor-pointer pt-2 text-sm font-semibold text-foreground/80 hover:text-foreground">See all {rows.length}</summary>
          <ul className="divide-y border-t text-sm">{rows.slice(RECENT_SHOWN)}</ul>
        </details>
      )}
    </>
  );
}
