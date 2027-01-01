import "server-only";
import { createId } from "@paralleldrive/cuid2";
import { addDays, fromDateString, localDate, toDateString, type DateString } from "@/domain/dates";
import { weekDates, weekGrid, type DayType, type DietGoal, type FoodType, type MealLogStatus } from "@/domain/diet";
import type { DietPlanInput } from "@/lib/validation/diet";
import { recordAudit } from "@/server/audit/tenant-audit";
import { encryptOptional, tryDecrypt } from "@/server/crypto";
import type { Tx } from "@/server/db/context";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { getStorage } from "@/server/storage";
import { assertWritable, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { assertCanCoach, coach, fullName, type Coach } from "../fitness/common";
import { FOOD_SELECT, foodView, type FoodView } from "./foods";

/**
 * Diet plans: written by a trainer as a template or for a client. Giving a plan to a member copies
 * it and archives the member's previous active diet plan (one active plan per member). Who sees
 * and edits what is enforced by RLS (diet_plans migration); these functions give clear errors first.
 */

type PlanStatus = "DRAFT" | "ACTIVE" | "ARCHIVED";

const notesCrypto = (gymId: string, planId: string) => ({ gymId, model: "DietPlan", field: "notes", recordId: planId });

export const MEALS_SELECT = {
  orderBy: [{ dayType: "asc" as const }, { position: "asc" as const }],
  select: {
    id: true,
    dayType: true,
    position: true,
    name: true,
    atMinute: true,
    items: { orderBy: { position: "asc" as const }, select: { qtyTenths: true, isSwap: true, food: { select: FOOD_SELECT } } },
  },
};

const PLAN_SELECT = {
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
  status: true,
  trainerId: true,
  createdAt: true,
  updatedAt: true,
  trainer: { select: { user: { select: { name: true } } } },
  member: { select: { id: true, firstName: true, lastName: true } },
  meals: MEALS_SELECT,
};

export type MealView = {
  id: string;
  dayType: DayType;
  name: string;
  atMinute: number | null;
  items: { qtyTenths: number; isSwap: boolean; food: FoodView }[];
};

export function mealView(m: { id: string; dayType: DayType; name: string; atMinute: number | null; items: { qtyTenths: number; isSwap: boolean; food: Parameters<typeof foodView>[0] }[] }): MealView {
  return { id: m.id, dayType: m.dayType, name: m.name, atMinute: m.atMinute, items: m.items.map((i) => ({ qtyTenths: i.qtyTenths, isSwap: i.isSwap, food: foodView(i.food) })) };
}

type PlanRowDb = {
  id: string;
  title: string;
  goal: DietGoal;
  foodType: FoodType;
  kcalTarget: number;
  proteinTargetG: number;
  status: PlanStatus;
  trainerId: string;
  createdAt: Date;
  updatedAt: Date;
  trainer: { user: { name: string } };
  member: { id: string; firstName: string; lastName: string } | null;
};

function planRow(p: PlanRowDb) {
  return {
    id: p.id,
    title: p.title,
    goal: p.goal,
    foodType: p.foodType,
    kcalTarget: p.kcalTarget,
    proteinTargetG: p.proteinTargetG,
    status: p.status,
    member: p.member ? { id: p.member.id, name: fullName(p.member) } : null,
    trainer: p.trainer.user.name,
    trainerId: p.trainerId,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}
export type DietPlanRow = ReturnType<typeof planRow>;

// ─────────────────────────────── Reading ───────────────────────────────

/** Managers and owners see every plan (RLS); trainers see theirs and their clients'. */
export async function listDietPlans(ctx: TenantContext, filters: { status?: PlanStatus; trainerId?: string; kind?: "templates" | "members"; q?: string } = {}) {
  coach(ctx);
  return inTenant(ctx, async (tx) => {
    const rows = await tx.dietPlan.findMany({
      where: {
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.trainerId ? { trainerId: filters.trainerId } : {}),
        ...(filters.kind === "templates" ? { memberId: null } : filters.kind === "members" ? { memberId: { not: null } } : {}),
        ...(filters.q
          ? { OR: [{ title: { contains: filters.q, mode: "insensitive" as const } }, { member: { OR: [{ firstName: { contains: filters.q, mode: "insensitive" as const } }, { lastName: { contains: filters.q, mode: "insensitive" as const } }] } }] }
          : {}),
      },
      orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
      take: 300,
      select: { id: true, title: true, goal: true, foodType: true, kcalTarget: true, proteinTargetG: true, status: true, trainerId: true, createdAt: true, updatedAt: true, trainer: { select: { user: { select: { name: true } } } }, member: { select: { id: true, firstName: true, lastName: true } } },
    });
    const trainers = await tx.staffMember.findMany({ where: { status: "ACTIVE", role: { in: ["TRAINER", "MANAGER", "OWNER"] } }, select: { id: true, user: { select: { name: true } } } });
    return {
      plans: rows.map(planRow),
      trainers: trainers.map((t) => ({ id: t.id, name: t.user.name })).sort((a, b) => a.name.localeCompare(b.name)),
    };
  });
}

async function loadPlan(tx: Tx, planId: string) {
  const p = await tx.dietPlan.findFirst({ where: { id: planId }, select: PLAN_SELECT });
  if (!p) throw new NotFoundError("Diet plan not found.");
  return p;
}

function planView(p: Awaited<ReturnType<typeof loadPlan>>, gymId: string, c: Coach | null) {
  const meals = p.meals.map(mealView);
  return {
    ...planRow(p),
    carbsTargetG: p.carbsTargetG,
    fatTargetG: p.fatTargetG,
    hasRestDay: p.hasRestDay,
    restKcalTarget: p.restKcalTarget,
    restCarbsTargetG: p.restCarbsTargetG,
    waterMl: p.waterMl,
    notes: tryDecrypt(p.notesEnc, notesCrypto(gymId, p.id)),
    reviewOn: p.reviewOn ? toDateString(p.reviewOn) : null,
    canEdit: c ? c.isManager || p.trainerId === c.staffId : false,
    workoutMeals: meals.filter((m) => m.dayType === "WORKOUT"),
    restMeals: meals.filter((m) => m.dayType === "REST"),
  };
}
export type DietPlanView = ReturnType<typeof planView>;

export async function getDietPlan(ctx: TenantContext, planId: string) {
  const c = coach(ctx);
  return inTenant(ctx, async (tx) => planView(await loadPlan(tx, planId), ctx.gym.id, c));
}

// ─────────────────────────────── Writing ───────────────────────────────

/** Every food must be this gym's and not archived, unless the plan already used it. */
async function assertFoods(tx: Tx, input: DietPlanInput, alreadyUsed: Set<string> = new Set()) {
  const ids = [...new Set([...input.workoutMeals, ...input.restMeals].flatMap((m) => m.items.map((i) => i.foodId)))];
  const found = await tx.dietFood.findMany({ where: { id: { in: ids } }, select: { id: true, archivedAt: true } });
  const ok = new Set(found.filter((f) => !f.archivedAt || alreadyUsed.has(f.id)).map((f) => f.id));
  if (ids.some((id) => !ok.has(id))) throw new ValidationError("One of the foods isn't in your food library any more. Pick another.");
}

/**
 * Writes a plan's meals. Meals are matched by id (the builder sends each kept meal's id), so a
 * member's ticks and photos stay with the meal they belong to. Removed meals are deleted with
 * their logs; their photo keys are returned so the caller removes the files after commit.
 */
async function writeMeals(tx: Tx, gymId: string, planId: string, input: DietPlanInput, existing: { id: string; dayType: DayType; position: number }[] = []): Promise<string[]> {
  const removedPhotos: string[] = [];
  for (const dayType of ["WORKOUT", "REST"] as const) {
    const meals = dayType === "WORKOUT" ? input.workoutMeals : input.restMeals;
    const old = new Map(existing.filter((m) => m.dayType === dayType).map((m) => [m.id, m.position]));
    const seen = new Set<string>();
    const kept = meals.flatMap((m, position) => (m.id && old.has(m.id) && !seen.has(m.id) && seen.add(m.id) ? [{ id: m.id, from: old.get(m.id)!, to: position }] : []));
    // The builder adds and removes meals but never reorders them.
    if (kept.some((k, i) => i > 0 && k.from < kept[i - 1].from)) throw new ValidationError("Meals can't be reordered. Remove a meal and add it again instead.");
    const keptIds = new Set(kept.map((k) => k.id));
    const removed = [...old.keys()].filter((id) => !keptIds.has(id));
    if (removed.length) {
      const photos = await tx.dietMealLog.findMany({ where: { mealId: { in: removed }, photoKey: { not: null } }, select: { photoKey: true } });
      removedPhotos.push(...photos.map((p) => p.photoKey!));
      await tx.dietMeal.deleteMany({ where: { id: { in: removed } } });
    }
    // Positions are unique per day. With the order kept, meals moving down can go first to last
    // and meals moving up last to first without ever landing on a taken position.
    for (const k of kept.filter((k) => k.to < k.from)) await tx.dietMeal.update({ where: { id: k.id }, data: { position: k.to }, select: { id: true } });
    for (const k of kept.filter((k) => k.to > k.from).reverse()) await tx.dietMeal.update({ where: { id: k.id }, data: { position: k.to }, select: { id: true } });
    for (const [position, m] of meals.entries()) {
      let mealId = m.id && kept.some((k) => k.id === m.id && k.to === position) ? m.id : null;
      if (mealId) {
        await tx.dietMeal.update({ where: { id: mealId }, data: { name: m.name, atMinute: m.atMinute }, select: { id: true } });
        await tx.dietMealItem.deleteMany({ where: { mealId } });
      } else {
        mealId = createId();
        await tx.dietMeal.create({ data: { id: mealId, gymId, planId, dayType, position, name: m.name, atMinute: m.atMinute }, select: { id: true } });
      }
      await tx.dietMealItem.createMany({ data: m.items.map((it, i) => ({ gymId, mealId, position: i, foodId: it.foodId, qtyTenths: it.qtyTenths, isSwap: it.isSwap })) });
    }
  }
  return removedPhotos;
}

const planFields = (input: DietPlanInput, gymId: string, planId: string) => ({
  title: input.title,
  goal: input.goal,
  foodType: input.foodType,
  kcalTarget: input.kcalTarget,
  proteinTargetG: input.proteinTargetG,
  carbsTargetG: input.carbsTargetG,
  fatTargetG: input.fatTargetG,
  hasRestDay: input.hasRestDay,
  restKcalTarget: input.restKcalTarget,
  restCarbsTargetG: input.restCarbsTargetG,
  waterMl: input.waterMl,
  notesEnc: encryptOptional(input.notes, notesCrypto(gymId, planId)),
  status: input.status,
});

/** Archive the member's current active plan (if any); returns its title. */
async function archiveActive(tx: Tx, memberId: string, exceptId?: string) {
  const current = await tx.dietPlan.findFirst({ where: { memberId, status: "ACTIVE", ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true, title: true } });
  if (!current) return null;
  await tx.dietPlan.update({ where: { id: current.id }, data: { status: "ARCHIVED" }, select: { id: true } });
  return current.title;
}

async function insertPlan(tx: Tx, c: Coach, memberId: string | null, input: DietPlanInput, reviewOn: DateString | null = null) {
  const id = createId();
  const gymId = c.ctx.gym.id;
  await tx.dietPlan.create({ data: { id, gymId, trainerId: c.staffId, memberId, reviewOn: reviewOn ? fromDateString(reviewOn) : null, ...planFields(input, gymId, id) }, select: { id: true } });
  await writeMeals(tx, gymId, id, input);
  return id;
}

export async function createDietPlan(ctx: TenantContext, input: { memberId: string | null; plan: DietPlanInput }, meta: RequestMeta) {
  const c = coach(ctx);
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    if (input.memberId) await assertCanCoach(tx, c, input.memberId);
    await assertFoods(tx, input.plan);
    const replaced = input.memberId && input.plan.status === "ACTIVE" ? await archiveActive(tx, input.memberId) : null;
    const planId = await insertPlan(tx, c, input.memberId, input.plan);
    await recordAudit(tx, ctx, { action: "diet_plan.create", entityType: "DietPlan", entityId: planId, changes: { memberId: input.memberId, status: input.plan.status, meals: input.plan.workoutMeals.length + input.plan.restMeals.length } }, meta);
    return { planId, replaced };
  });
}

function assertAuthor(c: Coach, plan: { trainerId: string }) {
  if (!c.isManager && plan.trainerId !== c.staffId) throw new ForbiddenError("Only the trainer who wrote this plan can change it.");
}

export async function updateDietPlan(ctx: TenantContext, planId: string, input: DietPlanInput, meta: RequestMeta) {
  const c = coach(ctx);
  assertWritable(ctx);
  const { result, removedPhotos } = await inTenant(ctx, async (tx) => {
    const plan = await tx.dietPlan.findFirst({
      where: { id: planId },
      select: { id: true, trainerId: true, memberId: true, status: true, meals: { select: { id: true, dayType: true, position: true, items: { select: { foodId: true } } } } },
    });
    if (!plan) throw new NotFoundError("Diet plan not found.");
    assertAuthor(c, plan);
    await assertFoods(tx, input, new Set(plan.meals.flatMap((m) => m.items.map((i) => i.foodId))));
    const replaced = plan.memberId && input.status === "ACTIVE" && plan.status !== "ACTIVE" ? await archiveActive(tx, plan.memberId, planId) : null;
    await tx.dietPlan.update({ where: { id: planId }, data: planFields(input, ctx.gym.id, planId), select: { id: true } });
    const removedPhotos = await writeMeals(tx, ctx.gym.id, planId, input, plan.meals);
    await recordAudit(tx, ctx, { action: "diet_plan.update", entityType: "DietPlan", entityId: planId, changes: { status: input.status, meals: input.workoutMeals.length + input.restMeals.length } }, meta);
    return { result: { planId, replaced }, removedPhotos };
  });
  // Meal photos of removed meals: their log rows are gone, so nothing else would ever delete them.
  const storage = getStorage();
  for (const key of removedPhotos) await storage.remove(key).catch(() => undefined);
  return result;
}

/** Copy a plan (usually a template) to a client as their active plan, written by me. */
export async function giveDietPlan(ctx: TenantContext, planId: string, input: { memberId: string; reviewOn: DateString | null }, meta: RequestMeta) {
  const c = coach(ctx);
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    await assertCanCoach(tx, c, input.memberId);
    const src = planView(await loadPlan(tx, planId), ctx.gym.id, null);
    const items = (meals: MealView[]) =>
      meals.map((m) => ({ name: m.name, atMinute: m.atMinute, items: m.items.map((i) => ({ foodId: i.food.id, qtyTenths: i.qtyTenths, isSwap: i.isSwap })) }));
    const plan: DietPlanInput = {
      title: src.title,
      goal: src.goal,
      foodType: src.foodType,
      kcalTarget: src.kcalTarget,
      proteinTargetG: src.proteinTargetG,
      carbsTargetG: src.carbsTargetG,
      fatTargetG: src.fatTargetG,
      hasRestDay: src.hasRestDay,
      restKcalTarget: src.restKcalTarget,
      restCarbsTargetG: src.restCarbsTargetG,
      waterMl: src.waterMl,
      notes: src.notes,
      status: "ACTIVE",
      workoutMeals: items(src.workoutMeals),
      restMeals: items(src.restMeals),
    };
    const replaced = await archiveActive(tx, input.memberId);
    const newId = await insertPlan(tx, c, input.memberId, plan, input.reviewOn);
    await recordAudit(tx, ctx, { action: "diet_plan.give", entityType: "DietPlan", entityId: newId, changes: { from: planId, memberId: input.memberId, replaced: replaced !== null } }, meta);
    return { planId: newId, replaced };
  });
}

export async function setDietPlanStatus(ctx: TenantContext, planId: string, status: PlanStatus, meta: RequestMeta) {
  const c = coach(ctx);
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    const plan = await tx.dietPlan.findFirst({ where: { id: planId }, select: { id: true, trainerId: true, memberId: true, status: true } });
    if (!plan) throw new NotFoundError("Diet plan not found.");
    assertAuthor(c, plan);
    const replaced = plan.memberId && status === "ACTIVE" && plan.status !== "ACTIVE" ? await archiveActive(tx, plan.memberId, planId) : null;
    await tx.dietPlan.update({ where: { id: planId }, data: { status }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "diet_plan.status", entityType: "DietPlan", entityId: planId, changes: { status } }, meta);
    return { status, replaced };
  });
}

// ─────────────────────────────── How well it's followed ───────────────────────────────

type PlanForWeek = { id: string; hasRestDay: boolean; createdAt: Date; meals: { id: string; name: string; dayType: DayType }[] };

/** One member's week: the meal grid, water per day, and followed %. */
export async function weekFor(tx: Tx, memberId: string, plan: PlanForWeek, today: DateString, timeZone: string) {
  const dates = weekDates(today);
  const from = localDate(plan.createdAt, timeZone);
  const [logs, days] = await Promise.all([
    tx.dietMealLog.findMany({ where: { memberId, mealId: { in: plan.meals.map((m) => m.id) }, onDate: { gte: fromDateString(dates[0]), lte: fromDateString(dates[6]) } }, select: { mealId: true, onDate: true, status: true } }),
    tx.dietDayLog.findMany({ where: { memberId, onDate: { gte: fromDateString(dates[0]), lte: fromDateString(dates[6]) } }, select: { onDate: true, dayType: true, glasses: true } }),
  ]);
  const dayTypes: Record<DateString, DayType> = {};
  const water: Record<DateString, number> = {};
  for (const d of days) {
    dayTypes[toDateString(d.onDate)] = d.dayType;
    water[toDateString(d.onDate)] = d.glasses;
  }
  const logMap: Record<string, MealLogStatus> = {};
  for (const l of logs) logMap[`${l.mealId}|${toDateString(l.onDate)}`] = l.status;
  const grid = weekGrid({
    dates,
    today,
    from: from > dates[0] ? from : undefined,
    workoutMeals: plan.meals.filter((m) => m.dayType === "WORKOUT"),
    restMeals: plan.meals.filter((m) => m.dayType === "REST"),
    hasRestDay: plan.hasRestDay,
    dayTypes,
    logs: logMap,
  });
  return { dates, today, grid, dayTypes, water };
}

/** The member page's Diet tab: their active plan, this week, and earlier plans. */
export async function memberDietForStaff(ctx: TenantContext, memberId: string) {
  const c = coach(ctx);
  return inTenant(ctx, async (tx) => {
    await assertCanCoach(tx, c, memberId);
    const active = await tx.dietPlan.findFirst({ where: { memberId, status: "ACTIVE" }, select: PLAN_SELECT });
    const today = localDate(new Date(), ctx.gym.timezone);
    const week = active ? await weekFor(tx, memberId, { ...active, meals: active.meals }, today, ctx.gym.timezone) : null;
    const earlier = await tx.dietPlan.findMany({
      where: { memberId, status: { not: "ACTIVE" } },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: { id: true, title: true, goal: true, foodType: true, kcalTarget: true, proteinTargetG: true, status: true, trainerId: true, createdAt: true, updatedAt: true, trainer: { select: { user: { select: { name: true } } } }, member: { select: { id: true, firstName: true, lastName: true } } },
    });
    // Meal photos from the last two weeks (RLS: managers and the member's trainers).
    const photos = active
      ? await tx.dietMealLog.findMany({
          where: { memberId, photoKey: { not: null }, onDate: { gte: fromDateString(addDays(today, -13)) } },
          orderBy: [{ onDate: "desc" }, { updatedAt: "desc" }],
          take: 12,
          select: { mealId: true, onDate: true, status: true, meal: { select: { name: true } }, swapFood: { select: { name: true } } },
        })
      : [];
    return {
      active: active ? planView(active, ctx.gym.id, c) : null,
      week,
      photos: photos.map((p) => ({ mealId: p.mealId, onDate: toDateString(p.onDate), meal: p.meal.name, status: p.status, swapFood: p.swapFood?.name ?? null })),
      earlier: earlier.map(planRow),
    };
  });
}

/**
 * Diet check: members on an active diet plan this week, least followed first. Trainers see their
 * own clients; managers and owners everyone.
 */
export async function dietCheck(ctx: TenantContext) {
  const c = coach(ctx);
  return inTenant(ctx, async (tx) => {
    const plans = await tx.dietPlan.findMany({
      where: { status: "ACTIVE", memberId: { not: null }, member: { deletedAt: null, ...(c.isManager ? {} : { trainers: { some: { trainerId: c.staffId } } }) } },
      select: { id: true, title: true, hasRestDay: true, createdAt: true, memberId: true, member: { select: { firstName: true, lastName: true } }, meals: { select: { id: true, name: true, dayType: true } } },
      take: 300,
    });
    const today = localDate(new Date(), ctx.gym.timezone);
    const rows = [];
    for (const p of plans) {
      const w = await weekFor(tx, p.memberId!, p, today, ctx.gym.timezone);
      const lastLog = await tx.dietMealLog.findFirst({ where: { memberId: p.memberId! }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } });
      rows.push({
        memberId: p.memberId!,
        name: fullName(p.member!),
        planId: p.id,
        planTitle: p.title,
        pct: w.grid.pct,
        followed: w.grid.followed,
        counted: w.grid.counted,
        mostMissed: w.grid.mostMissed,
        lastLoggedAt: lastLog?.updatedAt.toISOString() ?? null,
      });
    }
    // Not yet due (null) at the end; otherwise lowest first.
    rows.sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101) || a.name.localeCompare(b.name));
    return { weekStart: weekDates(today)[0], weekEnd: addDays(weekDates(today)[0], 6), rows, needHelp: rows.filter((r) => r.pct !== null && r.pct < 50).length };
  });
}

/** The member a new plan is being written for (checks the trainer may coach them). */
export async function dietMemberName(ctx: TenantContext, memberId: string) {
  const c = coach(ctx);
  return inTenant(ctx, async (tx) => {
    await assertCanCoach(tx, c, memberId);
    const m = await tx.member.findFirstOrThrow({ where: { id: memberId }, select: { firstName: true, lastName: true } });
    return fullName(m);
  });
}
