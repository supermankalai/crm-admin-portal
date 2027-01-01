import "server-only";
import type { FoodView } from "@/server/services/diet/foods";
import type { DietPlanView } from "@/server/services/diet/plans";
import { foodPhotoSrc } from "./diet-shared";
import type { BuilderFood, BuilderPlan } from "./plan-builder";

/** Server data → the plan builder's props. */

export const builderFoods = (gymSlug: string, foods: FoodView[]): BuilderFood[] => foods.map((f) => ({ ...f, photoSrc: foodPhotoSrc(gymSlug, f) }));

/** The library plus any archived foods the plan still uses (so they show and stay). */
export function foodsForPlan(gymSlug: string, library: FoodView[], plan: DietPlanView | null): BuilderFood[] {
  const seen = new Set(library.map((f) => f.id));
  const extra = plan ? [...plan.workoutMeals, ...plan.restMeals].flatMap((m) => m.items.map((i) => i.food)).filter((f) => !seen.has(f.id) && (seen.add(f.id), true)) : [];
  return builderFoods(gymSlug, [...library, ...extra]);
}

export function builderPlan(p: DietPlanView): BuilderPlan {
  const meals = (ms: DietPlanView["workoutMeals"]) => ms.map((m) => ({ id: m.id, name: m.name, atMinute: m.atMinute, items: m.items.map((i) => ({ foodId: i.food.id, qtyTenths: i.qtyTenths, isSwap: i.isSwap })) }));
  return {
    title: p.title,
    goal: p.goal,
    foodType: p.foodType,
    kcalTarget: p.kcalTarget,
    proteinTargetG: p.proteinTargetG,
    carbsTargetG: p.carbsTargetG,
    fatTargetG: p.fatTargetG,
    hasRestDay: p.hasRestDay,
    restKcalTarget: p.restKcalTarget,
    restCarbsTargetG: p.restCarbsTargetG,
    waterMl: p.waterMl,
    notes: p.notes ?? "",
    status: p.status,
    workoutMeals: meals(p.workoutMeals),
    restMeals: meals(p.restMeals),
  };
}
