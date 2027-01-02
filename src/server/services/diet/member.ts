import "server-only";
import { randomUUID } from "node:crypto";
import { addDays, diffDays, fromDateString, localDate, toDateString, type DateString } from "@/domain/dates";
import { glassesFor, shoppingList, sumTotals, type DayType, type MealLogStatus } from "@/domain/diet";
import type { MealLogInput } from "@/lib/validation/diet";
import { tryDecrypt } from "@/server/crypto";
import type { Tx } from "@/server/db/context";
import { NotFoundError, ValidationError } from "@/server/errors";
import { getStorage } from "@/server/storage";
import { inTenant } from "@/server/tenant/guards";
import { inMember, type MemberContext } from "@/server/tenant/member";
import type { TenantContext } from "@/server/tenant/types";
import { assertMemberWritable } from "../fitness/common";
import { processPhoto } from "../fitness/progress";
import { staffNamesForMember } from "../fitness/workouts";
import { MEALS_SELECT, mealView, weekFor, type MealView } from "./plans";

/**
 * The member's side of diet plans: today's meals, ticking them off, swaps, water, rest days, the
 * shopping list and meal photos. RLS lets a member read only their own active plan and write logs
 * only for its meals; these functions give clear errors first.
 */

/** Members log today and the past week; not the future. */
const LOG_WINDOW_DAYS = 6;

async function activePlan(tx: Tx, memberId: string) {
  return tx.dietPlan.findFirst({
    where: { memberId, status: "ACTIVE" },
    select: {
      id: true,
      title: true,
      goal: true,
      foodType: true,
      kcalTarget: true,
      proteinTargetG: true,
      carbsTargetG: true,
      fatTargetG: true,
      hasRestDay: true,
      restKcalTarget: true,
      restCarbsTargetG: true,
      waterMl: true,
      notesEnc: true,
      reviewOn: true,
      trainerId: true,
      createdAt: true,
      meals: MEALS_SELECT,
    },
  });
}

function assertLogDate(onDate: DateString, today: DateString) {
  const back = diffDays(onDate, today); // days ago
  if (back < 0) throw new ValidationError("You can't log a day that hasn't happened yet.");
  if (back > LOG_WINDOW_DAYS) throw new ValidationError("You can log meals from the last 7 days only.");
}

const today = (ctx: MemberContext) => localDate(new Date(), ctx.gym.timezone);

export type MemberMeal = MealView & { log: { id: string; status: MealLogStatus; swapFoodId: string | null; hasPhoto: boolean } | null };

/** Today's diet (or another day in the last week): the day's meals with what was logged, water and totals. */
export async function memberDiet(ctx: MemberContext, date?: DateString) {
  const now = today(ctx);
  const onDate = date ?? now;
  assertLogDate(onDate, now);
  return inMember(ctx, async (tx) => {
    const plan = await activePlan(tx, ctx.memberId);
    if (!plan) return { plan: null };
    const dayLog = await tx.dietDayLog.findUnique({ where: { memberId_onDate: { memberId: ctx.memberId, onDate: fromDateString(onDate) } }, select: { dayType: true, glasses: true } });
    const dayType: DayType = plan.hasRestDay && dayLog?.dayType === "REST" ? "REST" : "WORKOUT";
    const meals = plan.meals.map(mealView).filter((m) => m.dayType === dayType);
    const logs = await tx.dietMealLog.findMany({
      where: { memberId: ctx.memberId, onDate: fromDateString(onDate), mealId: { in: meals.map((m) => m.id) } },
      select: { id: true, mealId: true, status: true, swapFoodId: true, photoKey: true },
    });
    const byMeal = new Map(logs.map((l) => [l.mealId, l]));
    const withLogs: MemberMeal[] = meals.map((m) => {
      const l = byMeal.get(m.id);
      return { ...m, log: l ? { id: l.id, status: l.status, swapFoodId: l.swapFoodId, hasPhoto: l.photoKey !== null } : null };
    });
    // What was eaten: the plan's foods for "as planned", the swap food (one portion of the swapped
    // food's planned quantity) for "swapped", nothing for skipped.
    const eaten = sumTotals(
      withLogs.flatMap((m) => {
        if (!m.log || m.log.status === "SKIPPED") return [];
        const main = m.items.filter((i) => !i.isSwap);
        if (m.log.status === "AS_PLANNED") return main.map((i) => ({ food: i.food, qtyTenths: i.qtyTenths }));
        const swap = m.items.find((i) => i.isSwap && i.food.id === m.log!.swapFoodId);
        return swap ? [{ food: swap.food, qtyTenths: swap.qtyTenths }] : [];
      })
    );
    const planned = sumTotals(withLogs.flatMap((m) => m.items.filter((i) => !i.isSwap).map((i) => ({ food: i.food, qtyTenths: i.qtyTenths }))));
    const trainer = (await staffNamesForMember(tx, [plan.trainerId])).get(plan.trainerId) ?? "Your trainer";
    const week = await weekFor(tx, ctx.memberId, { id: plan.id, hasRestDay: plan.hasRestDay, createdAt: plan.createdAt, meals: plan.meals }, now, ctx.gym.timezone);
    return {
      plan: {
        id: plan.id,
        title: plan.title,
        goal: plan.goal,
        foodType: plan.foodType,
        trainer,
        notes: tryDecrypt(plan.notesEnc, { gymId: ctx.gym.id, model: "DietPlan", field: "notes", recordId: plan.id }),
        hasRestDay: plan.hasRestDay,
        reviewOn: plan.reviewOn ? toDateString(plan.reviewOn) : null,
      },
      date: onDate,
      today: now,
      dayType,
      targets: {
        kcal: dayType === "REST" && plan.restKcalTarget ? plan.restKcalTarget : plan.kcalTarget,
        protein: plan.proteinTargetG,
        carbs: dayType === "REST" && plan.restCarbsTargetG ? plan.restCarbsTargetG : plan.carbsTargetG,
        fat: plan.fatTargetG,
      },
      planned,
      eaten,
      water: { glasses: dayLog?.glasses ?? 0, goal: glassesFor(plan.waterMl) },
      meals: withLogs,
      week: { pct: week.grid.pct, followed: week.grid.followed, counted: week.grid.counted },
    };
  });
}

async function mealOfActivePlan(tx: Tx, memberId: string, mealId: string) {
  const meal = await tx.dietMeal.findFirst({
    where: { id: mealId, plan: { memberId, status: "ACTIVE" } },
    select: { id: true, items: { where: { isSwap: true }, select: { foodId: true } } },
  });
  if (!meal) throw new NotFoundError("This meal isn't in your diet plan any more.");
  return meal;
}

/** Tick a meal: as planned, swapped (to one of the meal's swap foods), or skipped. Logging again changes it. */
export async function logMeal(ctx: MemberContext, input: MealLogInput) {
  assertMemberWritable(ctx);
  assertLogDate(input.onDate, today(ctx));
  return inMember(ctx, async (tx) => {
    const meal = await mealOfActivePlan(tx, ctx.memberId, input.mealId);
    if (input.swapFoodId && !meal.items.some((i) => i.foodId === input.swapFoodId)) throw new ValidationError("Your trainer hasn't allowed that swap for this meal.");
    const onDate = fromDateString(input.onDate);
    const data = { status: input.status, swapFoodId: input.swapFoodId };
    await tx.dietMealLog.upsert({
      where: { memberId_mealId_onDate: { memberId: ctx.memberId, mealId: input.mealId, onDate } },
      create: { gymId: ctx.gym.id, memberId: ctx.memberId, mealId: input.mealId, onDate, ...data },
      update: data,
      select: { id: true },
    });
    return { ok: true as const };
  });
}

/** Untick a meal (and drop its photo). */
export async function undoMealLog(ctx: MemberContext, input: { mealId: string; onDate: DateString }) {
  assertMemberWritable(ctx);
  assertLogDate(input.onDate, today(ctx));
  const key = await inMember(ctx, async (tx) => {
    const log = await tx.dietMealLog.findFirst({ where: { memberId: ctx.memberId, mealId: input.mealId, onDate: fromDateString(input.onDate) }, select: { id: true, photoKey: true } });
    if (!log) return null;
    await tx.dietMealLog.delete({ where: { id: log.id } });
    return log.photoKey;
  });
  if (key) await getStorage().remove(key);
  return { ok: true as const };
}

async function upsertDay(ctx: MemberContext, onDate: DateString, data: { glasses?: number; dayType?: DayType }) {
  assertMemberWritable(ctx);
  assertLogDate(onDate, today(ctx));
  return inMember(ctx, async (tx) => {
    const plan = await tx.dietPlan.findFirst({ where: { memberId: ctx.memberId, status: "ACTIVE" }, select: { hasRestDay: true } });
    if (!plan) throw new NotFoundError("You don't have a diet plan yet.");
    if (data.dayType === "REST" && !plan.hasRestDay) throw new ValidationError("Your plan has no rest-day meals.");
    const d = fromDateString(onDate);
    await tx.dietDayLog.upsert({
      where: { memberId_onDate: { memberId: ctx.memberId, onDate: d } },
      create: { gymId: ctx.gym.id, memberId: ctx.memberId, onDate: d, ...data },
      update: data,
      select: { id: true },
    });
    return { ok: true as const };
  });
}

export const setWater = (ctx: MemberContext, input: { onDate: DateString; glasses: number }) => upsertDay(ctx, input.onDate, { glasses: input.glasses });
export const setDayType = (ctx: MemberContext, input: { onDate: DateString; dayType: DayType }) => upsertDay(ctx, input.onDate, { dayType: input.dayType });

/** Portions to buy for the next few days of workout-day meals (swap foods left out). */
export async function memberShopping(ctx: MemberContext, days: 3 | 7) {
  return inMember(ctx, async (tx) => {
    const plan = await activePlan(tx, ctx.memberId);
    if (!plan) return { plan: null, days, from: today(ctx), groups: [] };
    const meals = plan.meals.map(mealView).filter((m) => m.dayType === "WORKOUT");
    return { plan: { id: plan.id, title: plan.title }, days, from: today(ctx), to: addDays(today(ctx), days - 1), groups: shoppingList(meals, days) };
  });
}

// ─────────────────────────────── Meal photos ───────────────────────────────

/** A photo of a logged meal: private to the member, their trainers and managers. */
export async function uploadMealPhoto(ctx: MemberContext, input: { mealId: string; onDate: DateString }, raw: Buffer) {
  assertMemberWritable(ctx);
  assertLogDate(input.onDate, today(ctx));
  const exists = await inMember(ctx, async (tx) => {
    await mealOfActivePlan(tx, ctx.memberId, input.mealId);
    return tx.dietMealLog.count({ where: { memberId: ctx.memberId, mealId: input.mealId, onDate: fromDateString(input.onDate) } });
  });
  if (!exists) throw new ValidationError("Tick the meal first, then add a photo.");
  const photo = await processPhoto(raw);
  const key = `${ctx.gym.id}/meal-photo/${randomUUID()}.jpg`;
  const storage = getStorage();
  await storage.put(key, photo.bytes);
  try {
    const old = await inMember(ctx, async (tx) => {
      const log = await tx.dietMealLog.findFirst({ where: { memberId: ctx.memberId, mealId: input.mealId, onDate: fromDateString(input.onDate) }, select: { id: true, photoKey: true } });
      if (!log) throw new ValidationError("Tick the meal first, then add a photo.");
      await tx.dietMealLog.update({ where: { id: log.id }, data: { photoKey: key, photoMime: photo.mimeType, photoBytes: photo.bytes.length }, select: { id: true } });
      return log.photoKey;
    });
    if (old) await storage.remove(old);
    return { ok: true as const };
  } catch (error) {
    await storage.remove(key);
    throw error;
  }
}

async function readPhoto(tx: Tx, where: object) {
  const log = await tx.dietMealLog.findFirst({ where: { ...where, photoKey: { not: null } }, select: { photoKey: true, photoMime: true } });
  return log?.photoKey ? { mimeType: log.photoMime!, bytes: await getStorage().get(log.photoKey) } : null;
}

export function readMealPhotoAsMember(ctx: MemberContext, input: { mealId: string; onDate: DateString }) {
  return inMember(ctx, (tx) => readPhoto(tx, { memberId: ctx.memberId, mealId: input.mealId, onDate: fromDateString(input.onDate) }));
}

/** Staff: RLS returns the log only to managers and the member's trainers. */
export function readMealPhotoAsStaff(ctx: TenantContext, memberId: string, input: { mealId: string; onDate: DateString }) {
  return inTenant(ctx, (tx) => readPhoto(tx, { memberId, mealId: input.mealId, onDate: fromDateString(input.onDate) }));
}

/** By meal log id (the phone's signed links). */
export function readMealPhotoByLogAsMember(ctx: MemberContext, logId: string) {
  return inMember(ctx, (tx) => readPhoto(tx, { id: logId, memberId: ctx.memberId }));
}

export function readMealPhotoByLogAsStaff(ctx: TenantContext, logId: string) {
  return inTenant(ctx, (tx) => readPhoto(tx, { id: logId }));
}
