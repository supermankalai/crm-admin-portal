import { z } from "zod";
import { isDateString } from "../domain/dates";
import { DAY_TYPES, DIET_CATEGORIES, DIET_GOALS, DIET_LIMITS, FOOD_TYPES, MEAL_LOG_STATUSES } from "../domain/diet";

/** Diet plans: the food library, the plan builder, giving a plan, and the member's logs. */

const id = z.string().trim().min(1).max(64);
const L = DIET_LIMITS;

/** A number typed in a form ("12.5"), or sent as a number; must fall in [min, max]. */
const num = (label: string, min: number, max: number, opts: { whole?: boolean } = {}) =>
  z.union([z.number(), z.string().trim()]).transform((v, ctx) => {
    const n = typeof v === "number" ? v : v === "" ? NaN : Number(v.replace(",", "."));
    if (!Number.isFinite(n) || n < min || n > max || (opts.whole && !Number.isInteger(n))) {
      ctx.addIssue({ code: "custom", message: `${label}: ${opts.whole ? "a whole number " : ""}from ${min} to ${max}` });
      return z.NEVER;
    }
    return n;
  });

/** Grams with one decimal, stored in tenths. */
const gramsDg = (label: string) => num(label, 0, L.gramsDg / 10).transform((g) => Math.round(g * 10));

// ─────────────────────────────── Food library ───────────────────────────────

export const dietFoodSchema = z.object({
  name: z.string().trim().min(1, "Name the food").max(L.foodName, `At most ${L.foodName} characters`),
  category: z.enum(DIET_CATEGORIES, "Choose a category"),
  foodType: z.enum(FOOD_TYPES, "Choose veg, egg or non-veg"),
  portion: z.string().trim().min(1, "Say what one portion is, like 2 idli or 1 cup").max(L.portion, `At most ${L.portion} characters`),
  kcal: num("Calories", 0, L.kcal, { whole: true }),
  protein: gramsDg("Protein"),
  carbs: gramsDg("Carbs"),
  fat: gramsDg("Fat"),
});
export type DietFoodInput = z.output<typeof dietFoodSchema>;
export type DietFoodFormValues = z.input<typeof dietFoodSchema>;

export const dietFoodFiltersSchema = z.object({
  q: z.string().trim().max(60).optional().catch(undefined),
  category: z.enum(DIET_CATEGORIES).optional().catch(undefined),
  foodType: z.enum(FOOD_TYPES).optional().catch(undefined),
  archived: z.enum(["1"]).optional().catch(undefined),
});

// ─────────────────────────────── Plans ───────────────────────────────

const mealItemSchema = z.object({
  foodId: id,
  qtyTenths: z.number().int().min(1, "Quantity must be more than 0").max(L.qtyTenths, `At most ${L.qtyTenths / 10} portions`),
  isSwap: z.boolean(),
});

const mealSchema = z
  .object({
    /** The meal being edited (kept so a member's ticks and photos stay with it); new meals have none. */
    id: id.optional(),
    name: z.string().trim().min(1, "Name the meal").max(L.mealName),
    atMinute: z.number().int().min(0).max(1439).nullable(),
    items: z.array(mealItemSchema).max(L.itemsPerMeal, `At most ${L.itemsPerMeal} foods in a meal`),
  })
  .refine((m) => m.items.some((i) => !i.isSwap), { message: "Add at least one food to each meal", path: ["items"] });

const meals = z.array(mealSchema).max(L.mealsPerDay, `At most ${L.mealsPerDay} meals a day`);

export const dietPlanSchema = z
  .object({
    title: z.string().trim().min(1, "Give the plan a title").max(L.planTitle),
    goal: z.enum(DIET_GOALS),
    foodType: z.enum(FOOD_TYPES),
    kcalTarget: z.number().int().min(L.kcalTarget[0]).max(L.kcalTarget[1]),
    proteinTargetG: z.number().int().min(L.proteinTarget[0]).max(L.proteinTarget[1]),
    carbsTargetG: z.number().int().min(L.carbsTarget[0]).max(L.carbsTarget[1]),
    fatTargetG: z.number().int().min(L.fatTarget[0]).max(L.fatTarget[1]),
    hasRestDay: z.boolean(),
    restKcalTarget: z.number().int().min(L.kcalTarget[0]).max(L.kcalTarget[1]).nullable(),
    restCarbsTargetG: z.number().int().min(L.carbsTarget[0]).max(L.carbsTarget[1]).nullable(),
    waterMl: z.number().int().min(L.waterMl[0]).max(L.waterMl[1]),
    notes: z
      .string()
      .trim()
      .max(L.notes, `At most ${L.notes} characters`)
      .transform((v) => (v === "" ? null : v)),
    status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]),
    workoutMeals: meals.min(1, "Add at least one meal"),
    restMeals: meals,
  })
  .refine((p) => !p.hasRestDay || p.restMeals.length > 0, { message: "Add the rest-day meals, or turn off the rest day", path: ["restMeals"] })
  .transform((p) => (p.hasRestDay ? p : { ...p, restMeals: [], restKcalTarget: null, restCarbsTargetG: null }));
export type DietPlanInput = z.output<typeof dietPlanSchema>;
export type DietPlanFormValues = z.input<typeof dietPlanSchema>;

/** Creating a plan: a template (no member) or straight for a client. */
export const createDietPlanSchema = z.object({ memberId: id.nullable(), plan: dietPlanSchema });

export const giveDietPlanSchema = z.object({
  memberId: id,
  reviewOn: z
    .string()
    .trim()
    .refine((v) => v === "" || isDateString(v), "Choose a date")
    .transform((v) => (v === "" ? null : v)),
});

// ─────────────────────────────── Member logs ───────────────────────────────

const day = z.string().trim().refine(isDateString, "Choose a date");

export const mealLogSchema = z
  .object({ mealId: id, onDate: day, status: z.enum(MEAL_LOG_STATUSES), swapFoodId: id.nullable().default(null) })
  .refine((v) => (v.status === "SWAPPED") === (v.swapFoodId !== null), { message: "Choose what you ate instead", path: ["swapFoodId"] });
export type MealLogInput = z.output<typeof mealLogSchema>;

export const undoMealLogSchema = z.object({ mealId: id, onDate: day });

export const waterSchema = z.object({ onDate: day, glasses: z.number().int().min(0).max(40) });

export const dayTypeSchema = z.object({ onDate: day, dayType: z.enum(DAY_TYPES) });

export const shoppingDaysSchema = z.union([z.literal(3), z.literal(7)]);
