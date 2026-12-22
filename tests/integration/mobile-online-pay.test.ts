import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as loginRoute from "@/app/api/mobile/v1/auth/login/route";
import * as selectGymRoute from "@/app/api/mobile/v1/auth/select-gym/route";
import * as plansRoute from "@/app/api/mobile/v1/member/online-pay/plans/route";
import * as purchaseRoute from "@/app/api/mobile/v1/member/online-pay/purchases/[purchaseId]/route";
import * as purchasesRoute from "@/app/api/mobile/v1/member/online-pay/purchases/route";
import * as invoiceRoute from "@/app/api/mobile/v1/member/invoices/[invoiceId]/route";
import * as paymentsRoute from "@/app/api/mobile/v1/member/payments/route";
import { hashPassword } from "@/server/auth/password";
import { appDb } from "@/server/db/client";
import { setRazorpayFactory } from "@/server/razorpay/client";
import { verifyPayLink } from "@/server/services/online-pay/link";
import { secretCrypto } from "@/server/services/online-pay/settings";
import { FakeRazorpay } from "../support/fake-razorpay";
import { createTwoGyms, type World } from "../support/fixtures";
import { callApi, device } from "../support/mobile-api";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Online plan payments over the mobile API: list, start, and follow a purchase. */

const PASSWORD = "Online-Pay-2026";
const rzp = new FakeRazorpay();
let w: World;
let planId = "";
const tokens: Record<string, string> = {};

async function token(email: string, slug = "gym-a") {
  const login = await callApi<{ accessToken: string }>(loginRoute.POST, { body: { identifier: email, password: PASSWORD, device: device() } });
  const scoped = await callApi<{ accessToken: string }>(selectGymRoute.POST, { token: login.body.accessToken, body: { gymSlug: slug } });
  if (scoped.status !== 200) throw new Error(`select-gym ${scoped.status} ${JSON.stringify(scoped.body)}`);
  return scoped.body.accessToken;
}

const setFeature = (on: boolean) => getOwnerDb().platformPlan.updateMany({ where: { code: "TEST" }, data: { featureOnlinePayments: on } });

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const plan = await db.platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 100, featureOnlinePayments: true } });
  for (const g of [w.gymA, w.gymB]) {
    await db.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", currency: "INR", timezone: "UTC", taxRateBps: 0 } });
    await db.gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
    await db.gymCounter.create({ data: { gymId: g.id, key: "invoice", value: 0 } });
  }
  planId = (await db.membershipPlan.create({ data: { gymId: w.gymA.id, name: "6 Months", type: "MONTHLY", priceMinor: 900000, durationDays: 180, sellOnline: true } })).id;
  const c = secretCrypto(w.gymA.id);
  await db.onlinePaymentSettings.create({ data: { gymId: w.gymA.id, keyId: "rzp_test_abc123", keySecretEnc: c.encKey("key-secret-1"), webhookSecretEnc: c.encHook("hook-secret-1"), testMode: true, enabled: true } });
  const hash = await hashPassword(PASSWORD);
  await db.user.updateMany({ data: { passwordHash: hash } });
  const a2 = await db.member.create({ data: { gymId: w.gymA.id, memberNumber: 2, firstName: "Anil", lastName: "Arora", checkInCode: "AAAA444444" } });
  for (const [email, memberId] of [["alice@pay.test", w.memberA.id], ["anil@pay.test", a2.id]] as const) {
    const u = await db.user.create({ data: { email, name: email, passwordHash: hash } });
    await db.memberAccount.create({ data: { gymId: w.gymA.id, memberId, userId: u.id } });
  }
  tokens.alice = await token("alice@pay.test");
  tokens.anil = await token("anil@pay.test");
  tokens.owner = await token(w.users.ownerA.email);
  rzp.reset();
  setRazorpayFactory(rzp.factory);
});

beforeEach(async () => {
  // Orders stay in the fake between tests: a purchase started in one test is paid in the next.
  await setFeature(true);
});

afterAll(async () => {
  setRazorpayFactory(null);
  await setFeature(true);
  await appDb.$disconnect();
  await disconnectAll();
});

describe("online plan payments over the mobile API", () => {
  let purchaseId = "";

  it("lists the plans a member can buy online", async () => {
    const res = await callApi<{ available: boolean; testMode: boolean; plans: { id: string; name: string; totalMinor: number; startDate: string }[] }>(plansRoute.GET, { token: tokens.alice });
    expect(res.status).toBe(200);
    expect(res.body.available).toBe(true);
    expect(res.body.testMode).toBe(true);
    expect(res.body.plans).toEqual([expect.objectContaining({ id: planId, name: "6 Months", totalMinor: 900000, startDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })]);
  });

  it("starts a purchase and returns a signed payment link", async () => {
    const res = await callApi<{ purchaseId: string; payUrl: string }>(purchasesRoute.POST, { token: tokens.alice, body: { planId } });
    expect(res.status).toBe(201);
    purchaseId = res.body.purchaseId;
    const url = new URL(res.body.payUrl);
    expect(url.pathname).toBe(`/pay/${purchaseId}`);
    expect(verifyPayLink(purchaseId, url.searchParams)).toEqual(expect.objectContaining({ gymId: w.gymA.id, memberId: w.memberA.id }));
  });

  it("reports the purchase as paid once Razorpay has the money", async () => {
    const before = await callApi<{ status: string; message: string | null }>(purchaseRoute.GET, { token: tokens.alice, params: { purchaseId } });
    expect(before.body).toEqual(expect.objectContaining({ status: "CREATED", message: null }));
    const { orderId } = await getOwnerDb().onlinePlanPurchase.findUniqueOrThrow({ where: { id: purchaseId } });
    rzp.pay(orderId);
    const res = await callApi<{ status: string; planName: string; totalMinor: number; message: string | null }>(purchaseRoute.GET, { token: tokens.alice, params: { purchaseId } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(expect.objectContaining({ status: "PAID", planName: "6 Months", totalMinor: 900000 }));
    expect(res.body.message).toMatch(/^Paid\. Your 6 Months plan starts /);
  });

  it("shows the online payment in the member's payments and on the invoice", async () => {
    const payments = await callApi<{ items: { method: string; amountMinor: number; invoice: { id: string } | null }[] }>(paymentsRoute.GET, { token: tokens.alice });
    expect(payments.status).toBe(200);
    const online = payments.body.items.find((p) => p.method === "ONLINE");
    expect(online).toEqual(expect.objectContaining({ amountMinor: 900000 }));
    const invoice = await callApi<{ payments: { method: string }[] }>(invoiceRoute.GET, { token: tokens.alice, params: { invoiceId: online!.invoice!.id } });
    expect(invoice.status).toBe(200);
    expect(invoice.body.payments.map((p) => p.method)).toEqual(["ONLINE"]);
  });

  it("other member's purchase is 404", async () => {
    const res = await callApi(purchaseRoute.GET, { token: tokens.anil, params: { purchaseId } });
    expect(res.status).toBe(404);
  });

  it("staff tokens can't use the member endpoints", async () => {
    expect((await callApi(plansRoute.GET, { token: tokens.owner })).status).toBe(403);
    expect((await callApi(purchasesRoute.POST, { token: tokens.owner, body: { planId } })).status).toBe(403);
  });

  it("hides online payment when the gym's plan doesn't include it", async () => {
    await setFeature(false);
    const list = await callApi<{ available: boolean; plans: unknown[] }>(plansRoute.GET, { token: tokens.anil });
    expect(list.body).toEqual({ available: false, testMode: false, plans: [] });
    const start = await callApi<{ error: { code: string } }>(purchasesRoute.POST, { token: tokens.anil, body: { planId } });
    expect(start.status).toBe(402);
    expect(start.body.error.code).toBe("feature_not_in_plan");
  });
});
