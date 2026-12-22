import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, localDate, toDateString } from "@/domain/dates";
import { appDb } from "@/server/db/client";
import { PlanLimitError, ValidationError } from "@/server/errors";
import { setRazorpayFactory } from "@/server/razorpay/client";
import { sellMembership } from "@/server/services/billing/sell";
import { completePurchase, keysFor, reconcilePurchase } from "@/server/services/online-pay/complete";
import { listOnlinePlans, purchaseStatus, startPurchase } from "@/server/services/online-pay/purchases";
import { secretCrypto } from "@/server/services/online-pay/settings";
import { resolveMemberContext, type MemberContext } from "@/server/tenant/member";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { FakeRazorpay } from "../support/fake-razorpay";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Online purchases: listing, starting, and exactly-once completion (money received always wins). */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const rzp = new FakeRazorpay();
let w: World;
let alice: MemberContext;
let ownerA: TenantContext;
let sixMonths = "";
let monthly = "";
const aliceUser = createId();
const today = () => localDate(new Date(), "UTC");

async function connect(gymId: string, keyId = "rzp_test_abc123", enabled = true) {
  const c = secretCrypto(gymId);
  await getOwnerDb().onlinePaymentSettings.upsert({
    where: { gymId },
    create: { gymId, keyId, keySecretEnc: c.encKey("key-secret-1"), webhookSecretEnc: c.encHook("hook-secret-1"), testMode: keyId.startsWith("rzp_test_"), enabled },
    update: { keyId, keySecretEnc: c.encKey("key-secret-1"), webhookSecretEnc: c.encHook("hook-secret-1"), testMode: keyId.startsWith("rzp_test_"), enabled, prevKeyId: null, prevKeySecretEnc: null, prevWebhookSecretEnc: null, prevRetireAt: null },
  });
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const p = await db.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  await db.platformPlan.update({ where: { id: p.id }, data: { maxMembers: 50 } });
  for (const g of [w.gymA, w.gymB]) {
    await db.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", currency: "INR", timezone: "UTC", taxRateBps: 0 } });
    await db.gymCounter.createMany({ data: [{ gymId: g.id, key: "invoice", value: 0 }] });
    await db.gymSubscription.create({ data: { gymId: g.id, planId: p.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  sixMonths = (await db.membershipPlan.create({ data: { gymId: w.gymA.id, name: "6 Months", type: "MONTHLY", priceMinor: 900000, durationDays: 180, sellOnline: true } })).id;
  monthly = (await db.membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 200000, durationDays: 30, sellOnline: true } })).id;
  await db.membershipPlan.create({ data: { gymId: w.gymA.id, name: "Not online", type: "MONTHLY", priceMinor: 100000, durationDays: 30 } });
  await db.user.create({ data: { id: aliceUser, email: "alice.app@test.example", name: "Alice Anand", passwordHash: "$argon2id$placeholder" } });
  await db.memberAccount.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, userId: aliceUser } });
  await connect(w.gymA.id);
  alice = (await resolveMemberContext({ id: aliceUser, name: "Alice Anand", email: "alice.app@test.example", isSuperAdmin: false }, { slug: "gym-a" }))!;
  ownerA = (await resolveTenant({ id: w.users.ownerA.id, name: "Owner A", email: "owner.a@test.example", isSuperAdmin: false }, "gym-a"))!;
  setRazorpayFactory(rzp.factory);
});

beforeEach(async () => {
  rzp.reset();
  const db = getOwnerDb();
  await db.onlinePlanPurchase.deleteMany({});
  await db.notification.deleteMany({});
  await db.payment.deleteMany({ where: { gymId: w.gymA.id } });
  await db.invoice.deleteMany({ where: { gymId: w.gymA.id } });
  await db.membership.deleteMany({ where: { gymId: w.gymA.id } });
  await db.member.update({ where: { id: w.memberA.id }, data: { prospect: false } });
  await db.membershipPlan.updateMany({ where: { id: { in: [sixMonths, monthly] } }, data: { sellOnline: true, isActive: true, deletedAt: null } });
  await connect(w.gymA.id);
});

afterAll(async () => {
  setRazorpayFactory(null);
  await appDb.$disconnect();
  await disconnectAll();
});

const sellAtDesk = async (planId: string, startDate: string) =>
  sellMembership(ownerA, { memberId: w.memberA.id, planId, startDate, payNow: "none", amount: "", amountMinor: null, method: "CASH", reference: null }, meta);
const purchaseRow = (id: string) => getOwnerDb().onlinePlanPurchase.findUniqueOrThrow({ where: { id } });
const orderOf = async (id: string) => (await purchaseRow(id)).orderId;
const complete = async (purchaseId: string, over = {}) => {
  const orderId = await orderOf(purchaseId);
  const payment = rzp.pay(orderId, over);
  return completePurchase(w.gymA.id, { orderId, payment, verifiedBy: "webhook" });
};

describe("listing plans", () => {
  it("lists ticked plans with their start date, the current plan first", async () => {
    const start = today();
    await sellAtDesk(monthly, start);
    const list = await listOnlinePlans(alice);
    expect(list.available).toBe(true);
    expect(list.testMode).toBe(true);
    expect(list.plans.map((p) => p.name)).toEqual(["Monthly", "6 Months"]);
    expect(list.plans[0]).toMatchObject({ current: true, totalMinor: 200000, currency: "INR", startDate: addDays(start, 30) });
  });

  it("is not available when the switch is off", async () => {
    await connect(w.gymA.id, "rzp_test_abc123", false);
    expect((await listOnlinePlans(alice)).available).toBe(false);
  });
});

describe("starting a purchase", () => {
  it("makes one Razorpay order per plan and reuses it on a double tap", async () => {
    const a = await startPurchase(alice, { planId: sixMonths }, meta);
    const b = await startPurchase(alice, { planId: sixMonths }, meta);
    expect(b.purchaseId).toBe(a.purchaseId);
    expect(rzp.orders.size).toBe(1);
    const order = [...rzp.orders.values()][0];
    expect(order).toMatchObject({ amount: 900000, currency: "INR", receipt: a.purchaseId, keyId: "rzp_test_abc123" });
    expect(order.notes).toMatchObject({ gymId: w.gymA.id, memberId: w.memberA.id, planId: sixMonths });
    expect(a.payUrl).toMatch(new RegExp(`/pay/${a.purchaseId}\\?`));
    const c = await startPurchase(alice, { planId: monthly }, meta);
    expect(c.purchaseId).not.toBe(a.purchaseId);
    expect(rzp.orders.size).toBe(2);
  });

  it("refuses plans that aren't sold online", async () => {
    const other = await getOwnerDb().membershipPlan.findFirstOrThrow({ where: { name: "Not online" } });
    await expect(startPurchase(alice, { planId: other.id }, meta)).rejects.toBeInstanceOf(ValidationError);
  });

  it("checks the member limit for a trial visitor before any order is made", async () => {
    const db = getOwnerDb();
    const p = await db.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
    await db.member.update({ where: { id: w.memberA.id }, data: { prospect: true } });
    // One real member already fills a limit of one.
    const other = await db.member.create({ data: { gymId: w.gymA.id, memberNumber: 99, firstName: "Full", lastName: "House", checkInCode: "FULL999999" } });
    await db.platformPlan.update({ where: { id: p.id }, data: { maxMembers: 1 } });
    try {
      const fresh = (await resolveMemberContext({ id: aliceUser, name: "Alice", email: "", isSuperAdmin: false }, { slug: "gym-a" }))!;
      await expect(startPurchase(fresh, { planId: sixMonths }, meta)).rejects.toBeInstanceOf(PlanLimitError);
      expect(rzp.orders.size).toBe(0);
    } finally {
      await db.platformPlan.update({ where: { id: p.id }, data: { maxMembers: 50 } });
      await db.member.delete({ where: { id: other.id } });
    }
  });
});

describe("completing", () => {
  it("completes once: membership, invoice and an online payment", async () => {
    const { purchaseId } = await startPurchase(alice, { planId: sixMonths }, meta);
    await complete(purchaseId);
    const row = await purchaseRow(purchaseId);
    expect(row.status).toBe("PAID");
    const payment = await getOwnerDb().payment.findUniqueOrThrow({ where: { id: row.paymentRecordId! } });
    expect(payment).toMatchObject({ method: "ONLINE", recordedById: null, isTest: true, amountMinor: 900000, reference: row.paymentId });
    const membership = await getOwnerDb().membership.findUniqueOrThrow({ where: { id: row.membershipId! } });
    expect(membership).toMatchObject({ isTest: true, planId: sixMonths });
    const invoice = await getOwnerDb().invoice.findUniqueOrThrow({ where: { id: row.invoiceId! } });
    expect(invoice).toMatchObject({ status: "PAID", totalMinor: 900000, isTest: true });
    const notes = await getOwnerDb().notification.findMany({ select: { type: true, recipientUserId: true, title: true } });
    expect(notes).toContainEqual(expect.objectContaining({ type: "ONLINE_PAYMENT_RECEIVED", recipientUserId: aliceUser, title: "Payment received" }));
    expect(notes).toContainEqual(expect.objectContaining({ type: "ONLINE_PAYMENT_ATTENTION", recipientUserId: w.users.ownerA.id, title: "Alice Anand renewed online" }));
    expect(notes).toContainEqual(expect.objectContaining({ type: "ONLINE_PAYMENT_ATTENTION", recipientUserId: w.users.deskA.id }));
    expect((await purchaseStatus(alice, purchaseId)).message).toBe(`Paid. Your 6 Months plan starts ${formatDay(toDateString(membership.startDate))}`);
  });

  it("concurrent completions apply once", async () => {
    const { purchaseId } = await startPurchase(alice, { planId: sixMonths }, meta);
    const orderId = await orderOf(purchaseId);
    const payment = rzp.pay(orderId);
    await Promise.all(Array.from({ length: 8 }, (_, i) => completePurchase(w.gymA.id, { orderId, payment, verifiedBy: i % 2 ? "webhook" : "checkout" }).catch(() => null)));
    expect(await getOwnerDb().membership.count({ where: { gymId: w.gymA.id } })).toBe(1);
    expect(await getOwnerDb().payment.count({ where: { gymId: w.gymA.id } })).toBe(1);
  });

  it("amount mismatch is not applied", async () => {
    const { purchaseId } = await startPurchase(alice, { planId: sixMonths }, meta);
    await expect(complete(purchaseId, { amount: 1 })).rejects.toThrow();
    const row = await purchaseRow(purchaseId);
    expect(row.status).toBe("CREATED");
    expect(row.applyError).toBeTruthy();
    expect(await getOwnerDb().membership.count({ where: { gymId: w.gymA.id } })).toBe(0);
    expect(await getOwnerDb().notification.count({ where: { type: "ONLINE_PAYMENT_ATTENTION", title: "Online payment not applied" } })).toBeGreaterThan(0);
  });

  it("overlap shifts start: the desk sold a plan after Pay", async () => {
    const { purchaseId } = await startPurchase(alice, { planId: sixMonths }, meta);
    await sellAtDesk(monthly, today());
    await complete(purchaseId);
    const row = await purchaseRow(purchaseId);
    const m = await getOwnerDb().membership.findUniqueOrThrow({ where: { id: row.membershipId! } });
    expect(toDateString(m.startDate)).toBe(addDays(today(), 30));
  });

  it("plan unticked still applies, at the price shown", async () => {
    const { purchaseId } = await startPurchase(alice, { planId: sixMonths }, meta);
    await getOwnerDb().membershipPlan.update({ where: { id: sixMonths }, data: { sellOnline: false, isActive: false, priceMinor: 1000000, deletedAt: new Date() } });
    await connect(w.gymA.id, "rzp_test_abc123", false);
    await complete(purchaseId);
    const row = await purchaseRow(purchaseId);
    expect(row.status).toBe("PAID");
    expect((await getOwnerDb().invoice.findUniqueOrThrow({ where: { id: row.invoiceId! } })).totalMinor).toBe(900000);
  });

  it("plan edited after Pay: the member gets the length they paid for", async () => {
    const { purchaseId } = await startPurchase(alice, { planId: sixMonths }, meta);
    await getOwnerDb().membershipPlan.update({ where: { id: sixMonths }, data: { durationDays: 90 } });
    await complete(purchaseId);
    const row = await purchaseRow(purchaseId);
    const m = await getOwnerDb().membership.findUniqueOrThrow({ where: { id: row.membershipId! } });
    expect(toDateString(m.endDate)).toBe(addDays(toDateString(m.startDate), 179));
    await getOwnerDb().membershipPlan.update({ where: { id: sixMonths }, data: { durationDays: 180 } });
  });

  it("completes with previous keys after replace", async () => {
    const { purchaseId } = await startPurchase(alice, { planId: sixMonths }, meta);
    const s = await getOwnerDb().onlinePaymentSettings.findUniqueOrThrow({ where: { gymId: w.gymA.id } });
    const c = secretCrypto(w.gymA.id);
    await getOwnerDb().onlinePaymentSettings.update({
      where: { gymId: w.gymA.id },
      data: { prevKeyId: s.keyId, prevKeySecretEnc: s.keySecretEnc, prevWebhookSecretEnc: s.webhookSecretEnc, prevRetireAt: new Date(Date.now() + 86_400_000), keyId: "rzp_live_new999", keySecretEnc: c.encKey("key-secret-2"), webhookSecretEnc: c.encHook("hook-secret-2"), testMode: false },
    });
    const after = await getOwnerDb().onlinePaymentSettings.findUniqueOrThrow({ where: { gymId: w.gymA.id } });
    expect(keysFor(w.gymA.id, after, "rzp_test_abc123")).toMatchObject({ keyId: "rzp_test_abc123", keySecret: "key-secret-1", webhookSecret: "hook-secret-1" });
    expect(keysFor(w.gymA.id, after, "rzp_live_new999")).toMatchObject({ keySecret: "key-secret-2" });
    expect(keysFor(w.gymA.id, after, "rzp_test_other")).toBeNull();
    rzp.pay(await orderOf(purchaseId));
    await reconcilePurchase(w.gymA.id, purchaseId);
    expect((await purchaseRow(purchaseId)).status).toBe("PAID");
    expect(rzp.calls.filter((x) => x.op === "orderPayments").map((x) => x.keyId)).toEqual(["rzp_test_abc123"]);
  });
});

describe("reconciling with Razorpay", () => {
  it("captures an authorized payment, then completes", async () => {
    const { purchaseId } = await startPurchase(alice, { planId: sixMonths }, meta);
    const p = rzp.pay(await orderOf(purchaseId), { status: "authorized" });
    await reconcilePurchase(w.gymA.id, purchaseId);
    expect(rzp.captured).toEqual([p.id]);
    expect((await purchaseRow(purchaseId)).status).toBe("PAID");
  });

  it("only failed payments mark it failed; a later captured one still applies, as an ordinary renewal", async () => {
    const { purchaseId } = await startPurchase(alice, { planId: sixMonths }, meta);
    const orderId = await orderOf(purchaseId);
    rzp.pay(orderId, { status: "failed", error_description: "Payment was declined" });
    await reconcilePurchase(w.gymA.id, purchaseId);
    expect(await purchaseRow(purchaseId)).toMatchObject({ status: "FAILED", failureReason: "Payment was declined" });
    expect((await purchaseStatus(alice, purchaseId)).status).toBe("FAILED");
    rzp.pay(orderId);
    await reconcilePurchase(w.gymA.id, purchaseId);
    expect((await purchaseRow(purchaseId)).status).toBe("PAID");
    // A retry after a failed attempt is an ordinary renewal, not a late payment (the order never expired).
    expect(await getOwnerDb().notification.count({ where: { title: "Late online payment" } })).toBe(0);
    expect(await getOwnerDb().notification.count({ where: { title: { endsWith: "renewed online" } } })).toBeGreaterThan(0);
  });

  it("paid twice: both applied back to back, staff told", async () => {
    const a = await startPurchase(alice, { planId: sixMonths }, meta);
    const b = await startPurchase(alice, { planId: monthly }, meta);
    await complete(a.purchaseId);
    await complete(b.purchaseId);
    const ms = await getOwnerDb().membership.findMany({ where: { gymId: w.gymA.id }, orderBy: { startDate: "asc" } });
    expect(ms).toHaveLength(2);
    expect(toDateString(ms[1].startDate)).toBe(addDays(toDateString(ms[0].endDate), 1));
    expect(await getOwnerDb().notification.count({ where: { title: "Paid twice online" } })).toBeGreaterThan(0);
  });

  it("another member can't read the purchase", async () => {
    const { purchaseId } = await startPurchase(alice, { planId: sixMonths }, meta);
    const bob = { ...alice, memberId: createId() };
    await expect(purchaseStatus(bob, purchaseId)).rejects.toThrow();
  });
});

function formatDay(d: string) {
  const [, m, day] = d.split("-").map(Number);
  return `${day} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]}`;
}
