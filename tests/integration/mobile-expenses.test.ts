import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { staffExpensesResponseSchema, staffProfitResponseSchema } from "@fitcrm/shared/api/schemas";
import * as loginRoute from "@/app/api/mobile/v1/auth/login/route";
import * as selectGymRoute from "@/app/api/mobile/v1/auth/select-gym/route";
import * as approveRoute from "@/app/api/mobile/v1/staff/expenses/[expenseId]/approve/route";
import * as declineRoute from "@/app/api/mobile/v1/staff/expenses/[expenseId]/decline/route";
import * as receiptRoute from "@/app/api/mobile/v1/staff/expenses/[expenseId]/receipt/route";
import * as formRoute from "@/app/api/mobile/v1/staff/expenses/form/route";
import * as expensesRoute from "@/app/api/mobile/v1/staff/expenses/route";
import * as profitRoute from "@/app/api/mobile/v1/staff/profit/route";
import { localDate } from "@/domain/dates";
import { hashPassword } from "@/server/auth/password";
import { appDb } from "@/server/db/client";
import { createTwoGyms, type World } from "../support/fixtures";
import { callApi, device } from "../support/mobile-api";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Expenses in the phone app: front desk adds (over the limit it waits), the photo follows, the owner decides; profit for owners only. */

const PASSWORD = "Expense-Phone-2027";
const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);
const db = () => getOwnerDb();
let w: World;
const t: Record<string, string> = {};
let categoryId = "";

async function token(email: string) {
  const login = await callApi<{ accessToken: string }>(loginRoute.POST, { body: { identifier: email, password: PASSWORD, device: device() } });
  const scoped = await callApi<{ accessToken: string }>(selectGymRoute.POST, { token: login.body.accessToken, body: { gymSlug: "gym-a" } });
  if (scoped.status !== 200) throw new Error(`select-gym ${scoped.status} ${JSON.stringify(scoped.body)}`);
  return scoped.body.accessToken;
}

const photo = async () => {
  const bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#888" } }).jpeg().toBuffer();
  const form = new FormData();
  form.append("photo", new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }), "bill.jpg");
  return form;
};

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: TZ } });
  await db().gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  await db().user.updateMany({ data: { passwordHash: await hashPassword(PASSWORD) } });
  // The bill photo is needed over ₹500; front desk's limit is the default ₹2,000.
  await db().expenseSettings.create({ data: { gymId: w.gymA.id, receiptRequired: true } });
  t.owner = await token(w.users.ownerA.email);
  t.desk = await token(w.users.deskA.email);
});

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

describe("expenses in the phone app", () => {
  it("gives the add form its categories and the front desk limit", async () => {
    const r = await callApi<{ categories: { id: string; name: string }[]; deskLimitMinor: number; canManage: boolean; receiptRequired: boolean }>(formRoute.GET, { token: t.desk });
    expect(r.status).toBe(200);
    expect(r.body.categories.length).toBe(15);
    expect(r.body).toMatchObject({ deskLimitMinor: 2_000_00, canManage: false, receiptRequired: true });
    categoryId = r.body.categories.find((c) => c.name === "Repairs & maintenance")?.id ?? r.body.categories[0].id;
  });

  it("front desk over the limit: saved as waiting once the photo is promised, then the photo arrives", async () => {
    const body = { amount: "3500", spentOn: today(), categoryId, vendor: "Sri Murugan Repairs", title: "Treadmill belt", method: "UPI" };
    const noPhoto = await callApi(expensesRoute.POST, { token: t.desk, body });
    expect(noPhoto.status).toBe(422);
    expect(noPhoto.body.error?.fieldErrors?.receipt).toBeTruthy();

    const saved = await callApi<{ expenseId: string; status: string }>(expensesRoute.POST, { token: t.desk, body: { ...body, receiptComing: true } });
    expect(saved.status).toBe(201);
    expect(saved.body.status).toBe("PENDING");

    const up = await callApi<{ receiptId: string }>(receiptRoute.POST, { token: t.desk, params: { expenseId: saved.body.expenseId }, form: await photo() });
    expect(up.status).toBe(201);
    const row = await db().expense.findUniqueOrThrow({ where: { id: saved.body.expenseId } });
    expect(row.receiptId).toBe(up.body.receiptId);
  });

  it("front desk can't approve or see profit; the owner sees the wait, approves, and it counts", async () => {
    const list = await callApi(expensesRoute.GET, { token: t.owner });
    expect(list.status).toBe(200);
    const parsed = staffExpensesResponseSchema.parse(list.body);
    expect(parsed.canApprove).toBe(true);
    expect(parsed.pending).toHaveLength(1);
    expect(parsed.summary?.spentMinor).toBe(0);
    const id = parsed.pending[0].id;
    expect(parsed.pending[0].receipt).not.toBeNull();

    expect((await callApi(approveRoute.POST, { token: t.desk, params: { expenseId: id } })).status).toBe(403);
    expect((await callApi(profitRoute.GET, { token: t.desk })).status).toBe(403);

    expect((await callApi(approveRoute.POST, { token: t.owner, params: { expenseId: id } })).status).toBe(200);
    const after = staffExpensesResponseSchema.parse((await callApi(expensesRoute.GET, { token: t.owner })).body);
    expect(after.pending).toHaveLength(0);
    expect(after.summary?.spentMinor).toBe(3500_00);

    const profit = await callApi(profitRoute.GET, { token: t.owner });
    expect(profit.status).toBe(200);
    expect(staffProfitResponseSchema.parse(profit.body).current.spentMinor).toBe(3500_00);
  });

  it("a declined expense shows its reason to front desk, who only ever sees their own", async () => {
    const mine = await callApi<{ expenseId: string }>(expensesRoute.POST, { token: t.desk, body: { amount: "2500", spentOn: today(), categoryId, method: "CASH", receiptComing: true } });
    await db().expense.create({ data: { gymId: w.gymA.id, categoryId, amountMinor: 900_00, spentOn: new Date(`${today()}T00:00:00Z`), method: "CASH", title: "Owner's own", addedById: w.staff.ownerA.id } });
    const declined = await callApi(declineRoute.POST, { token: t.owner, params: { expenseId: mine.body.expenseId }, body: { reason: "Already paid by me" } });
    expect(declined.status).toBe(200);

    const desk = staffExpensesResponseSchema.parse((await callApi(expensesRoute.GET, { token: t.desk })).body);
    expect(desk.summary).toBeNull();
    expect(desk.rows.map((r) => r.title)).not.toContain("Owner's own");
    expect(desk.rows.find((r) => r.id === mine.body.expenseId)).toMatchObject({ status: "DECLINED", declineReason: "Already paid by me" });
  });
});
