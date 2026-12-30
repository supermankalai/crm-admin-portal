import { gymBase } from "@/lib/gym-url";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock } from "lucide-react";
import { JoinCallButton } from "@/components/live/live-ui";
import { MemberStatusDot } from "@/components/members/member-badges";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { formatDate, formatDateTime, localTime } from "@/domain/dates";
import { MEASUREMENTS } from "@/domain/progress";
import { cn } from "@/lib/utils";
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
import { GoalBadge, MemberPackagesList, OnlineDot, SessionStatusDot } from "./pt-shared";

const signed = (n: number | null, unit: string) => (n === null ? "No change yet" : `${n > 0 ? "+" : ""}${n} ${unit}`);
const SUB = "mb-2 text-[13px] font-medium text-muted-foreground";

/**
 * One PT client's whole picture: trainers and goals, measurements, workouts, sessions, packages,
 * notes and photos. Shown on the PT client page and as the member page's Personal training tab.
 * The caller checks the viewer may coach (workouts.manage and a staff record).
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
  const canWrite = ctx.access.writable && !ctx.supportSessionId;
  const myAssignment = d.assignments.find((a) => a.mine);
  // Managers book with one of this client's trainers; a trainer books for themselves.
  const bookTrainers = isManager ? d.assignments.map((a) => ({ id: a.trainerId, name: a.trainerName })) : [];
  const canBook = canWrite && (isManager ? bookTrainers.length > 0 : !!myAssignment);
  const unassigned = allTrainers.filter((t) => !d.assignments.some((a) => a.trainerId === t.id));
  const now = new Date().getTime();
  const sessionLabel = (s: { startsAt: Date; trainer: { user: { name: string } } }) => `PT session on ${formatDateTime(s.startsAt, tz)} with ${s.trainer.user.name}`;

  const actions = canWrite && (
    <div className="flex flex-wrap gap-2">
      {isManager && unassigned.length > 0 && <AssignTrainerDialog gymSlug={gymSlug} trainers={unassigned} member={{ id: d.member.id, name: d.member.name }} />}
      {canSell && (
        <SellPackageDialog
          gymSlug={gymSlug}
          today={todayFor(ctx)}
          currency={ctx.gym.currency}
          taxRateBps={ctx.gym.taxRateBps}
          packages={catalog}
          trainers={allTrainers}
          member={{ id: d.member.id, name: d.member.name }}
          defaultTrainerId={d.assignments.length === 1 ? d.assignments[0].trainerId : undefined}
        />
      )}
      {canBook && <BookSessionDialog canBookOnline={liveSessionsAvailable(ctx)} gymSlug={gymSlug} today={todayFor(ctx)} trainers={bookTrainers} member={{ id: d.member.id, name: d.member.name }} canComplimentary={isManager} creditsLeft={d.creditsLeft} />}
    </div>
  );

  return (
    <>
      {variant === "page" ? (
        <>
          <Link href={`${gymBase(gymSlug)}/pt/clients`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" aria-hidden /> PT clients
          </Link>
          <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="type-title">{d.member.name}</h1>
              <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                <span>{d.member.memberNumber}</span>
                <MemberStatusDot status={d.member.status} />
                {d.member.membership && <span>{d.member.membership}</span>}
                {hasPermission(ctx, "members.viewAll") && (
                  <Link href={`${gymBase(gymSlug)}/members/${d.member.id}`} className="font-medium text-foreground underline-offset-4 hover:underline">
                    Member profile
                  </Link>
                )}
              </p>
            </div>
            {actions}
          </div>
        </>
      ) : (
        actions && <div className="mb-4 flex justify-end">{actions}</div>
      )}

      {/* Trainers and goals */}
      <Panel className="mb-4" title="Personal training" description={d.assignments.length === 0 ? "No trainer at the moment." : "Progress toward each target comes from the member's own measurements."}>
        <div className="grid gap-4">
          {d.assignments.map((a) => (
            <div key={a.id} className="grid gap-4 rounded-[18px] border bg-muted/30 p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="grid gap-1">
                  <p className="font-medium">
                    {a.trainerName}
                    {a.mine && <span className="text-muted-foreground"> (you)</span>}
                  </p>
                  <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <GoalBadge goal={a.goal} />
                    <span>
                      Since {formatDate(a.startedOn)}
                      {a.assignedBy && `, assigned by ${a.assignedBy}`}
                      {a.targets?.targetDate && `, target date ${formatDate(a.targets.targetDate)}`}
                    </span>
                  </p>
                </div>
                {canWrite && isManager && (
                  <div className="flex gap-2">
                    <EditGoalDialog gymSlug={gymSlug} assignmentId={a.id} trainerName={a.trainerName} goal={a.goal} targets={a.targets} />
                    <EndAssignmentButton gymSlug={gymSlug} assignmentId={a.id} memberName={d.member.name} trainerName={a.trainerName} />
                  </div>
                )}
              </div>
              {a.targets?.note && <p className="text-sm whitespace-pre-wrap">{a.targets.note}</p>}
              {a.progress.length > 0 ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  {a.progress.map((p) => (
                    <div key={p.metric} className="grid gap-2">
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="font-medium">{p.label}</span>
                        <span className="type-fig text-muted-foreground tabular-nums">
                          {p.start} → <span className="text-foreground">{p.current}</span> / {p.target} {p.unit}
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={p.percent} aria-valuemin={0} aria-valuemax={100} aria-label={`${p.label} target progress`}>
                        <div className={cn("animate-bar-reveal h-full rounded-full", p.reached ? "bg-good" : "bg-foreground/60")} style={{ width: `${p.percent}%` }} />
                      </div>
                      {p.reached ? <StatusDot tone="good">Target reached</StatusDot> : <p className="text-xs text-muted-foreground">{`${p.percent}% of the way, ${p.remaining} ${p.unit} to go`}</p>}
                    </div>
                  ))}
                </div>
              ) : (
                (a.targets?.targetWeightKg !== undefined || a.targets?.targetBodyFatPct !== undefined) && (
                  <p className="text-sm text-muted-foreground">Targets are set; progress shows once the member logs a measurement.</p>
                )
              )}
            </div>
          ))}
        </div>
      </Panel>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        {/* Progress */}
        <Panel title="Measurements" description="Logged by the member in the app.">
          <div className="grid gap-4">
            <ProgressChart entries={d.progress.entries} />
            {d.progress.summary.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="py-2 font-medium">Measure</th>
                      <th className="py-2 text-right font-medium">Latest</th>
                      <th className="py-2 text-right font-medium">Change</th>
                      <th className="py-2 text-right font-medium">Since</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {d.progress.summary.map((s) => (
                      <tr key={s.key}>
                        <td className="py-2">{s.label}</td>
                        <td className="py-2 text-right tabular-nums">
                          {s.latest} {s.unit}
                        </td>
                        <td className={cn("py-2 text-right tabular-nums", s.change === null && "text-muted-foreground")}>{signed(s.change, s.unit)}</td>
                        <td className="py-2 text-right text-muted-foreground">{formatDate(s.since)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              {d.progress.entries.length} entr{d.progress.entries.length === 1 ? "y" : "ies"}. Tracks {MEASUREMENTS.map((m) => m.label.toLowerCase()).join(", ")}.
            </p>
          </div>
        </Panel>

        {/* Workouts */}
        <Panel
          title="Workouts"
          description={
            d.workouts.completionRate === null
              ? `${d.workouts.last28Days} workout${d.workouts.last28Days === 1 ? "" : "s"} done in the last 4 weeks.`
              : `${d.workouts.last28Days} of about ${d.workouts.plannedLast28Days} planned workouts done in the last 4 weeks (${d.workouts.completionRate}%).`
          }
        >
          <div className="grid gap-5">
            {d.workouts.plans.length === 0 ? (
              <p className="text-sm text-muted-foreground">No workout plan yet.{" "}
                <Link href={`${gymBase(gymSlug)}/workouts`} className="font-medium text-foreground underline-offset-4 hover:underline">
                  Workout plans
                </Link>
              </p>
            ) : (
              <ul className="-my-2.5 divide-y text-sm">
                {d.workouts.plans.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                    <Link href={`${gymBase(gymSlug)}/workouts/${p.id}`} className="min-w-0 truncate font-medium underline-offset-4 hover:underline">
                      {p.title}
                    </Link>
                    <span className="flex items-center gap-3 text-xs text-muted-foreground">
                      {p.dayCount} day{p.dayCount === 1 ? "" : "s"}
                      <StatusDot tone={PLAN_STATUS[p.status].tone}>{PLAN_STATUS[p.status].label}</StatusDot>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {d.workouts.recent.length > 0 && (
              <div>
                <p className={SUB}>Recently done</p>
                <ul className="grid gap-1.5 text-sm">
                  {d.workouts.recent.map((w) => (
                    <li key={w.id}>
                      <span className="text-muted-foreground tabular-nums">{formatDateTime(w.completedAt, tz)}</span>, {w.plan}: {w.day}
                      {w.note && <span className="block pl-4 text-xs text-muted-foreground">“{w.note}”</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Panel>

        {/* Sessions */}
        <Panel
          title="PT sessions"
          description={
            <>
              {d.sessions.counts.completed} done, {d.sessions.counts.noShow} no-show{d.sessions.counts.noShow === 1 ? "" : "s"}, {d.sessions.counts.cancelled} cancelled
              {d.sessions.noShowRate !== null && `, ${d.sessions.noShowRate}% no-show rate`}
            </>
          }
        >
          <div className="grid gap-5">
            <div>
              <p className={SUB}>Upcoming</p>
              {d.sessions.upcoming.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing booked.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {d.sessions.upcoming.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0">
                      <span className="grid gap-1">
                        <span>
                          <span className="font-medium tabular-nums">
                            {formatDate(s.startsAt, tz)}, {localTime(s.startsAt, tz)}–{localTime(s.endsAt, tz)}
                          </span>
                          <span className="text-muted-foreground">
                            , {s.trainer.user.name}
                            {s.focus && `, ${s.focus}`}
                          </span>
                        </span>
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          {s.purchase ? `Uses ${s.purchase.name}` : s.complimentary ? "Complimentary" : <StatusDot tone="warn">Not covered by a package</StatusDot>}
                          <OnlineDot mode={s.deliveryMode} />
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-1">
                        {s.deliveryMode === "ONLINE" && s.trainerId === d.viewer.staffId && <JoinCallButton gymSlug={gymSlug} kind="pt" sessionId={s.id} startsAt={s.startsAt} endsAt={s.endsAt} timeZone={tz} />}
                        {canWrite && (isManager || s.trainerId === d.viewer.staffId) && <SessionActions gymSlug={gymSlug} sessionId={s.id} started={false} label={sessionLabel(s)} />}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <p className={SUB}>Recent</p>
              {d.sessions.past.length === 0 ? (
                <p className="text-sm text-muted-foreground">No sessions in the last 4 months.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {d.sessions.past.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0">
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>
                          <span className="tabular-nums">{formatDate(s.startsAt, tz)}</span>
                          <span className="text-muted-foreground">
                            , {s.trainer.user.name}
                            {s.focus && `, ${s.focus}`}
                          </span>
                        </span>
                        <OnlineDot mode={s.deliveryMode} />
                      </span>
                      {s.status === "SCHEDULED" && s.startsAt.getTime() < now && canWrite && (isManager || s.trainerId === d.viewer.staffId) ? (
                        <span className="flex flex-wrap items-center gap-1">
                          {s.deliveryMode === "ONLINE" && s.trainerId === d.viewer.staffId && <JoinCallButton gymSlug={gymSlug} kind="pt" sessionId={s.id} startsAt={s.startsAt} endsAt={s.endsAt} timeZone={tz} />}
                          <SessionActions gymSlug={gymSlug} sessionId={s.id} started label={sessionLabel(s)} />
                        </span>
                      ) : (
                        <SessionStatusDot status={s.status} />
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Panel>

        {/* Packages, notes and photos */}
        <div className="grid content-start gap-4">
          <Panel
            title="PT packages"
            description={`${d.creditsLeft === 0 ? "No sessions left to book." : `${d.creditsLeft} session${d.creditsLeft === 1 ? "" : "s"} left to book.`} Cancelled sessions give their credit back.`}
          >
            <MemberPackagesList packages={d.packages} slug={gymSlug} showInvoices={hasPermission(ctx, "payments.view")} />
          </Panel>
          <Panel title="Trainer notes" description="Private: the author and the gym's managers.">
            <div className="grid gap-4">
              {d.notes.length === 0 ? (
                <p className="text-sm text-muted-foreground">No notes yet.</p>
              ) : (
                <ul className="grid gap-3 text-sm">
                  {d.notes.map((n) => (
                    <li key={n.id} className="grid gap-1 rounded-[14px] bg-muted/40 px-3.5 py-2.5">
                      <p className="whitespace-pre-wrap">{n.body}</p>
                      <p className="text-xs text-muted-foreground">
                        {n.mine ? "You" : n.author}, {formatDateTime(n.createdAt, tz)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              {canWrite && (isManager || d.viewer.isTrainer) && <PtNoteForm gymSlug={gymSlug} memberId={d.member.id} />}
            </div>
          </Panel>
          <Panel title="Progress photos">
            {d.photoCount === null ? (
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <Lock className="mt-0.5 size-4 shrink-0" aria-hidden /> Private to the member and their assigned trainers. Not shown to managers or owners.
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                {d.photoCount} photo{d.photoCount === 1 ? "" : "s"}. Open this client in the trainer app to view them (every view is recorded in the audit log).
              </p>
            )}
          </Panel>
        </div>
      </div>

      {d.history.length > 0 && (
        <Panel className="mt-4" title="Earlier trainers">
          <ul className="-my-2.5 divide-y text-sm">
            {d.history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{h.trainerName}</span>
                  <GoalBadge goal={h.goal} />
                </span>
                <span className="text-muted-foreground">
                  {formatDate(h.startedOn)} – {formatDate(h.endedAt, tz)}
                  {h.endReason && `, ${h.endReason}`}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}
