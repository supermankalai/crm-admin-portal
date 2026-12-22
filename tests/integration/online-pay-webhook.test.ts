import { createHmac } from "node:crypto";
import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { appDb } from "@/server/db/client";
import { UnauthenticatedError } from "@/server/errors";
import { setRazorpayFactory } from "@/server/razorpay/client";
import { payLinkPath } from "@/server/services/online-pay/link";
import { startPurchase } from "@/server/services/online-pay/purchases";
import { secretCrypto } from "@/server/services/online-pay/settings";
import { confirmCheckout, handleRazorpayWebhook, loadPayPage } from "@/server/services/online-pay/webhook";
import { resolveMemberContext, type MemberContext } from "@/server/tenant/member";
import { FakeRazorpay } from "../support/fake-razorpay";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Razorpay's webhook, the payment page and its signed reply. Nothing is written for unsigned input. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const rzp = new FakeRazorpay();
const hex = (secret: string, msg: string) => createHmac("sha256", secret).update(msg).digest("hex");
let w: World;
let alice: MemberContext;
let planA = "";
const aliceUser = createId();

async function connect(gymId: string, n: string) {
  const c = secretCrypto(gymId);
  await getOwnerDb().onlinePaymentSettings.upsert({
    where: { gymId },
    create: { gymId, keyId: `rzp_test_key${n}xx`, keySecretEnc: c.encKey(`key-secret-${n}`), webhookSecretEnc: c.encHook(`hook-secret-${n}`), testMode: true, enabled: true },
    update: { keyId: `rzp_test_key${n}xx`, keySecretEnc: c.encKey(`key-secret-${n}`), webhookSecretEnc: c.encHook(`hook-secret-${n}`), enabled: true, prevKeyId: null, prevKeySecretEnc: null, prevWebhookSecretEnc: null, prevRetireAt: null, lastWebhookAt: null },
  });
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const p = await db.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", currency: "INR", timezone: "UTC", taxRateBps: 0 } });
    await db.gymSubscription.create({ data: { gymId: g.id, planId: p.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
    await db.gymCounter.create({ data: { gymId: g.id, key: "invoice", value: 0 } });
  }
  planA = (await db.membershipPlan.create({ data: { gymId: w.gymA.id, name: "6 Months", type: "MONTHLY", priceMinor: 900000, durationDays: 180, sellOnline: true } })).id;
  await db.user.create({ data: { id: aliceUser, email: "alice.app@test.example", name: "Alice", passwordHash: "$argon2id$placeholder" } });
  await db.memberAccount.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, userId: aliceUser } });
  await connect(w.gymA.id, "a");
  await connect(w.gymB.id, "b");
  alice = (await resolveMemberContext({ id: aliceUser, name: "Alice", email: "", isSuperAdmin: false }, { slug: "gym-a" }))!;
  setRazorpayFactory(rzp.factory);
});

beforeEach(async () => {
  rzp.reset();
  const db = getOwnerDb();
  await db.onlinePlanPurchase.deleteMany({});
  await db.payment.deleteMany({});
  await db.invoice.deleteMany({});
  await db.membership.deleteMany({});
  await connect(w.gymA.id, "a");
});

afterAll(async () => {
  setRazorpayFactory(null);
  await appDb.$disconnect();
  await disconnectAll();
});

const event = (name: string, payment: object) => JSON.stringify({ entity: "event", event: name, payload: { payment: { entity: payment } } });
const purchase = async () => {
  const { purchaseId } = await startPurchase(alice, { planId: planA }, meta);
  const row = await getOwnerDb().onlinePlanPurchase.findUniqueOrThrow({ where: { id: purchaseId } });
  return row;
};
const settingsA = () => getOwnerDb().onlinePaymentSettings.findUniqueOrThrow({ where: { gymId: w.gymA.id } });

describe("webhook", () => {
  it("rejects bad signature, and writes nothing", async () => {
    const p = await purchase();
    const body = event("payment.captured", rzp.pay(p.orderId));
    await expect(handleRazorpayWebhook(w.gymA.id, body, "nope")).rejects.toBeInstanceOf(UnauthenticatedError);
    await expect(handleRazorpayWebhook(w.gymA.id, body, null)).rejects.toBeInstanceOf(UnauthenticatedError);
    expect((await settingsA()).lastWebhookAt).toBeNull();
    expect(await getOwnerDb().membership.count()).toBe(0);
  });

  it("refuses gym A's secret posted to gym B's address", async () => {
    const p = await purchase();
    const body = event("payment.captured", rzp.pay(p.orderId));
    await expect(handleRazorpayWebhook(w.gymB.id, body, hex("hook-secret-a", body))).rejects.toBeInstanceOf(UnauthenticatedError);
  });

  it("ignores other gym's order, even when correctly signed for its own address", async () => {
    const p = await purchase();
    const body = event("payment.captured", rzp.pay(p.orderId));
    expect(await handleRazorpayWebhook(w.gymB.id, body, hex("hook-secret-b", body))).toEqual({ handled: "ignored" });
    expect(await getOwnerDb().membership.count()).toBe(0);
  });

  it("payment.captured completes the purchase, once even when sent twice", async () => {
    const p = await purchase();
    const body = event("payment.captured", rzp.pay(p.orderId));
    expect(await handleRazorpayWebhook(w.gymA.id, body, hex("hook-secret-a", body))).toEqual({ handled: "paid" });
    await handleRazorpayWebhook(w.gymA.id, body, hex("hook-secret-a", body));
    expect((await getOwnerDb().onlinePlanPurchase.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("PAID");
    expect(await getOwnerDb().payment.count()).toBe(1);
    expect((await settingsA()).lastWebhookAt).not.toBeNull();
  });

  it("payment.failed records the reason", async () => {
    const p = await purchase();
    const body = event("payment.failed", rzp.pay(p.orderId, { status: "failed", error_description: "Bank declined" }));
    await handleRazorpayWebhook(w.gymA.id, body, hex("hook-secret-a", body));
    expect(await getOwnerDb().onlinePlanPurchase.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ status: "FAILED", failureReason: "Bank declined" });
  });

  it("accepts the previous webhook secret while it is kept", async () => {
    const p = await purchase();
    const s = await settingsA();
    const c = secretCrypto(w.gymA.id);
    await getOwnerDb().onlinePaymentSettings.update({
      where: { gymId: w.gymA.id },
      data: { prevKeyId: s.keyId, prevKeySecretEnc: s.keySecretEnc, prevWebhookSecretEnc: s.webhookSecretEnc, prevRetireAt: new Date(Date.now() + 3_600_000), keyId: "rzp_live_newkey1", keySecretEnc: c.encKey("k2-secret"), webhookSecretEnc: c.encHook("h2-secret") },
    });
    const body = event("payment.captured", rzp.pay(p.orderId));
    expect(await handleRazorpayWebhook(w.gymA.id, body, hex("hook-secret-a", body))).toEqual({ handled: "paid" });
  });
});

describe("payment page and its signed reply", () => {
  const linkParams = (purchaseId: string, gymId = w.gymA.id, memberId = w.memberA.id) => {
    const qs = payLinkPath(purchaseId, gymId, memberId).split("?")[1];
    return Object.fromEntries(new URLSearchParams(qs));
  };

  it("shows the purchase for a valid link, and never the secret", async () => {
    const p = await purchase();
    const page = await loadPayPage(p.id, new URLSearchParams(linkParams(p.id)));
    expect(page).toMatchObject({ kind: "pay", keyId: "rzp_test_keyaxx", orderId: p.orderId, amountMinor: 900000, planName: "6 Months", gymName: "Gym A", testMode: true });
    expect(JSON.stringify(page)).not.toContain("key-secret");
  });

  it("pay link tamper: page and reply refuse", async () => {
    const p = await purchase();
    const bad = { ...linkParams(p.id), m: w.memberB.id };
    expect(await loadPayPage(p.id, new URLSearchParams(bad))).toEqual({ kind: "expired" });
    const pay = rzp.pay(p.orderId);
    const sig = hex("key-secret-a", `${p.orderId}|${pay.id}`);
    await expect(confirmCheckout(p.id, { ...bad, razorpay_order_id: p.orderId, razorpay_payment_id: pay.id, razorpay_signature: sig })).rejects.toThrow();
    expect(await getOwnerDb().membership.count()).toBe(0);
  });

  it("a reply with a bad signature writes nothing", async () => {
    const p = await purchase();
    const pay = rzp.pay(p.orderId);
    await expect(confirmCheckout(p.id, { ...linkParams(p.id), razorpay_order_id: p.orderId, razorpay_payment_id: pay.id, razorpay_signature: "bad" })).rejects.toThrow();
    expect(await getOwnerDb().membership.count()).toBe(0);
  });

  it("money received but not applied: the member gets a plain message, and the page doesn't offer Pay again", async () => {
    const p = await purchase();
    const pay = rzp.pay(p.orderId, { amount: 1 }); // wrong amount: can't be applied
    const sig = hex("key-secret-a", `${p.orderId}|${pay.id}`);
    const r = await confirmCheckout(p.id, { ...linkParams(p.id), razorpay_order_id: p.orderId, razorpay_payment_id: pay.id, razorpay_signature: sig });
    expect(r).toEqual({ status: "RECEIVED", message: "Payment received. We'll let you know when your plan is active." });
    expect(await loadPayPage(p.id, new URLSearchParams(linkParams(p.id)))).toEqual({ kind: "received", planName: "6 Months" });
  });

  it("a signed reply completes the purchase", async () => {
    const p = await purchase();
    const pay = rzp.pay(p.orderId);
    const sig = hex("key-secret-a", `${p.orderId}|${pay.id}`);
    const r = await confirmCheckout(p.id, { ...linkParams(p.id), razorpay_order_id: p.orderId, razorpay_payment_id: pay.id, razorpay_signature: sig });
    expect(r.status).toBe("PAID");
    expect(r.message).toMatch(/^Paid\. Your 6 Months plan starts /);
    expect(await loadPayPage(p.id, new URLSearchParams(linkParams(p.id)))).toMatchObject({ kind: "paid" });
  });
});
