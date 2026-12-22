import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { localDate } from "@/domain/dates";
import { appDb } from "@/server/db/client";
import { setRazorpayFactory } from "@/server/razorpay/client";
import { runOnlinePayJobs } from "@/server/services/online-pay/jobs";
import { listOnlinePurchases } from "@/server/services/online-pay/staff";
import { resolveTenant } from "@/server/tenant/resolve";
import { ForbiddenError } from "@/server/errors";
import { secretCrypto } from "@/server/services/online-pay/settings";
import { FakeRazorpay } from "../support/fake-razorpay";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** The online payments job: late payments are applied, stale ones expire, retired keys are dropped. */

const rzp = new FakeRazorpay();
const HOUR = 3_600_000;
let w: World;
let planId = "";
let n = 0;

async function connect(over: Record<string, unknown> = {}) {
  const c = secretCrypto(w.gymA.id);
  const data = { keyId: "rzp_test_new123", keySecretEnc: c.encKey("new-secret"), webhookSecretEnc: c.encHook("new-hook"), testMode: true, enabled: true, prevKeyId: null, prevKeySecretEnc: null, prevWebhookSecretEnc: null, prevRetireAt: null, ...over };
  await getOwnerDb().onlinePaymentSettings.upsert({ where: { gymId: w.gymA.id }, create: { gymId: w.gymA.id, ...data }, update: data });
}
const prevKeys = (retireAt: Date) => {
  const c = secretCrypto(w.gymA.id);
  return { prevKeyId: "rzp_test_old123", prevKeySecretEnc: c.encKey("old-secret"), prevWebhookSecretEnc: c.encHook("old-hook"), prevRetireAt: retireAt };
};

async function purchase(ageMs: number, keyId = "rzp_test_new123") {
  const orderId = `order_job${++n}`;
  const p = await getOwnerDb().onlinePlanPurchase.create({
    data: { gymId: w.gymA.id, memberId: w.memberA.id, planId, planName: "6 Months", durationDays: 180, subtotalMinor: 900000, taxMinor: 0, totalMinor: 900000, currency: "INR", startDate: new Date(`${localDate(new Date(), "UTC")}T00:00:00Z`), keyId, orderId, testMode: true, createdAt: new Date(Date.now() - ageMs) },
  });
  return p;
}
const statusOf = async (id: string) => (await getOwnerDb().onlinePlanPurchase.findUniqueOrThrow({ where: { id } })).status;

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const p = await db.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", currency: "INR", timezone: "UTC", taxRateBps: 0 } });
    await db.gymCounter.create({ data: { gymId: g.id, key: "invoice", value: 0 } });
    await db.gymSubscription.create({ data: { gymId: g.id, planId: p.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  planId = (await db.membershipPlan.create({ data: { gymId: w.gymA.id, name: "6 Months", type: "MONTHLY", priceMinor: 900000, durationDays: 180, sellOnline: true } })).id;
  setRazorpayFactory(rzp.factory);
});

beforeEach(async () => {
  rzp.reset();
  const db = getOwnerDb();
  await db.onlinePlanPurchase.deleteMany({});
  await db.payment.deleteMany({ where: { gymId: w.gymA.id } });
  await db.invoice.deleteMany({ where: { gymId: w.gymA.id } });
  await db.membership.deleteMany({ where: { gymId: w.gymA.id } });
  await connect();
});

afterAll(async () => {
  setRazorpayFactory(null);
  await appDb.$disconnect();
  await disconnectAll();
});

describe("runOnlinePayJobs", () => {
  it("applies a late payment and expires a purchase left open for a day", async () => {
    const late = await purchase(15 * 60_000);
    rzp.pay(late.orderId, { amount: 900000 });
    const fresh = await purchase(2 * 60_000);
    rzp.pay(fresh.orderId, { amount: 900000 });
    const stale = await purchase(25 * HOUR);
    const result = await runOnlinePayJobs(getOwnerDb(), new Date());
    expect(await statusOf(late.id)).toBe("PAID");
    // Under 10 minutes old: the member's own app and the webhook handle it.
    expect(await statusOf(fresh.id)).toBe("CREATED");
    expect(await statusOf(stale.id)).toBe("EXPIRED");
    expect(result).toEqual(expect.objectContaining({ paid: 1, expired: 1 }));
  });

  it("applies money that arrived just before expiry instead of expiring it", async () => {
    const stale = await purchase(25 * HOUR);
    rzp.pay(stale.orderId, { amount: 900000 });
    await runOnlinePayJobs(getOwnerDb(), new Date());
    expect(await statusOf(stale.id)).toBe("PAID");
  });

  it("applies a payment that succeeded after a failed attempt", async () => {
    const retried = await purchase(30 * 60_000);
    await getOwnerDb().onlinePlanPurchase.update({ where: { id: retried.id }, data: { status: "FAILED", failureReason: "Card declined" } });
    rzp.pay(retried.orderId, { amount: 900000, status: "failed" });
    rzp.pay(retried.orderId, { amount: 900000 });
    await runOnlinePayJobs(getOwnerDb(), new Date());
    expect(await statusOf(retried.id)).toBe("PAID");
  });

  it("never expires a purchase whose money was received but not applied", async () => {
    const stuck = await purchase(25 * HOUR);
    await getOwnerDb().onlinePlanPurchase.update({ where: { id: stuck.id }, data: { applyError: "Plan was archived" } });
    await runOnlinePayJobs(getOwnerDb(), new Date());
    expect(await statusOf(stuck.id)).toBe("CREATED");
  });

  it("never expires a purchase whose keys are gone (it can't be checked)", async () => {
    const orphan = await purchase(25 * HOUR, "rzp_test_gone123");
    const result = await runOnlinePayJobs(getOwnerDb(), new Date());
    expect(await statusOf(orphan.id)).toBe("CREATED");
    expect(result.errors).toBeGreaterThan(0);
  });

  it("keeps retired keys while an open purchase uses them, then clears them", async () => {
    await connect(prevKeys(new Date(Date.now() - HOUR)));
    const open = await purchase(60 * 60_000, "rzp_test_old123");
    await runOnlinePayJobs(getOwnerDb(), new Date());
    expect((await getOwnerDb().onlinePaymentSettings.findUniqueOrThrow({ where: { gymId: w.gymA.id } })).prevKeyId).toBe("rzp_test_old123");
    await getOwnerDb().onlinePlanPurchase.update({ where: { id: open.id }, data: { status: "FAILED" } });
    await runOnlinePayJobs(getOwnerDb(), new Date());
    const s = await getOwnerDb().onlinePaymentSettings.findUniqueOrThrow({ where: { gymId: w.gymA.id } });
    expect(s).toEqual(expect.objectContaining({ prevKeyId: null, prevKeySecretEnc: null, prevWebhookSecretEnc: null, prevRetireAt: null, keyId: "rzp_test_new123" }));
  });

  it("keeps previous keys until their retire time", async () => {
    await connect(prevKeys(new Date(Date.now() + HOUR)));
    await runOnlinePayJobs(getOwnerDb(), new Date());
    expect((await getOwnerDb().onlinePaymentSettings.findUniqueOrThrow({ where: { gymId: w.gymA.id } })).prevKeyId).toBe("rzp_test_old123");
  });

  it("removes a disconnected gym's settings once its old keys are cleared", async () => {
    await connect({ keyId: "", keySecretEnc: "", webhookSecretEnc: "", enabled: false, ...prevKeys(new Date(Date.now() - HOUR)) });
    await runOnlinePayJobs(getOwnerDb(), new Date());
    expect(await getOwnerDb().onlinePaymentSettings.findUnique({ where: { gymId: w.gymA.id } })).toBeNull();
  });
});

describe("listOnlinePurchases", () => {
  const as = async (u: { id: string; email: string | null }) => (await resolveTenant({ id: u.id, name: "x", email: u.email ?? "", isSuperAdmin: false }, "gym-a"))!;

  it("lists open purchases, and problems (failed, expired, received but not applied)", async () => {
    const open = await purchase(5 * 60_000);
    const stuck = await purchase(30 * 60_000);
    await getOwnerDb().onlinePlanPurchase.update({ where: { id: stuck.id }, data: { applyError: "Plan was archived" } });
    const failed = await purchase(40 * 60_000);
    await getOwnerDb().onlinePlanPurchase.update({ where: { id: failed.id }, data: { status: "FAILED", failureReason: "Card declined" } });
    const expired = await purchase(50 * 60_000);
    await getOwnerDb().onlinePlanPurchase.update({ where: { id: expired.id }, data: { status: "EXPIRED" } });
    const owner = await as(w.users.ownerA);
    const ids = async (status: "open" | "problem" | "all") => (await listOnlinePurchases(owner, { status, page: 1 })).rows.map((r) => r.id);
    expect(await ids("open")).toEqual([open.id, stuck.id]);
    expect(await ids("problem")).toEqual([stuck.id, failed.id, expired.id]);
    const all = await listOnlinePurchases(owner, { status: "all", page: 1 });
    expect(all.rows.find((r) => r.id === stuck.id)).toEqual(expect.objectContaining({ memberName: expect.any(String), planName: "6 Months", totalMinor: 900000, status: "CREATED", testMode: true, applyError: "Plan was archived" }));
    expect(all.counts).toEqual(expect.objectContaining({ open: 2, problem: 3 }));
  });

  it("needs payments.record", async () => {
    const db = getOwnerDb();
    const u = await db.user.create({ data: { email: "trainer@jobs.test", name: "Trainer", passwordHash: "$argon2id$placeholder" } });
    await db.staffMember.create({ data: { gymId: w.gymA.id, userId: u.id, role: "TRAINER" } });
    const trainer = await as(u);
    await expect(listOnlinePurchases(trainer, { status: "all", page: 1 })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
