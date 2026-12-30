import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import Link from "next/link";
import { Users } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { MemberStatusDot } from "@/components/members/member-badges";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/domain/dates";
import { PT_GOAL_LABELS, PT_GOALS, PT_IDLE_DAYS, type PtGoal } from "@/domain/pt";
import { cn } from "@/lib/utils";
import { listPtClients, listTrainers } from "@/server/services/pt/clients";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { AssignTrainerDialog } from "../pt-forms";
import { GoalBadge, PtTabs } from "../pt-shared";

export const metadata: Metadata = { title: "PT clients" };

const VIEWS = ["mine", "low", "ending", "idle"] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABELS: Record<View, string> = { mine: "My clients", low: "Low on sessions", ending: "Package ending soon", idle: `No session in ${PT_IDLE_DAYS} days` };
const VIEW_DOT: Partial<Record<View, string>> = { low: "bg-warn", ending: "bg-warn", idle: "bg-bad" };
const inDays = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

export default async function PtClientsPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<{ trainer?: string; goal?: string; q?: string; view?: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "workouts.manage") || !ctx.staffId) return <AccessDenied what="personal training" />;
  const sp = await searchParams;
  const isManager = hasPermission(ctx, "pt.manage");
  const goal = (PT_GOALS as readonly string[]).includes(sp.goal ?? "") ? (sp.goal as PtGoal) : undefined;
  const [{ clients }, trainers] = await Promise.all([listPtClients(ctx, { trainerId: sp.trainer, goal, q: sp.q }), isManager ? listTrainers(ctx) : Promise.resolve([])]);
  const slug = ctx.gym.slug;
  const tz = ctx.gym.timezone;
  const canWrite = ctx.access.writable && !ctx.supportSessionId;
  const filtered = !!(sp.trainer || goal || sp.q);
  const view = (VIEWS as readonly string[]).includes(sp.view ?? "") ? (sp.view as View) : undefined;
  const inView = (v: View, c: (typeof clients)[number]) => (v === "mine" ? c.trainers.some((t) => t.id === ctx.staffId) : c.flags[v]);
  // "My clients" only means something to a manager who also trains; a trainer sees only their own.
  const views = VIEWS.filter((v) => v !== "mine" || (isManager && clients.some((c) => inView("mine", c))));
  const shown = view ? clients.filter((c) => inView(view, c)) : clients;
  const viewHref = (v?: View) => {
    const qs = new URLSearchParams();
    if (sp.q) qs.set("q", sp.q);
    if (sp.trainer) qs.set("trainer", sp.trainer);
    if (goal) qs.set("goal", goal);
    if (v) qs.set("view", v);
    const s = qs.toString();
    return `${gymBase(slug)}/pt/clients${s ? `?${s}` : ""}`;
  };
  const chip = (on: boolean) => cn("inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors", on ? "border-foreground bg-foreground text-background" : "bg-card text-muted-foreground hover:text-foreground");

  return (
    <>
      <PageHeader
        title="PT clients"
        description={isManager ? "Every member with a personal trainer. Open one to see their goal and results." : "Your personal training clients. Open one to see their goal and results."}
        actions={canWrite && isManager && <AssignTrainerDialog gymSlug={slug} trainers={trainers} />}
      />
      <PtTabs slug={slug} active="clients" />

      <form className="mb-4 flex flex-wrap items-end gap-2" role="search">
        {view && <input type="hidden" name="view" value={view} />}
        <Input name="q" defaultValue={sp.q ?? ""} placeholder="Name or M-number" aria-label="Search clients" className="w-56" />
        {isManager && (
          <NativeSelect name="trainer" defaultValue={sp.trainer ?? ""} aria-label="Filter by trainer" className="w-48">
            <option value="">All trainers</option>
            {trainers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </NativeSelect>
        )}
        <NativeSelect name="goal" defaultValue={goal ?? ""} aria-label="Filter by goal" className="w-44">
          <option value="">All goals</option>
          {PT_GOALS.map((g) => (
            <option key={g} value={g}>
              {PT_GOAL_LABELS[g]}
            </option>
          ))}
        </NativeSelect>
        <Button type="submit" variant="outline">
          Filter
        </Button>
        {filtered && (
          <Button asChild variant="ghost">
            <Link href={`${gymBase(slug)}/pt/clients`}>Clear</Link>
          </Button>
        )}
      </form>

      <nav aria-label="Quick filters" className="mb-4 flex flex-wrap gap-2">
        <Link href={viewHref()} aria-current={!view ? "page" : undefined} className={chip(!view)}>
          All <span className="tabular-nums">{clients.length}</span>
        </Link>
        {views.map((v) => (
          <Link key={v} href={viewHref(v)} aria-current={view === v ? "page" : undefined} className={chip(view === v)}>
            {VIEW_DOT[v] && <span aria-hidden className={cn("size-[7px] rounded-full", VIEW_DOT[v])} />}
            {VIEW_LABELS[v]} <span className="tabular-nums">{clients.filter((c) => inView(v, c)).length}</span>
          </Link>
        ))}
      </nav>

      <Panel body="flush">
        {shown.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title={view ? `No clients: ${VIEW_LABELS[view].toLowerCase()}` : filtered ? "No clients match" : "No PT clients yet"}
            description={view ? "Nobody needs this follow-up right now." : isManager ? "Use Assign trainer to give a member a personal trainer." : "Your manager assigns clients to you. You'll get a notification when they do."}
          />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Client</TableHead>
                  <TableHead>{isManager ? "Trainer and goal" : "Goal"}</TableHead>
                  <TableHead>Sessions left</TableHead>
                  <TableHead>Package ends</TableHead>
                  <TableHead className="text-right">Last 30 days</TableHead>
                  <TableHead>Last session</TableHead>
                  <TableHead>Next session</TableHead>
                  <TableHead>Last measured</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((c) => (
                  <TableRow key={c.memberId}>
                    <TableCell>
                      <Link href={`${gymBase(slug)}/pt/clients/${c.memberId}`} className="font-medium underline-offset-4 hover:underline">
                        {c.name}
                      </Link>
                      <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>{c.memberNumber}</span>
                        <MemberStatusDot status={c.status} />
                        {c.needsAttention && <StatusDot tone="warn">Needs attention</StatusDot>}
                      </span>
                    </TableCell>
                    <TableCell>
                      <ul className="grid gap-1">
                        {c.trainers.map((t) => (
                          <li key={t.assignmentId} className="flex flex-wrap items-center gap-2 text-sm">
                            {isManager && <span>{t.name}</span>}
                            <GoalBadge goal={t.goal} />
                          </li>
                        ))}
                      </ul>
                    </TableCell>
                    <TableCell className="text-sm whitespace-nowrap">
                      {c.pkg ? (
                        <>
                          <span className={cn("tabular-nums", c.flags.low && "font-medium text-warn-text")}>{c.pkg.left === 0 ? "Used up" : `${c.pkg.left} of ${c.pkg.total} left`}</span>
                          <span className="mt-1.5 block h-1.5 w-24 overflow-hidden rounded-full bg-muted" aria-hidden>
                            <span className={cn("block h-full rounded-full", c.flags.low ? "bg-warn" : "bg-primary")} style={{ width: `${c.pkg.total ? Math.round((c.pkg.left / c.pkg.total) * 100) : 0}%` }} />
                          </span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">No package</span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm whitespace-nowrap">
                      {c.pkg ? (
                        <>
                          <span className={cn(c.flags.ending && "font-medium text-warn-text")}>{formatDate(c.pkg.endsOn)}</span>
                          <span className="block text-xs text-muted-foreground">{inDays(c.pkg.daysLeft)}</span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">–</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{c.sessions30d}</TableCell>
                    <TableCell className={cn("text-sm whitespace-nowrap", c.flags.idle && "font-medium text-bad-text")}>{c.lastSession ? formatDate(c.lastSession, tz) : <span className={cn(!c.flags.idle && "text-muted-foreground")}>None yet</span>}</TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{c.nextSession ? formatDate(c.nextSession, tz) : <span className="text-muted-foreground">Nothing booked</span>}</TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{c.lastMeasuredOn ? formatDate(c.lastMeasuredOn) : <span className="text-muted-foreground">Never</span>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>
    </>
  );
}
