import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { AccessDenied } from "@/components/access-denied";
import { FigureStrip } from "@/components/figure-strip";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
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
        <Panel title="Not in your GymPilot plan" description="Studio is part of a higher GymPilot plan.">
          <p className="text-sm text-muted-foreground">Ask the GymPilot team to move you to a plan with Studio.</p>
        </Panel>
      </>
    );
  }
  const s = await getStudioSettings(ctx);
  const readOnly = !ctx.access.writable || !!ctx.supportSessionId;
  return (
    <>
      {header}
      <div className="grid gap-4">
        <Panel
          title="Studio in the member app"
          description={`${s.clipCount} exercise videos. Members on the plans ticked below watch them all. Everyone else can watch one free video in each group and is offered a longer plan.`}
          action={s.enabled ? <StatusDot tone="good">On for members</StatusDot> : <StatusDot tone="neutral">Hidden from members</StatusDot>}
        >
          <StudioSwitch gymSlug={ctx.gym.slug} enabled={s.enabled} readOnly={readOnly} />
        </Panel>

        <FigureStrip
          className="sm:grid-cols-3"
          items={[
            { label: "Members with Studio", value: s.stats.membersWithStudio.toLocaleString("en-IN"), hint: "Right now", lead: true },
            { label: "Videos played", value: s.stats.playsThisMonth.toLocaleString("en-IN"), hint: "This month" },
            { label: "Videos in the library", value: s.clipCount.toLocaleString("en-IN"), hint: "Men's and women's sets" },
          ]}
        />

        <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <Panel title="Plans that include Studio" description="Members get Studio as soon as they pay for a ticked plan, even if it starts later, and lose it when it ends.">
            {s.plans.length === 0 ? (
              <p className="text-sm text-muted-foreground">No membership plans yet.</p>
            ) : (
              <ul className="-my-1.5 divide-y">
                {s.plans.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3 py-0.5">
                    <PlanStudioTick gymSlug={ctx.gym.slug} planId={p.id} label={`${p.name}, ${days(p.durationDays)}`} included={p.includesStudio} readOnly={readOnly} />
                    {!p.isActive && <StatusDot tone="neutral">Not on sale</StatusDot>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Most watched" description="This month.">
            {s.stats.top.length === 0 ? (
              <p className="text-sm text-muted-foreground">No videos played this month yet.</p>
            ) : (
              <ol className="-my-3 divide-y text-sm">
                {s.stats.top.map((t, i) => (
                  <li key={t.clipId} className="flex animate-row-in items-baseline gap-3 py-3" style={{ "--i": i } as CSSProperties}>
                    <span className="w-5 shrink-0 text-muted-foreground tabular-nums">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{t.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {STUDIO_GROUP_LABELS[t.group]}, {STUDIO_SET_LABELS[t.set]}
                      </span>
                    </span>
                    <span className="tabular-nums">
                      {t.plays.toLocaleString("en-IN")} <span className="text-muted-foreground">{t.plays === 1 ? "play" : "plays"}</span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
