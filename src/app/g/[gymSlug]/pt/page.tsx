import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import type { CSSProperties } from "react";
import Link from "next/link";
import { UserCheck } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ShareBar } from "@/components/charts/share-bar";
import { EmptyState } from "@/components/empty-state";
import { FigureStrip } from "@/components/figure-strip";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatDateTime, localTime } from "@/domain/dates";
import { PT_GOAL_LABELS } from "@/domain/pt";
import { foldedAway, foldShares } from "@/domain/shares";
import { listTrainers } from "@/server/services/pt/clients";
import { ptOverview } from "@/server/services/pt/overview";
import { liveSessionsAvailable } from "@/server/services/live/join";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { todayFor } from "@/server/services/members/shared";
import { AssignTrainerDialog, BookSessionDialog } from "./pt-forms";
import { GoalBadge, PtTabs } from "./pt-shared";

export const metadata: Metadata = { title: "Personal training" };

const LINK = "font-medium underline-offset-4 hover:underline";
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

export default async function PtOverviewPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "workouts.manage") || !ctx.staffId) return <AccessDenied what="personal training" />;
  const isManager = hasPermission(ctx, "pt.manage");
  const [o, trainers] = await Promise.all([ptOverview(ctx), isManager ? listTrainers(ctx) : Promise.resolve([])]);
  const slug = ctx.gym.slug;
  const tz = ctx.gym.timezone;
  const canWrite = ctx.access.writable && !ctx.supportSessionId;
  const client = (id: string) => `${gymBase(slug)}/pt/clients/${id}`;
  const w = o.totals.week;
  const goalParts = o.goals.map((g) => ({ key: g.goal, label: g.goal === "NONE" ? "No goal set" : PT_GOAL_LABELS[g.goal], value: g.count }));
  const goals = foldShares(goalParts);
  const otherGoals = foldedAway(goalParts);

  return (
    <>
      <PageHeader
        title="Personal training"
        description={isManager ? "Who trains whom, their goals, sessions and results." : "Your PT clients, their goals, sessions and results."}
        actions={
          canWrite && (
            <div className="flex flex-wrap gap-2">
              {isManager && <AssignTrainerDialog gymSlug={slug} trainers={trainers} />}
              <BookSessionDialog canBookOnline={liveSessionsAvailable(ctx)} gymSlug={slug} today={todayFor(ctx)} trainers={isManager ? trainers : []} canComplimentary={isManager} />
            </div>
          )
        }
      />
      <PtTabs slug={slug} active="overview" />

      <FigureStrip
        className="mb-6"
        items={[
          { label: isManager ? "PT clients" : "My clients", value: o.totals.clients.toLocaleString("en-IN"), lead: true, hint: `${o.totals.newThisMonth} new this month` },
          isManager
            ? { label: "Trainers coaching", value: `${o.totals.trainersWithClients} of ${o.totals.trainers}`, hint: "Active trainers with at least one client" }
            : { label: "Booked this week", value: w.scheduled.toLocaleString("en-IN"), hint: "Sessions still to come or to close" },
          { label: "Sessions done this week", value: w.completed.toLocaleString("en-IN"), hint: `${plural(w.noShow, "no-show")}, ${w.cancelled} cancelled` },
          { label: "Need attention", value: o.needsAttention.length.toLocaleString("en-IN"), hint: "No session in 3 weeks and nothing booked" },
        ]}
      />

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Panel title="Next 7 days" description={o.upcoming.length > 0 ? plural(o.upcoming.length, "session") + " booked" : undefined}>
          {o.upcoming.length === 0 ? (
            <p className="text-sm text-muted-foreground">No PT sessions booked in the next 7 days.</p>
          ) : (
            <ul className="-my-3 divide-y text-sm">
              {o.upcoming.map((s, i) => (
                <li key={s.id} className="animate-row-in flex flex-wrap items-baseline gap-x-4 gap-y-0.5 py-3" style={{ "--i": i } as CSSProperties}>
                  <span className="type-fig w-32 shrink-0 text-muted-foreground tabular-nums">
                    {formatDate(s.startsAt, tz)}, {localTime(s.startsAt, tz)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <Link href={client(s.member.id)} className={LINK}>
                      {s.member.name}
                    </Link>
                    <span className="text-muted-foreground">{[isManager ? `with ${s.trainer}` : "", s.focus ?? ""].filter(Boolean).map((t) => `, ${t}`).join("")}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Need attention" description="No session in 3 weeks and nothing booked.">
          {o.needsAttention.length === 0 ? (
            <p className="text-sm text-muted-foreground">Every client has had a session in the last 3 weeks or has one booked.</p>
          ) : (
            <ul className="-my-3 divide-y text-sm">
              {o.needsAttention.map((a, i) => (
                <li key={a.memberId} className="animate-row-in flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3" style={{ "--i": i } as CSSProperties}>
                  <span className="min-w-0">
                    <Link href={client(a.memberId)} className={LINK}>
                      {a.name}
                    </Link>
                    {isManager && <span className="text-muted-foreground">, {a.trainer}</span>}
                  </span>
                  <StatusDot tone="warn">{a.lastSession ? `Last session ${formatDate(a.lastSession, tz)}` : "No sessions yet"}</StatusDot>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {isManager && (
        <Panel className="mt-4" title="Trainers this month" description="Sessions closed this month, per trainer." body="flush">
          {o.trainers.length === 0 ? (
            <EmptyState icon={<UserCheck />} title="No trainers yet" description="Invite staff with the Trainer role under Staff, then assign them clients here." />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Trainer</TableHead>
                    <TableHead className="text-right">Clients</TableHead>
                    <TableHead className="text-right">Sessions done</TableHead>
                    <TableHead className="text-right">No-shows</TableHead>
                    <TableHead className="text-right">No-show rate</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {o.trainers.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell>
                        <Link href={`${gymBase(slug)}/pt/clients?trainer=${t.id}`} className={LINK}>
                          {t.name}
                        </Link>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{t.clients}</TableCell>
                      <TableCell className="text-right tabular-nums">{t.completedThisMonth}</TableCell>
                      <TableCell className="text-right tabular-nums">{t.noShowsThisMonth}</TableCell>
                      <TableCell className="text-right tabular-nums">{t.noShowRate === null ? <span className="text-muted-foreground">No sessions</span> : `${t.noShowRate}%`}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Panel>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <Panel title="Goals" description={o.goals.length > 0 ? "What clients are training for." : undefined}>
          {o.goals.length === 0 ? (
            <p className="text-sm text-muted-foreground">No clients yet.</p>
          ) : (
            <>
              <ShareBar items={goals.map((g) => ({ ...g, display: plural(g.value, "client") }))} emptyText="No clients yet." legendColumns={1} />
              {otherGoals.length > 0 && <p className="mt-3 text-xs text-muted-foreground">Other is {otherGoals.map((g) => `${g.label} (${g.value})`).join(", ")}.</p>}
            </>
          )}
        </Panel>
        <Panel title="Recently assigned">
          {o.recentAssignments.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing yet.</p>
          ) : (
            <ul className="-my-3 divide-y text-sm">
              {o.recentAssignments.map((a) => (
                <li key={a.id} className="grid gap-1 py-3">
                  <span>
                    <Link href={client(a.memberId)} className={LINK}>
                      {a.name}
                    </Link>
                    {isManager && <span className="text-muted-foreground"> with {a.trainer}</span>}
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <GoalBadge goal={a.goal} /> {formatDateTime(a.at, tz)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Ended in the last 30 days">
          {o.recentEnded.length === 0 ? (
            <p className="text-sm text-muted-foreground">None.</p>
          ) : (
            <ul className="-my-3 divide-y text-sm">
              {o.recentEnded.map((h) => (
                <li key={h.id} className="grid gap-0.5 py-3">
                  <span>
                    <span className="font-medium">{h.name}</span>
                    {isManager && <span className="text-muted-foreground">, {h.trainer}</span>}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {formatDate(h.at, tz)}
                    {h.reason ? `, ${h.reason}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
