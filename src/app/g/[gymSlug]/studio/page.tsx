import type { Metadata } from "next";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { STUDIO_GROUP_LABELS, STUDIO_SET_LABELS } from "@/domain/studio";
import { getStudioSettings, studioAvailable } from "@/server/services/studio/settings";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { PlanStudioTick, StudioSwitch } from "./studio-forms";

export const metadata: Metadata = { title: "GymPilot Studio" };

const days = (n: number) => (n % 30 === 0 ? `${n / 30} month${n === 30 ? "" : "s"}` : `${n} days`);

/** GymPilot Studio (owners and managers): show the exercise library to members and choose which plans include it. */
export default async function StudioPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "plans.manage")) return <AccessDenied what="GymPilot Studio" />;
  const header = <PageHeader title="GymPilot Studio" description="Exercise videos in the member app. Free with the plans you choose: a reason to pick a longer membership." />;
  if (!studioAvailable(ctx)) {
    return (
      <>
        {header}
        <Card>
          <CardHeader>
            <CardTitle>GymPilot Studio</CardTitle>
            <CardDescription>Studio is part of a higher GymPilot plan.</CardDescription>
          </CardHeader>
        </Card>
      </>
    );
  }
  const s = await getStudioSettings(ctx);
  const readOnly = !ctx.access.writable || !!ctx.supportSessionId;
  return (
    <>
      {header}
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Show Studio to members</CardTitle>
            <CardDescription>
              {s.clipCount} exercise videos. Members on the plans ticked below watch them all; everyone else can watch one free video in each group and is offered a longer plan.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <StudioSwitch gymSlug={ctx.gym.slug} enabled={s.enabled} readOnly={readOnly} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Plans that include Studio</CardTitle>
            <CardDescription>Members get Studio as soon as they pay for a ticked plan, even if it starts later, and lose it when it ends.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-1">
            {s.plans.length === 0 && <p className="text-sm text-muted-foreground">No membership plans yet.</p>}
            {s.plans.map((p) => (
              <div key={p.id} className="flex items-center gap-2">
                <PlanStudioTick gymSlug={ctx.gym.slug} planId={p.id} label={`${p.name} · ${days(p.durationDays)}`} included={p.includesStudio} readOnly={readOnly} />
                {!p.isActive && <Badge variant="secondary">Not on sale</Badge>}
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>This month</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-6">
            <dl className="grid grid-cols-2 gap-4 sm:max-w-md">
              <div>
                <dt className="text-sm text-muted-foreground">Members with Studio</dt>
                <dd className="text-2xl font-semibold tabular-nums">{s.stats.membersWithStudio}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">Videos played</dt>
                <dd className="text-2xl font-semibold tabular-nums">{s.stats.playsThisMonth}</dd>
              </div>
            </dl>
            {s.stats.top.length > 0 && (
              <div className="grid gap-2">
                <h3 className="text-sm font-medium">Most watched</h3>
                <ol className="grid gap-1 text-sm">
                  {s.stats.top.map((t, i) => (
                    <li key={t.clipId} className="flex justify-between gap-4">
                      <span>
                        {i + 1}. {t.name} <span className="text-muted-foreground">· {STUDIO_GROUP_LABELS[t.group]} · {STUDIO_SET_LABELS[t.set]}</span>
                      </span>
                      <span className="tabular-nums">{t.plays}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
