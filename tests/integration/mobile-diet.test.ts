import sharp from "sharp";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { memberDietResponseSchema, memberShoppingResponseSchema, trainerDietCheckResponseSchema } from "@fitcrm/shared/api/schemas";
import * as loginRoute from "@/app/api/mobile/v1/auth/login/route";
import * as selectGymRoute from "@/app/api/mobile/v1/auth/select-gym/route";
import * as mealPhotoFileRoute from "@/app/api/mobile/v1/meal-photos/[logId]/route";
import * as dayTypeRoute from "@/app/api/mobile/v1/member/diet/day-type/route";
import * as mealPhotoRoute from "@/app/api/mobile/v1/member/diet/meals/[mealId]/photo/route";
import * as mealsRoute from "@/app/api/mobile/v1/member/diet/meals/route";
import * as undoRoute from "@/app/api/mobile/v1/member/diet/meals/undo/route";
import * as dietRoute from "@/app/api/mobile/v1/member/diet/route";
import * as shoppingRoute from "@/app/api/mobile/v1/member/diet/shopping/route";
import * as waterRoute from "@/app/api/mobile/v1/member/diet/water/route";
import * as checkRoute from "@/app/api/mobile/v1/trainer/diet/check/route";
import { localDate } from "@/domain/dates";
import { hashPassword } from "@/server/auth/password";
import { appDb } from "@/server/db/client";
import { createTwoGyms, type World } from "../support/fixtures";
import { callApi, device } from "../support/mobile-api";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** The diet plan in the phone app: the member's day, ticks, water, photos, shopping list; the trainer's Diet check. */

const PASSWORD = "Diet-Phone-2027";
const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);
const db = () => getOwnerDb();
let w: World;
const t: Record<string, string> = {};
const ids: Record<string, string> = {};

async function token(email: string) {
  const login = await callApi<{ accessToken: string }>(loginRoute.POST, { body: { identifier: email, password: PASSWORD, device: device() } });
  const scoped = await callApi<{ accessToken: string }>(selectGymRoute.POST, { token: login.body.accessToken, body: { gymSlug: "gym-a" } });
  if (scoped.status !== 200) throw new Error(`select-gym ${scoped.status} ${JSON.stringify(scoped.body)}`);
  return scoped.body.accessToken;
}

async function getFile(path: string, logId: string) {
  return mealPhotoFileRoute.GET(new NextRequest(new URL(path, "http://localhost")), { params: Promise.resolve({ logId }) });
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: TZ } });
  await db().gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  const trainerUser = await db().user.create({ data: { email: "tara.diet@test.example", name: "Tara", passwordHash: "x" } });
  const tara = await db().staffMember.create({ data: { gymId: w.gymA.id, userId: trainerUser.id, role: "TRAINER" } });
  await db().trainerClient.create({ data: { gymId: w.gymA.id, trainerId: tara.id, memberId: w.memberA.id } });
  const alice = await db().user.create({ data: { email: "alice.diet@test.example", name: "Alice", passwordHash: "x" } });
  await db().memberAccount.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, userId: alice.id } });
  await db().user.updateMany({ data: { passwordHash: await hashPassword(PASSWORD) } });

  const photo = await db().fileAsset.create({ data: { gymId: w.gymA.id, kind: "FOOD_PHOTO", storageKey: `${w.gymA.id}/food-photo/x.jpg`, mimeType: "image/jpeg", sizeBytes: 1, sha256: "x" } });
  const food = (name: string, extra: object = {}) => db().dietFood.create({ data: { gymId: w.gymA.id, name, category: "BREAKFAST", foodType: "VEG", portion: "1 plate", kcal: 200, proteinDg: 80, carbsDg: 300, fatDg: 50, ...extra } });
  ids.idli = (await food("Idli", { builtinKey: "idli" })).id;
  ids.ragi = (await food("Ragi dosa", { photoId: photo.id })).id;
  ids.dosa = (await food("Dosa", { builtinKey: "dosa" })).id;
  const diet = await db().dietPlan.create({
    data: { gymId: w.gymA.id, trainerId: tara.id, memberId: w.memberA.id, title: "Fat loss veg", goal: "FAT_LOSS", foodType: "VEG", kcalTarget: 1800, proteinTargetG: 100, carbsTargetG: 200, fatTargetG: 50, waterMl: 3000, status: "ACTIVE" },
  });
  ids.breakfast = (await db().dietMeal.create({ data: { gymId: w.gymA.id, planId: diet.id, dayType: "WORKOUT", position: 0, name: "Breakfast", atMinute: 480 } })).id;
  await db().dietMealItem.createMany({
    data: [
      { gymId: w.gymA.id, mealId: ids.breakfast, foodId: ids.idli, position: 0, qtyTenths: 15 },
      { gymId: w.gymA.id, mealId: ids.breakfast, foodId: ids.ragi, position: 1, qtyTenths: 10 },
      { gymId: w.gymA.id, mealId: ids.breakfast, foodId: ids.dosa, position: 2, qtyTenths: 10, isSwap: true },
    ],
  });
  t.alice = await token("alice.diet@test.example");
  t.tara = await token("tara.diet@test.example");
});

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

describe("member", () => {
  it("shows today's meals with photos, and ticks a swap", async () => {
    let r = await callApi(dietRoute.GET, { token: t.alice });
    expect(r.status).toBe(200);
    let day = memberDietResponseSchema.parse(r.body);
    if (!day.plan) throw new Error("no plan");
    expect(day.meals[0].items.map((i) => [i.food.name, i.food.photoUrl?.split("?")[0]])).toEqual([
      ["Idli", "/foods/idli.jpg"],
      ["Ragi dosa", `/api/mobile/v1/files/${(await db().dietFood.findUniqueOrThrow({ where: { id: ids.ragi } })).photoId}`],
      ["Dosa", "/foods/dosa.jpg"],
    ]);
    expect(day.water).toEqual({ glasses: 0, goal: 12 });

    expect((await callApi(mealsRoute.POST, { token: t.alice, body: { mealId: ids.breakfast, onDate: today(), status: "SWAPPED", swapFoodId: ids.dosa } })).status).toBe(200);
    expect((await callApi(waterRoute.PUT, { token: t.alice, method: "PUT", body: { onDate: today(), glasses: 4 } })).status).toBe(200);
    r = await callApi(dietRoute.GET, { token: t.alice });
    day = memberDietResponseSchema.parse(r.body);
    if (!day.plan) throw new Error("no plan");
    expect(day.meals[0].log).toEqual({ status: "SWAPPED", swapFoodId: ids.dosa, photoUrl: null });
    expect(day.water.glasses).toBe(4);
    expect(day.week).toEqual({ pct: 100, followed: 1, counted: 1 });

    // No rest-day meals in this plan; a swap the trainer didn't allow.
    expect((await callApi(dayTypeRoute.PUT, { token: t.alice, method: "PUT", body: { onDate: today(), dayType: "REST" } })).status).toBe(422);
    expect((await callApi(mealsRoute.POST, { token: t.alice, body: { mealId: ids.breakfast, onDate: today(), status: "SWAPPED", swapFoodId: ids.ragi } })).status).toBe(422);
  });

  it("adds a private meal photo behind a signed link", async () => {
    await callApi(mealsRoute.POST, { token: t.alice, body: { mealId: ids.breakfast, onDate: today(), status: "AS_PLANNED", swapFoodId: null } });
    const form = new FormData();
    form.append("onDate", today());
    form.append("photo", new Blob([new Uint8Array(await sharp({ create: { width: 30, height: 20, channels: 3, background: "#4a4" } }).jpeg().toBuffer())], { type: "image/jpeg" }), "meal.jpg");
    const up = await callApi(mealPhotoRoute.POST, { token: t.alice, params: { mealId: ids.breakfast }, form });
    expect(up.status).toBe(201);

    const day = memberDietResponseSchema.parse((await callApi(dietRoute.GET, { token: t.alice })).body);
    if (!day.plan) throw new Error("no plan");
    const url = day.meals[0].log!.photoUrl!;
    const logId = url.split("/meal-photos/")[1].split("?")[0];
    const res = await getFile(url, logId);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect((await getFile(url.replace(/s=[^&]+/, "s=forged"), logId)).status).toBe(404);

    // Unticking drops the photo.
    expect((await callApi(undoRoute.POST, { token: t.alice, body: { mealId: ids.breakfast, onDate: today() } })).status).toBe(200);
    expect((await getFile(url, logId)).status).toBe(404);
  });

  it("lists what to buy for 3 days", async () => {
    const r = await callApi(shoppingRoute.GET, { token: t.alice, query: { days: "3" } });
    const list = memberShoppingResponseSchema.parse(r.body);
    expect(list.groups.flatMap((g) => g.rows.map((x) => [x.food.name, x.tenths]))).toEqual([
      ["Idli", 45],
      ["Ragi dosa", 30],
    ]);
  });
});

describe("trainer", () => {
  it("sees their client in Diet check; members can't", async () => {
    await callApi(mealsRoute.POST, { token: t.alice, body: { mealId: ids.breakfast, onDate: today(), status: "SKIPPED", swapFoodId: null } });
    const r = await callApi(checkRoute.GET, { token: t.tara });
    expect(r.status).toBe(200);
    const check = trainerDietCheckResponseSchema.parse(r.body);
    expect(check.rows).toEqual([expect.objectContaining({ memberId: w.memberA.id, name: "Alice Anand", planTitle: "Fat loss veg", pct: 0 })]);
    expect((await callApi(checkRoute.GET, { token: t.alice })).status).toBe(403);
  });
});
