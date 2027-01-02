import type { PrismaClient } from "@/generated/prisma/client";
import { BUILTIN_FOODS, type DayType } from "@/domain/diet";
import { encryptField } from "@/server/crypto";
import { GYMS } from "./config";
import { at, dateOnly, id } from "./lib";

/**
 * Diet plans: every gym's food library (the built-in foods), two templates by the first trainer
 * and an active plan for the demo member (member1@<gym domain>) with the last six days ticked, so
 * the web Diet tab, the phone's Today's diet and the trainer's Diet check all have something to show.
 * Deterministic (no faker).
 */

type Meal = { name: string; at: number; foods: [string, number][]; swaps?: [string, number][] };

const WORKOUT_MEALS: Meal[] = [
  { name: "Breakfast", at: 480, foods: [["idli", 15], ["sambar", 10]], swaps: [["pesarattu", 10], ["oats", 10]] },
  { name: "Mid-morning", at: 660, foods: [["sprouts", 10], ["buttermilk", 10]] },
  { name: "Lunch", at: 810, foods: [["brownrice", 10], ["dal", 10], ["poriyal", 10], ["curd", 10]], swaps: [["chapati", 20], ["millet", 10]] },
  { name: "Evening", at: 1050, foods: [["sundal", 10], ["guava", 10]] },
  { name: "Dinner", at: 1230, foods: [["chapati", 20], ["paneer", 10], ["salad", 10]], swaps: [["soya", 10]] },
];

const REST_MEALS: Meal[] = [
  { name: "Breakfast", at: 480, foods: [["ragi", 10], ["egg", 20]] },
  { name: "Lunch", at: 810, foods: [["millet", 10], ["rajma", 10], ["salad", 10]] },
  { name: "Dinner", at: 1230, foods: [["chapati", 20], ["dal", 10]] },
];

const TEMPLATES = [
  { title: "Fat loss – veg (template)", goal: "FAT_LOSS", foodType: "VEG", kcal: 1700, protein: 95, carbs: 190, fat: 50, rest: true },
  { title: "Muscle gain – non-veg (template)", goal: "MUSCLE_GAIN", foodType: "NON_VEG", kcal: 2600, protein: 150, carbs: 320, fat: 75, rest: false },
] as const;

// What the demo member logged on each of the last six days: a meal index → status (a swap picks the meal's first swap).
const LOG_PATTERN: ("A" | "S" | "X" | null)[][] = [
  ["A", "A", "S", "A", "A"],
  ["A", null, "A", "A", "X"],
  ["A", "A", "A", "X", "A"],
  ["S", "A", "A", "A", "A"],
  ["A", "A", null, "A", "S"],
  ["A", "A", "A", "A", "A"],
];

export async function seedDiet(db: PrismaClient) {
  for (const spec of GYMS) {
    const gym = await db.gym.findUniqueOrThrow({ where: { slug: spec.slug }, select: { id: true } });
    const gymId = gym.id;
    const trainers = await db.staffMember.findMany({ where: { gymId, role: "TRAINER", status: "ACTIVE" }, select: { id: true, user: { select: { email: true } } } });
    trainers.sort((a, b) => (a.user.email ?? "").localeCompare(b.user.email ?? "", undefined, { numeric: true }));
    const trainer = trainers[0];
    if (!trainer) continue;

    const foods = BUILTIN_FOODS.map((f) => ({ id: id(), gymId, builtinKey: f.key, name: f.name, category: f.category, foodType: f.foodType, portion: f.portion, kcal: f.kcal, proteinDg: f.proteinDg, carbsDg: f.carbsDg, fatDg: f.fatDg, createdAt: at(-60, 9) }));
    await db.dietFood.createMany({ data: foods });
    const food = new Map(foods.map((f) => [f.builtinKey, f.id]));

    const createPlan = async (p: { title: string; goal: (typeof TEMPLATES)[number]["goal"]; foodType: (typeof TEMPLATES)[number]["foodType"]; kcal: number; protein: number; carbs: number; fat: number; rest: boolean }, memberId: string | null, status: "DRAFT" | "ACTIVE", daysAgo: number, notes: string | null) => {
      const planId = id();
      await db.dietPlan.create({
        data: {
          id: planId, gymId, trainerId: trainer.id, memberId, title: p.title, goal: p.goal, foodType: p.foodType,
          kcalTarget: p.kcal, proteinTargetG: p.protein, carbsTargetG: p.carbs, fatTargetG: p.fat,
          hasRestDay: p.rest, restKcalTarget: p.rest ? p.kcal - 200 : null, restCarbsTargetG: p.rest ? p.carbs - 40 : null, waterMl: 3000,
          notesEnc: notes ? encryptField(notes, { gymId, model: "DietPlan", field: "notes", recordId: planId }) : null,
          reviewOn: memberId ? dateOnly(14) : null, status, createdAt: at(-daysAgo, 11),
        },
      });
      const meals: { id: string; dayType: DayType; swaps: string[] }[] = [];
      const add = async (list: Meal[], dayType: DayType) => {
        for (const [position, m] of list.entries()) {
          const mealId = id();
          await db.dietMeal.create({ data: { id: mealId, gymId, planId, dayType, position, name: m.name, atMinute: m.at } });
          const items = [...m.foods.map(([k, q]) => ({ k, q, isSwap: false })), ...(m.swaps ?? []).map(([k, q]) => ({ k, q, isSwap: true }))];
          await db.dietMealItem.createMany({ data: items.map((it, i) => ({ gymId, mealId, foodId: food.get(it.k)!, position: i, qtyTenths: it.q, isSwap: it.isSwap })) });
          meals.push({ id: mealId, dayType, swaps: (m.swaps ?? []).map(([k]) => food.get(k)!) });
        }
      };
      await add(WORKOUT_MEALS, "WORKOUT");
      if (p.rest) await add(REST_MEALS, "REST");
      return { planId, meals };
    };

    for (const t of TEMPLATES) await createPlan(t, null, "DRAFT", 45, null);

    const demo = await db.memberAccount.findFirst({ where: { gymId, user: { email: `member1@${spec.emailDomain}` } }, select: { memberId: true } });
    if (!demo) continue;
    const { meals } = await createPlan(TEMPLATES[0], demo.memberId, "ACTIVE", 10, "Good start. Don't skip the sprouts before a workout: they help with the protein.");
    const workout = meals.filter((m) => m.dayType === "WORKOUT");
    for (const [d, row] of LOG_PATTERN.entries()) {
      const offset = -(LOG_PATTERN.length - d);
      await db.dietDayLog.create({ data: { gymId, memberId: demo.memberId, onDate: dateOnly(offset), dayType: "WORKOUT", glasses: 7 + (d % 5) } });
      const logs = row.flatMap((s, i) => {
        if (!s) return [];
        const meal = workout[i];
        const swap = s === "S" ? (meal.swaps[0] ?? null) : null;
        return [{ gymId, memberId: demo.memberId, mealId: meal.id, onDate: dateOnly(offset), status: s === "A" || (s === "S" && !swap) ? ("AS_PLANNED" as const) : s === "S" ? ("SWAPPED" as const) : ("SKIPPED" as const), swapFoodId: swap, createdAt: at(offset, 21) }];
      });
      await db.dietMealLog.createMany({ data: logs });
    }
  }
}
