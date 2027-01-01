import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTwoGyms, type World } from "../support/fixtures";
import { asApp, disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/**
 * Diet plans at the database: who can read and write plans, meals, foods and logs. Plans follow
 * workout plans: managers see all, a trainer sees plans they wrote and their clients' plans, front
 * desk sees none; the member sees only their own active plan and logs only its meals.
 */

let w: World;
const db = () => getOwnerDb();
const ids = { tara: "", taraUser: "", tom: "", tomUser: "", aliceUser: "", mo: "", food: "", food2: "", foodB: "" };

const as = {
  owner: () => ({ userId: w.users.ownerA.id, gymId: w.gymA.id }),
  desk: () => ({ userId: w.users.deskA.id, gymId: w.gymA.id }),
  tara: () => ({ userId: ids.taraUser, gymId: w.gymA.id }),
  tom: () => ({ userId: ids.tomUser, gymId: w.gymA.id }),
  alice: () => ({ userId: ids.aliceUser, gymId: w.gymA.id, memberId: w.memberA.id }),
};

async function fails(p: Promise<unknown>) {
  try {
    await p;
    return "";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** A plan with one workout-day meal holding one food, written with the owner client. */
async function makePlan(opts: { memberId?: string | null; status?: "DRAFT" | "ACTIVE" | "ARCHIVED"; trainerId?: string } = {}) {
  const planId = createId();
  const mealId = createId();
  await db().dietPlan.create({
    data: {
      id: planId,
      gymId: w.gymA.id,
      trainerId: opts.trainerId ?? ids.tara,
      memberId: opts.memberId ?? null,
      title: "Fat loss veg",
      goal: "FAT_LOSS",
      foodType: "VEG",
      kcalTarget: 1800,
      proteinTargetG: 120,
      carbsTargetG: 200,
      fatTargetG: 55,
      status: opts.status ?? "DRAFT",
    },
  });
  await db().dietMeal.create({ data: { id: mealId, gymId: w.gymA.id, planId, dayType: "WORKOUT", position: 0, name: "Breakfast", atMinute: 480 } });
  await db().dietMealItem.create({ data: { gymId: w.gymA.id, mealId, foodId: ids.food, position: 0, qtyTenths: 10 } });
  return { planId, mealId };
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const trainer = async (email: string) => {
    const u = await db().user.create({ data: { email, name: email.split("@")[0], passwordHash: "$argon2id$x" } });
    const s = await db().staffMember.create({ data: { gymId: w.gymA.id, userId: u.id, role: "TRAINER" } });
    return { u: u.id, s: s.id };
  };
  const t1 = await trainer("tara@diet.test");
  const t2 = await trainer("tom@diet.test");
  Object.assign(ids, { tara: t1.s, taraUser: t1.u, tom: t2.s, tomUser: t2.u });
  ids.aliceUser = (await db().user.create({ data: { email: "alice.app@diet.test", name: "Alice", passwordHash: "$argon2id$x" } })).id;
  await db().memberAccount.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, userId: ids.aliceUser } });
  ids.mo = (await db().member.create({ data: { gymId: w.gymA.id, memberNumber: 2, firstName: "Mo", lastName: "Other", checkInCode: "MOMO000002" } })).id;
  // Tara trains Alice; nobody trains Mo.
  await db().trainerClient.create({ data: { gymId: w.gymA.id, trainerId: ids.tara, memberId: w.memberA.id } });
  const food = (gymId: string, name: string) =>
    db().dietFood.create({ data: { gymId, name, category: "BREAKFAST", foodType: "VEG", portion: "2 idli", kcal: 150, proteinDg: 50, carbsDg: 300, fatDg: 10 } });
  ids.food = (await food(w.gymA.id, "Idli")).id;
  ids.food2 = (await food(w.gymA.id, "Dosa")).id;
  ids.foodB = (await food(w.gymB.id, "Idli")).id;
});

beforeEach(async () => {
  await db().dietMealLog.deleteMany({});
  await db().dietDayLog.deleteMany({});
  await db().dietPlan.deleteMany({});
});

afterAll(async () => {
  await disconnectAll();
});

describe("diet plans", () => {
  it("a trainer writes plans for their own clients and templates, never for someone else's member", async () => {
    const base = { gymId: w.gymA.id, trainerId: ids.tara, title: "T", goal: "GENERAL" as const, foodType: "VEG" as const, kcalTarget: 2000, proteinTargetG: 100, carbsTargetG: 250, fatTargetG: 60 };
    await asApp(as.tara(), (tx) => tx.dietPlan.create({ data: { ...base, memberId: w.memberA.id } }));
    await asApp(as.tara(), (tx) => tx.dietPlan.create({ data: { ...base, memberId: null } }));
    expect(await fails(asApp(as.tara(), (tx) => tx.dietPlan.create({ data: { ...base, memberId: ids.mo } })))).toMatch(/row-level security/);
    // Nor in another trainer's name.
    expect(await fails(asApp(as.tara(), (tx) => tx.dietPlan.create({ data: { ...base, trainerId: ids.tom } })))).toMatch(/row-level security/);
  });

  it("managers see every plan, a trainer sees their own and their clients', front desk none", async () => {
    await makePlan({ trainerId: ids.tom });
    await makePlan({ trainerId: ids.tom, memberId: w.memberA.id, status: "ACTIVE" });
    await makePlan({ trainerId: ids.tom, memberId: ids.mo });
    expect(await asApp(as.owner(), (tx) => tx.dietPlan.count())).toBe(3);
    expect(await asApp(as.tom(), (tx) => tx.dietPlan.count())).toBe(3);
    // Tara didn't write any, but Alice is her client.
    expect(await asApp(as.tara(), (tx) => tx.dietPlan.findMany({ select: { memberId: true } }))).toEqual([{ memberId: w.memberA.id }]);
    expect(await asApp(as.desk(), (tx) => tx.dietPlan.count())).toBe(0);
    expect(await asApp(as.desk(), (tx) => tx.dietMeal.count())).toBe(0);
  });

  it("only the author or a manager changes meals; the client's trainer reads them", async () => {
    const { planId, mealId } = await makePlan({ trainerId: ids.tom, memberId: w.memberA.id, status: "ACTIVE" });
    expect(await asApp(as.tara(), (tx) => tx.dietMeal.count({ where: { planId } }))).toBe(1);
    expect(await asApp(as.tara(), (tx) => tx.dietMeal.updateMany({ where: { id: mealId }, data: { name: "Changed" } }))).toEqual({ count: 0 });
    expect(await asApp(as.tom(), (tx) => tx.dietMeal.updateMany({ where: { id: mealId }, data: { name: "Changed" } }))).toEqual({ count: 1 });
    expect(await asApp(as.owner(), (tx) => tx.dietMealItem.updateMany({ where: { mealId }, data: { qtyTenths: 20 } }))).toEqual({ count: 1 });
  });

  it("a member has one active plan at a time", async () => {
    await makePlan({ memberId: w.memberA.id, status: "ACTIVE" });
    expect(await fails(makePlan({ memberId: w.memberA.id, status: "ACTIVE" }))).toMatch(/Unique constraint|DietPlan_one_active_per_member/);
    await makePlan({ memberId: w.memberA.id, status: "ARCHIVED" });
  });

  it("refuses values out of range", async () => {
    const { mealId } = await makePlan();
    expect(await fails(db().dietMealItem.create({ data: { gymId: w.gymA.id, mealId, foodId: ids.food, position: 1, qtyTenths: 0 } }))).toMatch(/DietMealItem_values/);
    expect(await fails(db().dietFood.create({ data: { gymId: w.gymA.id, name: "", category: "PROTEIN", foodType: "VEG", portion: "1", kcal: 1, proteinDg: 0, carbsDg: 0, fatDg: 0 } }))).toMatch(/DietFood_values/);
    // A food from another gym can't go into a meal.
    expect(await fails(db().dietMealItem.create({ data: { gymId: w.gymA.id, mealId, foodId: ids.foodB, position: 1, qtyTenths: 10 } }))).toMatch(/foreign key/i);
  });
});

describe("the member", () => {
  it("reads only their active plan, its meals and foods", async () => {
    const active = await makePlan({ memberId: w.memberA.id, status: "ACTIVE" });
    await makePlan({ memberId: w.memberA.id, status: "ARCHIVED" });
    await makePlan({ memberId: w.memberA.id, status: "DRAFT" });
    await makePlan({ memberId: ids.mo, status: "ACTIVE" });
    await makePlan();
    const plans = await asApp(as.alice(), (tx) => tx.dietPlan.findMany({ include: { meals: { include: { items: { include: { food: true } } } } } }));
    expect(plans.map((p) => p.id)).toEqual([active.planId]);
    expect(plans[0].meals[0].items[0].food.name).toBe("Idli");
    expect(await asApp(as.alice(), (tx) => tx.dietMeal.count())).toBe(1);
    // The food library is readable (to show swaps), only this gym's.
    expect(await asApp(as.alice(), (tx) => tx.dietFood.count())).toBe(2);
    expect(await fails(asApp(as.alice(), (tx) => tx.dietFood.create({ data: { gymId: w.gymA.id, name: "X", category: "PROTEIN", foodType: "VEG", portion: "1", kcal: 1, proteinDg: 0, carbsDg: 0, fatDg: 0 } })))).toMatch(/row-level security/);
  });

  it("logs meals of their active plan only; their trainer and managers read the logs", async () => {
    const mine = await makePlan({ memberId: w.memberA.id, status: "ACTIVE" });
    const template = await makePlan();
    const onDate = new Date("2027-01-02");
    await asApp(as.alice(), (tx) => tx.dietMealLog.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, mealId: mine.mealId, onDate, status: "SWAPPED", swapFoodId: ids.food2 } }));
    await asApp(as.alice(), (tx) => tx.dietDayLog.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, onDate, glasses: 6 } }));
    expect(await fails(asApp(as.alice(), (tx) => tx.dietMealLog.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, mealId: template.mealId, onDate, status: "AS_PLANNED" } })))).toMatch(/row-level security/);
    // Not in someone else's name.
    const mo = await makePlan({ memberId: ids.mo, status: "ACTIVE" });
    expect(await fails(asApp(as.alice(), (tx) => tx.dietMealLog.create({ data: { gymId: w.gymA.id, memberId: ids.mo, mealId: mo.mealId, onDate, status: "AS_PLANNED" } })))).toMatch(/row-level security/);
    // A swap food is only allowed on a swapped meal.
    expect(await fails(db().dietMealLog.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, mealId: mine.mealId, onDate: new Date("2027-01-03"), status: "AS_PLANNED", swapFoodId: ids.food2 } }))).toMatch(/DietMealLog_values/);

    expect(await asApp(as.tara(), (tx) => tx.dietMealLog.count())).toBe(1);
    expect(await asApp(as.tara(), (tx) => tx.dietDayLog.count())).toBe(1);
    expect(await asApp(as.owner(), (tx) => tx.dietMealLog.count())).toBe(1);
    expect(await asApp(as.tom(), (tx) => tx.dietMealLog.count())).toBe(0);
    expect(await asApp(as.desk(), (tx) => tx.dietDayLog.count())).toBe(0);
    // Staff never write a member's log.
    expect(await asApp(as.owner(), (tx) => tx.dietDayLog.updateMany({ data: { glasses: 1 } }))).toEqual({ count: 0 });
  });

  it("sees food photos but not other private files", async () => {
    const photo = await db().fileAsset.create({ data: { gymId: w.gymA.id, kind: "FOOD_PHOTO", storageKey: "g/food-photo/x.jpg", mimeType: "image/jpeg", sizeBytes: 100, sha256: "a".repeat(64) } });
    const other = await db().fileAsset.create({ data: { gymId: w.gymA.id, kind: "MEMBER_PHOTO", storageKey: "g/member-photo/y.jpg", mimeType: "image/jpeg", sizeBytes: 100, sha256: "b".repeat(64) } });
    const seen = await asApp(as.alice(), (tx) => tx.fileAsset.findMany({ where: { id: { in: [photo.id, other.id] } }, select: { id: true } }));
    expect(seen).toEqual([{ id: photo.id }]);
    await db().fileAsset.deleteMany({ where: { id: { in: [photo.id, other.id] } } });
  });
});

describe("erasing a member's fitness data", () => {
  it("removes their diet plans and logs and returns their meal photo keys", async () => {
    const mine = await makePlan({ memberId: w.memberA.id, status: "ACTIVE" });
    const template = await makePlan();
    await db().dietMealLog.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, mealId: mine.mealId, onDate: new Date("2027-01-01"), status: "AS_PLANNED", photoKey: "g/meal/1.jpg", photoMime: "image/jpeg", photoBytes: 10 } });
    await db().dietMealLog.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, mealId: mine.mealId, onDate: new Date("2027-01-02"), status: "SKIPPED" } });
    await db().dietDayLog.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, onDate: new Date("2027-01-02"), glasses: 3 } });
    await db().accountDeletionRequest.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, userId: ids.aliceUser } });

    const keys = await asApp(as.owner(), (tx) => tx.$queryRaw<{ storage_key: string }[]>`SELECT storage_key FROM erase_member_fitness_data(${w.memberA.id})`);
    expect(keys.map((k) => k.storage_key)).toEqual(["g/meal/1.jpg"]);
    expect(await db().dietPlan.count({ where: { memberId: w.memberA.id } })).toBe(0);
    expect(await db().dietMealLog.count()).toBe(0);
    expect(await db().dietDayLog.count()).toBe(0);
    // Templates stay.
    expect(await db().dietPlan.count({ where: { id: template.planId } })).toBe(1);
    await db().accountDeletionRequest.deleteMany({});
  });
});
