import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccessDenied } from "@/components/access-denied";
import { formatDate, localDate } from "@/domain/dates";
import { DAY_TYPE_LABELS, DIET_GOAL_LABELS, PLAN_FOOD_TYPE_LABELS, glassesFor, litres, mealTimeLabel, qtyLabel, sumTotals } from "@/domain/diet";
import { NotFoundError } from "@/server/errors";
import { getDietPlan, type DietPlanView } from "@/server/services/diet/plans";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { PrintButton } from "../../../marketing/poster/print-button";
import { FoodThumb, foodPhotoSrc } from "../../diet-shared";

export const metadata: Metadata = { title: "Diet plan" };

/** A plain, printable plan (print or "Save as PDF" from the browser) to hand or send to a member. */
export default async function PrintDietPlanPage({ params }: { params: Promise<{ gymSlug: string; planId: string }> }) {
  const { gymSlug, planId } = await params;
  const ctx = await requireGymAccess(gymSlug);
  if (!hasPermission(ctx, "workouts.manage")) return <AccessDenied what="diet plans" />;
  const plan = await getDietPlan(ctx, planId).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const days: [string, DietPlanView["workoutMeals"], number, number][] = plan.hasRestDay
    ? [
        [DAY_TYPE_LABELS.WORKOUT, plan.workoutMeals, plan.kcalTarget, plan.carbsTargetG],
        [DAY_TYPE_LABELS.REST, plan.restMeals, plan.restKcalTarget ?? plan.kcalTarget, plan.restCarbsTargetG ?? plan.carbsTargetG],
      ]
    : [["Every day", plan.workoutMeals, plan.kcalTarget, plan.carbsTargetG]];

  return (
    <div className="mx-auto grid max-w-[190mm] gap-6 bg-white p-8 text-black print:p-0">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-neutral-600">{ctx.gym.name}</p>
          <h1 className="text-2xl font-semibold">{plan.title}</h1>
          <p className="mt-1 text-sm text-neutral-700">
            {plan.member ? `For ${plan.member.name}. ` : ""}
            {DIET_GOAL_LABELS[plan.goal]}, {PLAN_FOOD_TYPE_LABELS[plan.foodType].toLowerCase()}. By {plan.trainer}, {formatDate(localDate(new Date(plan.updatedAt), ctx.gym.timezone), ctx.gym.timezone)}.
          </p>
          <p className="mt-1 text-sm text-neutral-700">
            Daily targets: {plan.kcalTarget.toLocaleString("en-IN")} kcal, {plan.proteinTargetG} g protein, {plan.carbsTargetG} g carbs, {plan.fatTargetG} g fat. Water {litres(glassesFor(plan.waterMl))} L ({glassesFor(plan.waterMl)} glasses).
          </p>
        </div>
        <PrintButton />
      </div>
      {plan.notes && <p className="whitespace-pre-line rounded-lg border border-neutral-300 p-3 text-sm">{plan.notes}</p>}
      {days.map(([label, meals, kcal, carbs]) => {
        const t = sumTotals(meals.flatMap((m) => m.items.filter((i) => !i.isSwap)));
        return (
          <section key={label} className="break-inside-avoid-page">
            <h2 className="mb-2 border-b border-neutral-400 pb-1 text-lg font-semibold">
              {label}{" "}
              <span className="text-sm font-normal text-neutral-600">
                {t.kcal.toLocaleString("en-IN")} of {kcal.toLocaleString("en-IN")} kcal, {t.protein} g protein, {t.carbs} of {carbs} g carbs
              </span>
            </h2>
            <ol className="grid gap-3">
              {meals.map((m) => (
                <li key={m.id} className="break-inside-avoid">
                  <p className="font-medium">
                    {m.name}
                    {m.atMinute !== null && <span className="font-normal text-neutral-600">, {mealTimeLabel(m.atMinute)}</span>}
                  </p>
                  <ul className="mt-1 grid gap-1">
                    {m.items
                      .filter((i) => !i.isSwap)
                      .map((i) => (
                        <li key={i.food.id} className="flex items-center gap-2 text-sm">
                          <FoodThumb src={foodPhotoSrc(gymSlug, i.food)} name={i.food.name} className="size-8 rounded-md" />
                          <span>
                            {i.food.name}: {qtyLabel(i.qtyTenths, i.food.portion)}
                          </span>
                        </li>
                      ))}
                  </ul>
                  {m.items.some((i) => i.isSwap) && (
                    <p className="mt-1 text-sm text-neutral-700">
                      Or swap with:{" "}
                      {m.items
                        .filter((i) => i.isSwap)
                        .map((i) => `${i.food.name} (${qtyLabel(i.qtyTenths, i.food.portion)})`)
                        .join(", ")}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </section>
        );
      })}
      <p className="text-xs text-neutral-500">Values are approximate. Tick your meals in the {ctx.gym.name} app.</p>
    </div>
  );
}
