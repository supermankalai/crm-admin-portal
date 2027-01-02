import Link from "next/link";
import { Pencil, Printer, Salad } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { formatDate, localDate } from "@/domain/dates";
import { DIET_GOAL_LABELS, MEAL_LOG_LABELS, PLAN_FOOD_TYPE_LABELS, glassesFor, litres, type CellState } from "@/domain/diet";
import { gymBase } from "@/lib/gym-url";
import { cn } from "@/lib/utils";
import { listDietPlans, memberDietForStaff } from "@/server/services/diet/plans";
import type { TenantContext } from "@/server/tenant/types";
import { PLAN_STATUS } from "../../diet/diet-shared";
import { GiveTemplateToMember } from "../../diet/plan-controls";

const CELL: Record<CellState, { cls: string; label: string }> = {
  AS_PLANNED: { cls: "bg-emerald-600", label: MEAL_LOG_LABELS.AS_PLANNED },
  SWAPPED: { cls: "bg-sky-400", label: MEAL_LOG_LABELS.SWAPPED },
  SKIPPED: { cls: "bg-red-500", label: MEAL_LOG_LABELS.SKIPPED },
  OPEN: { cls: "border-2 border-dashed border-muted-foreground/40", label: "Not ticked" },
  LATER: { cls: "bg-muted", label: "Later" },
  NONE: { cls: "", label: "No meal" },
};
const LEGEND: CellState[] = ["AS_PLANNED", "SWAPPED", "SKIPPED", "OPEN"];
const dayName = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" });

/** The member page's Diet tab: their plan, how well they follow it this week, meal photos, water and earlier plans. */
export async function DietTab({ ctx, gymSlug, memberId, memberName }: { ctx: TenantContext; gymSlug: string; memberId: string; memberName: string }) {
  const [{ active, week, photos, earlier }, { plans: templates }] = await Promise.all([memberDietForStaff(ctx, memberId), listDietPlans(ctx, { kind: "templates", status: "ACTIVE" })]);
  const canWrite = ctx.access.writable && !ctx.supportSessionId;
  const tz = ctx.gym.timezone;
  const today = localDate(new Date(), tz);
  const base = `${gymBase(gymSlug)}/diet`;
  const tpl = templates.map((t) => ({ id: t.id, title: t.title, detail: `${t.kcalTarget} kcal, ${PLAN_FOOD_TYPE_LABELS[t.foodType].toLowerCase()}` }));
  const first = memberName.split(" ")[0];

  if (!active || !week) {
    return (
      <div className="grid gap-5">
        <Panel>
          <EmptyState
            icon={<Salad />}
            title={`${first} has no diet plan`}
            description="Give a copy of one of your templates, or build a plan just for them. They tick their meals in the app."
            action={
              canWrite && (
                <div className="flex flex-wrap justify-center gap-2">
                  <GiveTemplateToMember gymSlug={gymSlug} memberId={memberId} memberName={first} templates={tpl} today={today} />
                  <Button asChild>
                    <Link href={`${base}/new?member=${memberId}`}>Build a plan for {first}</Link>
                  </Button>
                </div>
              )
            }
          />
        </Panel>
        {earlier.length > 0 && <History gymSlug={gymSlug} rows={earlier} tz={tz} />}
      </div>
    );
  }

  const g = week.grid;
  const goal = glassesFor(active.waterMl);
  const waterDays = week.dates.filter((d) => d <= today);
  const avgGlasses = waterDays.length ? waterDays.reduce((s, d) => s + (week.water[d] ?? 0), 0) / waterDays.length : 0;

  return (
    <div className="grid gap-5">
      <Panel
        title="Diet plan"
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href={`${base}/${active.id}/print`} target="_blank">
                <Printer aria-hidden /> Print
              </Link>
            </Button>
            {canWrite && <GiveTemplateToMember gymSlug={gymSlug} memberId={memberId} memberName={first} templates={tpl} today={today} label="Change plan" />}
            <Button size="sm" asChild>
              <Link href={`${base}/${active.id}`}>
                <Pencil aria-hidden /> {active.canEdit && canWrite ? `Edit for ${first}` : "Open plan"}
              </Link>
            </Button>
          </div>
        }
      >
        <p className="text-lg font-semibold">{active.title}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {DIET_GOAL_LABELS[active.goal]}, {PLAN_FOOD_TYPE_LABELS[active.foodType].toLowerCase()}. {active.kcalTarget.toLocaleString("en-IN")} kcal and {active.proteinTargetG} g protein a day
          {active.hasRestDay && active.restKcalTarget ? ` (${active.restKcalTarget.toLocaleString("en-IN")} kcal on rest days)` : ""}. Since {formatDate(localDate(new Date(active.createdAt), tz), tz)}, by {active.trainer}
          {active.reviewOn ? `. Review on ${formatDate(active.reviewOn, tz)}` : ""}.
        </p>
        {active.notes && <p className="mt-3 whitespace-pre-line rounded-[10px] bg-muted px-3 py-2 text-sm">{active.notes}</p>}
      </Panel>

      <Panel
        title={g.pct === null ? "This week" : `This week: followed ${g.pct}%`}
        description={g.pct === null ? `Nothing due yet. ${first} ticks each meal in the app.` : `${g.followed} of ${g.counted} meals so far were eaten as planned or swapped.`}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] border-separate border-spacing-1 text-sm">
            <thead>
              <tr>
                <th className="text-left font-normal text-muted-foreground" scope="col">
                  <span className="sr-only">Meal</span>
                </th>
                {week.dates.map((d) => (
                  <th key={d} scope="col" className={cn("w-12 text-center text-xs font-normal", d === today ? "font-semibold text-foreground" : "text-muted-foreground")}>
                    {dayName(d)}
                    {week.dayTypes[d] === "REST" && <span className="block text-[10px]">rest</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {g.rows.map((r) => (
                <tr key={r.name}>
                  <th scope="row" className="pr-2 text-left font-medium">
                    {r.name}
                  </th>
                  {r.cells.map((c) => (
                    <td key={c.date} className="text-center">
                      <span title={`${r.name}, ${dayName(c.date)}: ${CELL[c.state].label}`} className={cn("mx-auto block h-6 w-9 rounded-[6px]", CELL[c.state].cls)}>
                        <span className="sr-only">{CELL[c.state].label}</span>
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {LEGEND.map((s) => (
            <span key={s} className="inline-flex items-center gap-1.5">
              <span className={cn("inline-block h-3 w-4 rounded-[3px]", CELL[s].cls)} aria-hidden /> {CELL[s].label}
            </span>
          ))}
        </div>
        {g.mostMissed && (
          <p className="mt-3 text-sm">
            Most missed: <span className="font-medium">{g.mostMissed.name}</span> ({g.mostMissed.times} times this week).
          </p>
        )}
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Water this week" description={`${litres(Math.round(avgGlasses))} L a day on average, of ${litres(goal)} L (${goal} glasses).`}>
          <ul className="flex items-end gap-2" aria-label="Glasses of water each day">
            {week.dates.map((d) => {
              const n = week.water[d] ?? 0;
              return (
                <li key={d} className="grid flex-1 justify-items-center gap-1 text-xs text-muted-foreground">
                  <span className="tabular-nums text-foreground">{d <= today ? n : ""}</span>
                  <span className="flex h-16 w-full items-end overflow-hidden rounded-[6px] bg-muted" aria-hidden>
                    <span className="w-full rounded-[6px] bg-sky-500" style={{ height: `${Math.min(100, (n / Math.max(goal, 1)) * 100)}%` }} />
                  </span>
                  <span>{dayName(d)}</span>
                  <span className="sr-only">{d <= today ? `${n} glasses` : "later"}</span>
                </li>
              );
            })}
          </ul>
        </Panel>
        <Panel title="Meal photos" description={photos.length ? `From ${first}, last two weeks.` : `${first} hasn't added meal photos yet.`}>
          {photos.length > 0 && (
            <ul className="grid grid-cols-3 gap-2">
              {photos.map((p) => (
                <li key={`${p.mealId}-${p.onDate}`} className="grid gap-1">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/g/${gymSlug}/diet/meal-photo?member=${memberId}&meal=${p.mealId}&date=${p.onDate}`} alt={`${p.meal}, ${dayName(p.onDate)}`} loading="lazy" className="aspect-square w-full rounded-[10px] bg-muted object-cover" />
                  <span className="text-xs leading-tight">
                    {p.meal}, {dayName(p.onDate)}
                    <span className="block text-muted-foreground">{p.status === "SWAPPED" && p.swapFood ? `Swapped to ${p.swapFood}` : MEAL_LOG_LABELS[p.status]}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {earlier.length > 0 && <History gymSlug={gymSlug} rows={earlier} tz={tz} />}
    </div>
  );
}

function History({ gymSlug, rows, tz }: { gymSlug: string; rows: { id: string; title: string; status: "ACTIVE" | "DRAFT" | "ARCHIVED"; trainer: string; createdAt: string; updatedAt: string }[]; tz: string }) {
  return (
    <Panel title="Earlier plans" body="flush">
      <ul className="divide-y">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
            <div>
              <Link href={`${gymBase(gymSlug)}/diet/${r.id}`} className="font-medium hover:underline">
                {r.title}
              </Link>
              <p className="text-xs text-muted-foreground">
                {formatDate(localDate(new Date(r.createdAt), tz), tz)} to {formatDate(localDate(new Date(r.updatedAt), tz), tz)}, by {r.trainer}
              </p>
            </div>
            <StatusDot tone={PLAN_STATUS[r.status].tone}>{PLAN_STATUS[r.status].label}</StatusDot>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
