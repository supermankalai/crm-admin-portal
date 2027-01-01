import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, localDate } from "@/domain/dates";
import { BUILTIN_FOODS } from "@/domain/diet";
import { dietPlanSchema, type DietPlanFormValues } from "@/lib/validation/diet";
import { appDb } from "@/server/db/client";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { getStorage } from "@/server/storage";
import { createFood, listFoods, setFoodArchived, updateFood } from "@/server/services/diet/foods";
import { logMeal, memberDiet, memberShopping, readMealPhotoAsMember, readMealPhotoAsStaff, setDayType, setWater, undoMealLog, uploadMealPhoto } from "@/server/services/diet/member";
import { createDietPlan, dietCheck, getDietPlan, giveDietPlan, listDietPlans, memberDietForStaff, setDietPlanStatus, updateDietPlan } from "@/server/services/diet/plans";
import { resolveMemberContext, type MemberContext } from "@/server/tenant/member";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Diet plans through the services: the food library, building and giving plans, and the member's day. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
let w: World;
let owner: TenantContext, desk: TenantContext, tara: TenantContext, tom: TenantContext, ownerB: TenantContext;
let alice: MemberContext;
const db = () => getOwnerDb();
const food: Record<string, string> = {};
const today = () => localDate(new Date(), TZ);

function planInput(over: Partial<DietPlanFormValues> = {}) {
  return dietPlanSchema.parse({
    title: "Fat loss veg",
    goal: "FAT_LOSS",
    foodType: "VEG",
    kcalTarget: 1800,
    proteinTargetG: 120,
    carbsTargetG: 200,
    fatTargetG: 55,
    hasRestDay: true,
    restKcalTarget: 1600,
    restCarbsTargetG: 160,
    waterMl: 3000,
    notes: "No sugar in tea",
    status: "ACTIVE",
    workoutMeals: [
      { name: "Breakfast", atMinute: 480, items: [{ foodId: food.idli, qtyTenths: 15, isSwap: false }, { foodId: food.sambar, qtyTenths: 10, isSwap: false }, { foodId: food.dosa, qtyTenths: 10, isSwap: true }] },
      { name: "Lunch", atMinute: 780, items: [{ foodId: food.brownrice, qtyTenths: 10, isSwap: false }, { foodId: food.dal, qtyTenths: 10, isSwap: false }] },
    ],
    restMeals: [{ name: "Breakfast", atMinute: 540, items: [{ foodId: food.poha, qtyTenths: 10, isSwap: false }] }],
    ...over,
  });
}

async function jpeg() {
  return sharp({ create: { width: 40, height: 30, channels: 3, background: "#f80" } }).jpeg().toBuffer();
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 100, maxStaff: 20 } });
  for (const g of [w.gymA, w.gymB]) {
    await db().gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ } });
    await db().gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  const staff = async (email: string) => {
    const u = await db().user.create({ data: { email, name: email.split("@")[0], passwordHash: "$argon2id$x" } });
    const s = await db().staffMember.create({ data: { gymId: w.gymA.id, userId: u.id, role: "TRAINER" } });
    return { u, s };
  };
  const t1 = await staff("tara@diet.test");
  const t2 = await staff("tom@diet.test");
  await db().trainerClient.create({ data: { gymId: w.gymA.id, trainerId: t1.s.id, memberId: w.memberA.id } });
  const aliceUser = await db().user.create({ data: { email: "alice@diet.test", name: "Alice", passwordHash: "$argon2id$x" } });
  await db().memberAccount.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, userId: aliceUser.id } });

  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  owner = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  desk = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  tara = (await resolveTenant(u(t1.u), "gym-a"))!;
  tom = (await resolveTenant(u(t2.u), "gym-a"))!;
  ownerB = (await resolveTenant(u(w.users.ownerB), "gym-b"))!;
  alice = (await resolveMemberContext(u(aliceUser), { slug: "gym-a" }))!;

  const lib = await listFoods(tara);
  for (const f of lib.foods) if (f.builtinKey) food[f.builtinKey] = f.id;
});

beforeEach(async () => {
  await db().dietMealLog.deleteMany({});
  await db().dietDayLog.deleteMany({});
  await db().dietPlan.deleteMany({});
});

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

describe("food library", () => {
  it("copies the built-in foods in once, with their values", async () => {
    const lib = await listFoods(tara);
    expect(lib.foods.filter((f) => f.builtinKey)).toHaveLength(BUILTIN_FOODS.length);
    const idli = lib.foods.find((f) => f.builtinKey === "idli")!;
    expect(idli).toMatchObject({ name: BUILTIN_FOODS.find((f) => f.key === "idli")!.name, photoId: null, archived: false });
    expect((await listFoods(owner)).foods).toHaveLength(BUILTIN_FOODS.length);
    expect(lib.countByCategory.BREAKFAST).toBeGreaterThan(0);
    // Gym B gets its own copy when it opens the library.
    expect((await listFoods(ownerB)).foods.every((f) => !Object.values(food).includes(f.id))).toBe(true);
  });

  it("adds, edits, filters and archives foods; names stay unique", async () => {
    const { foodId } = await createFood(tara, { name: "Ragi dosa", category: "BREAKFAST", foodType: "VEG", portion: "2 dosa", kcal: 220, protein: 60, carbs: 400, fat: 50 }, meta);
    await expect(createFood(tara, { name: "ragi DOSA", category: "BREAKFAST", foodType: "VEG", portion: "1", kcal: 1, protein: 0, carbs: 0, fat: 0 }, meta)).rejects.toBeInstanceOf(ValidationError);
    await updateFood(tara, foodId, { name: "Ragi dosa", category: "BREAKFAST", foodType: "VEG", portion: "2 dosa", kcal: 230, protein: 60, carbs: 400, fat: 50 }, meta);
    expect((await listFoods(tara, { q: "ragi d" })).foods).toEqual([expect.objectContaining({ id: foodId, kcal: 230 })]);
    expect((await listFoods(tara, { foodType: "NON_VEG" })).foods.every((f) => f.foodType === "NON_VEG")).toBe(true);
    await setFoodArchived(tara, foodId, true, meta);
    expect((await listFoods(tara)).foods.some((f) => f.id === foodId)).toBe(false);
    expect((await listFoods(tara, { archived: "1" })).foods.map((f) => f.id)).toContain(foodId);
    await setFoodArchived(tara, foodId, false, meta);
  });

  it("is for trainers and managers, not front desk", async () => {
    await expect(listFoods(desk)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("plans", () => {
  it("builds a template with workout and rest days and reads it back", async () => {
    const { planId } = await createDietPlan(tara, { memberId: null, plan: planInput({ status: "DRAFT" }) }, meta);
    const p = await getDietPlan(tara, planId);
    expect(p).toMatchObject({ title: "Fat loss veg", member: null, notes: "No sugar in tea", canEdit: true, hasRestDay: true, restKcalTarget: 1600 });
    expect(p.workoutMeals.map((m) => m.name)).toEqual(["Breakfast", "Lunch"]);
    expect(p.workoutMeals[0].items.map((i) => [i.food.builtinKey, i.qtyTenths, i.isSwap])).toEqual([["idli", 15, false], ["sambar", 10, false], ["dosa", 10, true]]);
    expect(p.restMeals).toHaveLength(1);
    // Tom can't see Tara's template; the owner can but Tom can't change it.
    await expect(getDietPlan(tom, planId)).rejects.toBeInstanceOf(NotFoundError);
    expect((await getDietPlan(owner, planId)).canEdit).toBe(true);
  });

  it("refuses foods from another gym and archived foods", async () => {
    const bFood = (await listFoods(ownerB)).foods[0].id;
    await expect(createDietPlan(tara, { memberId: null, plan: planInput({ workoutMeals: [{ name: "X", atMinute: null, items: [{ foodId: bFood, qtyTenths: 10, isSwap: false }] }] }) }, meta)).rejects.toBeInstanceOf(ValidationError);
    await setFoodArchived(owner, food.rasam, true, meta);
    await expect(createDietPlan(tara, { memberId: null, plan: planInput({ workoutMeals: [{ name: "X", atMinute: null, items: [{ foodId: food.rasam, qtyTenths: 10, isSwap: false }] }] }) }, meta)).rejects.toBeInstanceOf(ValidationError);
    await setFoodArchived(owner, food.rasam, false, meta);
  });

  it("gives a template to a client, archiving their previous plan", async () => {
    const { planId: tpl } = await createDietPlan(tara, { memberId: null, plan: planInput() }, meta);
    const first = await giveDietPlan(tara, tpl, { memberId: w.memberA.id, reviewOn: addDays(today(), 28) }, meta);
    expect(first.replaced).toBeNull();
    const second = await giveDietPlan(owner, tpl, { memberId: w.memberA.id, reviewOn: null }, meta);
    expect(second.replaced).toBe("Fat loss veg");
    const statuses = await db().dietPlan.findMany({ where: { memberId: w.memberA.id }, select: { id: true, status: true } });
    expect(statuses.find((s) => s.id === first.planId)?.status).toBe("ARCHIVED");
    expect(statuses.find((s) => s.id === second.planId)?.status).toBe("ACTIVE");
    // Only to your own clients.
    const mo = await db().member.create({ data: { gymId: w.gymA.id, memberNumber: 9, firstName: "Mo", lastName: "X", checkInCode: "MOXX000009" } });
    await expect(giveDietPlan(tara, tpl, { memberId: mo.id, reviewOn: null }, meta)).rejects.toBeInstanceOf(ForbiddenError);
    await db().member.delete({ where: { id: mo.id } });
  });

  it("edits keep meal logs for meals that stay; only the author or a manager edits", async () => {
    const { planId } = await createDietPlan(tara, { memberId: w.memberA.id, plan: planInput() }, meta);
    const breakfast = (await getDietPlan(tara, planId)).workoutMeals[0].id;
    await logMeal(alice, { mealId: breakfast, onDate: today(), status: "AS_PLANNED", swapFoodId: null });
    await updateDietPlan(tara, planId, planInput({ title: "Fat loss veg v2", workoutMeals: [{ id: breakfast, name: "Breakfast", atMinute: 450, items: [{ foodId: food.upma, qtyTenths: 10, isSwap: false }] }] }), meta);
    const p = await getDietPlan(tara, planId);
    expect(p.workoutMeals.map((m) => [m.id, m.atMinute])).toEqual([[breakfast, 450]]);
    expect(await db().dietMealLog.count({ where: { mealId: breakfast } })).toBe(1);
    await expect(updateDietPlan(tom, planId, planInput(), meta)).rejects.toThrow();
    await expect(setDietPlanStatus(tom, planId, "ARCHIVED", meta)).rejects.toThrow();
  });

  it("removing a meal keeps the others' ticks and photos in place and deletes the removed meal's photo", async () => {
    const three = planInput({
      workoutMeals: [
        { name: "Breakfast", atMinute: 480, items: [{ foodId: food.idli, qtyTenths: 10, isSwap: false }] },
        { name: "Lunch", atMinute: 780, items: [{ foodId: food.dal, qtyTenths: 10, isSwap: false }] },
        { name: "Dinner", atMinute: 1230, items: [{ foodId: food.chapati, qtyTenths: 20, isSwap: false }] },
      ],
    });
    const { planId } = await createDietPlan(tara, { memberId: w.memberA.id, plan: three }, meta);
    const [b, l, d] = (await getDietPlan(tara, planId)).workoutMeals.map((m) => m.id);
    for (const mealId of [b, l, d]) await logMeal(alice, { mealId, onDate: today(), status: mealId === l ? "SKIPPED" : "AS_PLANNED", swapFoodId: null });
    await uploadMealPhoto(alice, { mealId: b, onDate: today() }, await jpeg());
    await uploadMealPhoto(alice, { mealId: d, onDate: today() }, await jpeg());
    const breakfastPhoto = (await db().dietMealLog.findFirstOrThrow({ where: { mealId: b } })).photoKey!;

    // The builder sends each kept meal's id; Breakfast is removed.
    const current = await getDietPlan(tara, planId);
    const kept = current.workoutMeals.slice(1).map((m) => ({ id: m.id, name: m.name, atMinute: m.atMinute, items: m.items.map((i) => ({ foodId: i.food.id, qtyTenths: i.qtyTenths, isSwap: i.isSwap })) }));
    await updateDietPlan(tara, planId, planInput({ workoutMeals: kept }), meta);

    const after = await getDietPlan(tara, planId);
    expect(after.workoutMeals.map((m) => [m.id, m.name])).toEqual([[l, "Lunch"], [d, "Dinner"]]);
    const day = await memberDiet(alice);
    if (!day.plan) throw new Error("no plan");
    expect(day.meals.map((m) => [m.name, m.log?.status, m.log?.hasPhoto])).toEqual([["Lunch", "SKIPPED", false], ["Dinner", "AS_PLANNED", true]]);
    await expect(getStorage().get(breakfastPhoto)).rejects.toThrow();

    // Turning the rest day off removes the rest-day meals the same way.
    await updateDietPlan(tara, planId, planInput({ workoutMeals: kept, hasRestDay: false }), meta);
    expect((await getDietPlan(tara, planId)).restMeals).toEqual([]);
    await undoMealLog(alice, { mealId: d, onDate: today() });
  });

  it("lists plans by kind for managers and trainers", async () => {
    await createDietPlan(tara, { memberId: null, plan: planInput({ title: "Template A" }) }, meta);
    await createDietPlan(tara, { memberId: w.memberA.id, plan: planInput({ title: "Alice plan" }) }, meta);
    expect((await listDietPlans(owner, { kind: "templates" })).plans.map((p) => p.title)).toEqual(["Template A"]);
    expect((await listDietPlans(tara, { kind: "members" })).plans.map((p) => [p.title, p.member?.name])).toEqual([["Alice plan", "Alice Anand"]]);
    expect((await listDietPlans(tara, { q: "alice" })).plans).toHaveLength(1);
  });
});

describe("the member's day", () => {
  it("shows today's meals, ticks, swaps, water, and totals", async () => {
    const { planId } = await createDietPlan(tara, { memberId: w.memberA.id, plan: planInput() }, meta);
    let day = await memberDiet(alice);
    if (!day.plan) throw new Error("no plan");
    expect(day).toMatchObject({ dayType: "WORKOUT", targets: { kcal: 1800, protein: 120 }, water: { glasses: 0, goal: 12 }, week: { pct: null } });
    expect(day.plan).toMatchObject({ id: planId, trainer: "tara", notes: "No sugar in tea" });
    const [breakfast, lunch] = day.meals;
    expect(day.eaten.kcal).toBe(0);

    await logMeal(alice, { mealId: breakfast.id, onDate: today(), status: "SWAPPED", swapFoodId: food.dosa });
    await logMeal(alice, { mealId: lunch.id, onDate: today(), status: "AS_PLANNED", swapFoodId: null });
    await setWater(alice, { onDate: today(), glasses: 5 });
    day = await memberDiet(alice);
    if (!day.plan) throw new Error("no plan");
    expect(day.meals.map((m) => m.log?.status)).toEqual(["SWAPPED", "AS_PLANNED"]);
    const dosa = BUILTIN_FOODS.find((f) => f.key === "dosa")!;
    const rice = BUILTIN_FOODS.find((f) => f.key === "brownrice")!;
    const dal = BUILTIN_FOODS.find((f) => f.key === "dal")!;
    expect(day.eaten.kcal).toBe(dosa.kcal + rice.kcal + dal.kcal);
    expect(day.water.glasses).toBe(5);
    expect(day.week).toMatchObject({ followed: 2, counted: 2, pct: 100 });

    // A swap the trainer didn't allow, a future day, and logging for a meal that isn't theirs.
    await expect(logMeal(alice, { mealId: breakfast.id, onDate: today(), status: "SWAPPED", swapFoodId: food.paneer })).rejects.toBeInstanceOf(ValidationError);
    await expect(logMeal(alice, { mealId: breakfast.id, onDate: addDays(today(), 1), status: "AS_PLANNED", swapFoodId: null })).rejects.toBeInstanceOf(ValidationError);
    await logMeal(alice, { mealId: lunch.id, onDate: addDays(today(), -1), status: "AS_PLANNED", swapFoodId: null });
    await expect(logMeal(alice, { mealId: lunch.id, onDate: addDays(today(), -8), status: "AS_PLANNED", swapFoodId: null })).rejects.toBeInstanceOf(ValidationError);
    await undoMealLog(alice, { mealId: lunch.id, onDate: addDays(today(), -1) });
    const { planId: tpl } = await createDietPlan(tara, { memberId: null, plan: planInput() }, meta);
    const tplMeal = (await getDietPlan(tara, tpl)).workoutMeals[0].id;
    await expect(logMeal(alice, { mealId: tplMeal, onDate: today(), status: "AS_PLANNED", swapFoodId: null })).rejects.toBeInstanceOf(NotFoundError);

    await undoMealLog(alice, { mealId: lunch.id, onDate: today() });
    day = await memberDiet(alice);
    if (!day.plan) throw new Error("no plan");
    expect(day.meals[1].log).toBeNull();
  });

  it("switches to rest-day meals and targets", async () => {
    await createDietPlan(tara, { memberId: w.memberA.id, plan: planInput() }, meta);
    await setDayType(alice, { onDate: today(), dayType: "REST" });
    const day = await memberDiet(alice);
    if (!day.plan) throw new Error("no plan");
    expect(day).toMatchObject({ dayType: "REST", targets: { kcal: 1600, carbs: 160 } });
    expect(day.meals.map((m) => m.name)).toEqual(["Breakfast"]);
    expect(day.meals[0].items[0].food.builtinKey).toBe("poha");
  });

  it("has nothing without a plan, and a shopping list with one", async () => {
    expect(await memberDiet(alice)).toEqual({ plan: null });
    await createDietPlan(tara, { memberId: w.memberA.id, plan: planInput() }, meta);
    const list = await memberShopping(alice, 3);
    const rows = list.groups.flatMap((g) => g.rows.map((r) => [r.food.builtinKey, r.tenths]));
    expect(rows).toEqual(expect.arrayContaining([["idli", 45], ["sambar", 30], ["brownrice", 30], ["dal", 30]]));
    expect(rows.some(([k]) => k === "dosa")).toBe(false);
  });

  it("keeps meal photos private to the member, their trainer and managers", async () => {
    await createDietPlan(tara, { memberId: w.memberA.id, plan: planInput() }, meta);
    const day = await memberDiet(alice);
    if (!day.plan) throw new Error("no plan");
    const at = { mealId: day.meals[0].id, onDate: today() };
    await expect(uploadMealPhoto(alice, at, await jpeg())).rejects.toBeInstanceOf(ValidationError);
    await logMeal(alice, { ...at, status: "AS_PLANNED", swapFoodId: null });
    await uploadMealPhoto(alice, at, await jpeg());
    expect((await readMealPhotoAsMember(alice, at))?.mimeType).toBe("image/jpeg");
    expect(await readMealPhotoAsStaff(tara, w.memberA.id, at)).not.toBeNull();
    expect(await readMealPhotoAsStaff(owner, w.memberA.id, at)).not.toBeNull();
    expect(await readMealPhotoAsStaff(tom, w.memberA.id, at)).toBeNull();
    expect((await memberDiet(alice)).meals![0].log?.hasPhoto).toBe(true);
    await undoMealLog(alice, at);
  });
});

describe("for staff", () => {
  it("shows a client's week on the member page and in Diet check", async () => {
    await createDietPlan(tara, { memberId: w.memberA.id, plan: planInput() }, meta);
    const day = await memberDiet(alice);
    if (!day.plan) throw new Error("no plan");
    await logMeal(alice, { mealId: day.meals[0].id, onDate: today(), status: "SKIPPED", swapFoodId: null });

    const view = await memberDietForStaff(tara, w.memberA.id);
    expect(view.active?.title).toBe("Fat loss veg");
    expect(view.week?.grid).toMatchObject({ counted: 1, followed: 0, pct: 0 });
    await expect(memberDietForStaff(tom, w.memberA.id)).rejects.toBeInstanceOf(ForbiddenError);

    const check = await dietCheck(tara);
    expect(check.rows).toEqual([expect.objectContaining({ memberId: w.memberA.id, name: "Alice Anand", pct: 0 })]);
    expect(check.needHelp).toBe(1);
    expect((await dietCheck(tom)).rows).toEqual([]);
    expect((await dietCheck(owner)).rows).toHaveLength(1);
  });
});
