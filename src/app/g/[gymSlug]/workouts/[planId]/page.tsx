import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Pencil } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import type { CSSProperties } from "react";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { NotFoundError } from "@/server/errors";
import { trainerClients } from "@/server/services/fitness/trainer";
import { getPlan } from "@/server/services/fitness/workouts";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { PLAN_STATUS } from "../plan-shared";
import { AssignPlan, StatusButtons } from "../plan-controls";

export const metadata: Metadata = { title: "Workout plan" };

const restText = (s: number) => (s >= 60 && s % 60 === 0 ? `${s / 60} min` : `${s} s`);
/** "3 × 10", "3 sets" or the reps alone, then the rest, joined with commas. */
const doseText = (e: { sets: number | null; reps: string | null; restSeconds: number | null }) =>
  [e.sets ? (e.reps ? `${e.sets} × ${e.reps}` : `${e.sets} sets`) : e.reps, e.restSeconds ? `rest ${restText(e.restSeconds)}` : null].filter(Boolean).join(", ");

export default async function PlanPage({ params }: { params: Promise<{ gymSlug: string; planId: string }> }) {
  const { gymSlug, planId } = await params;
  const ctx = await requireGymAccess(gymSlug);
  if (!hasPermission(ctx, "workouts.manage")) return <AccessDenied what="workout plans" />;
  const plan = await getPlan(ctx, planId).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const canWrite = ctx.access.writable && !ctx.supportSessionId;
  const { clients } = await trainerClients(ctx);
  const base = `${gymBase(gymSlug)}/workouts`;

  return (
    <>
      <Link href={base} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Workout plans
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-2">
          <h1 className="type-title">{plan.title}</h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <StatusDot tone={PLAN_STATUS[plan.status].tone}>{PLAN_STATUS[plan.status].label}</StatusDot>
            <span>
              {plan.member ? (
                <>
                  For{" "}
                  <Link href={`${gymBase(gymSlug)}/members/${plan.member.id}`} className="font-medium text-foreground hover:underline">
                    {plan.member.name}
                  </Link>
                </>
              ) : (
                "Template"
              )}
            </span>
            <span>By {plan.trainer}</span>
            <span>
              {plan.days.length} day{plan.days.length === 1 ? "" : "s"}
            </span>
          </div>
        </div>
        {canWrite && (
          <div className="flex flex-wrap gap-2">
            {plan.canEdit && (
              <>
                <Button asChild>
                  <Link href={`${base}/${plan.id}/edit`}>
                    <Pencil aria-hidden /> Edit
                  </Link>
                </Button>
                <StatusButtons gymSlug={gymSlug} planId={plan.id} status={plan.status} />
              </>
            )}
            <AssignPlan gymSlug={gymSlug} planId={plan.id} clients={clients.map((c) => ({ memberId: c.memberId, name: c.name }))} anyMember={ctx.role === "OWNER" || ctx.role === "MANAGER"} />
          </div>
        )}
      </div>
      {plan.notes && <p className="mb-6 max-w-prose rounded-[18px] bg-muted/50 px-5 py-4 text-sm whitespace-pre-wrap">{plan.notes}</p>}
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 [&>*]:min-w-0">
        {plan.days.map((d, i) => (
          <div key={d.id} className="animate-row-in" style={{ "--i": i } as CSSProperties}>
            <Panel title={d.title} description={`${d.exercises.length} exercise${d.exercises.length === 1 ? "" : "s"}`}>
              <ol className="-my-2.5 divide-y text-sm">
                {d.exercises.map((e, j) => (
                  <li key={e.id} className="flex gap-3 py-2.5">
                    <span className="type-fig w-5 shrink-0 text-right text-muted-foreground tabular-nums">{j + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="font-medium">{e.name}</span>
                        {doseText(e) && <span className="text-muted-foreground tabular-nums">{doseText(e)}</span>}
                      </span>
                      {e.notes && <span className="mt-0.5 block text-xs text-muted-foreground">{e.notes}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            </Panel>
          </div>
        ))}
      </div>
    </>
  );
}
