import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { appDb } from "@/server/db/client";
import { decryptField } from "@/server/crypto";
import { FeatureNotInPlanError, ForbiddenError, GymReadOnlyError, ValidationError } from "@/server/errors";
import { RazorpayError, setRazorpayFactory, type RazorpayApi } from "@/server/razorpay/client";
import { createMembershipPlan, updateMembershipPlan } from "@/server/services/membership-plans";
import { disconnectRazorpay, getOnlinePaySettings, saveRazorpayKeys, setOnlinePayEnabled } from "@/server/services/online-pay/settings";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Owner settings: Razorpay keys (checked, encrypted), the switch, and "Sell online" per plan. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const KEYS = { keyId: "rzp_test_abc123", keySecret: "secret-one-1a2b", webhookSecret: "hook-secret-one" };
const plan = { name: "6 Months", description: null, type: "MONTHLY" as const, price: 900000, durationDays: 180, classCredits: null, allowFreeze: false, maxFreezeDays: 0, cancellationNoticeDays: 0, cancellationFee: 0, isActive: true };

let w: World;
let ownerA: TenantContext;
let deskA: TenantContext;
let refuseKeys = false;
const verified: string[] = [];

const fake = (keys: { keyId: string }): RazorpayApi => ({
  async verifyKeys() {
    if (refuseKeys) throw new RazorpayError("Razorpay didn't accept these keys. Check the Key ID and Key Secret.", 401);
    verified.push(keys.keyId);
  },
  createOrder: async () => ({ id: "order_x", amount: 0, currency: "INR" }),
  orderPayments: async () => [],
  capture: async () => { throw new Error("not used"); },
});

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const p = await db.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", currency: "INR" } });
    await db.gymSubscription.create({ data: { gymId: g.id, planId: p.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  deskA = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  setRazorpayFactory(fake);
});

afterEach(() => {
  refuseKeys = false;
});

afterAll(async () => {
  setRazorpayFactory(null);
  await appDb.$disconnect();
  await disconnectAll();
});

const row = () => getOwnerDb().onlinePaymentSettings.findUnique({ where: { gymId: w.gymA.id } });
const withoutFeature = (ctx: TenantContext): TenantContext => ({ ...ctx, plan: ctx.plan && { ...ctx.plan, features: { ...ctx.plan.features, onlinePayments: false } } });

describe("Razorpay keys", () => {
  it("refuses keys Razorpay doesn't accept, and stores nothing", async () => {
    refuseKeys = true;
    await expect(saveRazorpayKeys(ownerA, KEYS, meta)).rejects.toBeInstanceOf(ValidationError);
    expect(await row()).toBeNull();
  });

  it("checks good keys with Razorpay, then stores the secrets encrypted", async () => {
    await saveRazorpayKeys(ownerA, KEYS, meta);
    expect(verified).toContain("rzp_test_abc123");
    const r = (await row())!;
    expect(r.keySecretEnc).not.toContain(KEYS.keySecret);
    expect(r.webhookSecretEnc).not.toContain(KEYS.webhookSecret);
    expect(decryptField(r.keySecretEnc, { gymId: w.gymA.id, model: "OnlinePaymentSettings", field: "keySecret", recordId: w.gymA.id })).toBe(KEYS.keySecret);
    expect(r.testMode).toBe(true);
    const view = await getOnlinePaySettings(ownerA);
    expect(view).toMatchObject({ featureOn: true, currencyOk: true, connected: true, keyId: "rzp_test_abc123", secretLast4: "1a2b", testMode: true, enabled: false, problem: "plans" });
    expect(view.webhookUrl).toMatch(new RegExp(`/api/razorpay/webhook/${w.gymA.id}$`));
    expect(JSON.stringify(view)).not.toContain(KEYS.keySecret);
  });

  it("keeps the old keys when they're replaced while an order is open", async () => {
    const planId = (await getOwnerDb().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Open order plan", type: "MONTHLY", priceMinor: 100000, durationDays: 30 } })).id;
    const created = new Date();
    await getOwnerDb().onlinePlanPurchase.create({
      data: { gymId: w.gymA.id, memberId: w.memberA.id, planId, planName: "x", durationDays: 30, subtotalMinor: 100000, taxMinor: 0, totalMinor: 100000, currency: "INR", startDate: new Date("2027-01-15"), keyId: KEYS.keyId, orderId: "order_open", testMode: true, createdAt: created },
    });
    await saveRazorpayKeys(ownerA, { keyId: "rzp_live_def456", keySecret: "secret-two-9z9z", webhookSecret: "hook-secret-two" }, meta);
    const r = (await row())!;
    expect(r).toMatchObject({ keyId: "rzp_live_def456", testMode: false, prevKeyId: KEYS.keyId });
    expect(r.prevKeySecretEnc).toBeTruthy();
    expect(r.prevRetireAt!.getTime()).toBeGreaterThanOrEqual(created.getTime() + 24 * 3_600_000 - 1000);
  });

  it("refuses a second change while both the current and the previous keys have open orders", async () => {
    const planId = (await getOwnerDb().membershipPlan.findFirstOrThrow({ where: { gymId: w.gymA.id, name: "Open order plan" } })).id;
    await getOwnerDb().onlinePlanPurchase.create({
      data: { gymId: w.gymA.id, memberId: w.memberA.id, planId, planName: "x", durationDays: 30, subtotalMinor: 100000, taxMinor: 0, totalMinor: 100000, currency: "INR", startDate: new Date("2027-01-15"), keyId: "rzp_live_def456", orderId: "order_open2", testMode: false },
    });
    const third = { keyId: "rzp_live_ghi789", keySecret: "secret-three-3c3c", webhookSecret: "hook-secret-three" };
    await expect(saveRazorpayKeys(ownerA, third, meta)).rejects.toBeInstanceOf(ValidationError);
    await expect(disconnectRazorpay(ownerA, meta)).rejects.toBeInstanceOf(ValidationError);
    expect(await row()).toMatchObject({ keyId: "rzp_live_def456", prevKeyId: KEYS.keyId });
    await getOwnerDb().onlinePlanPurchase.delete({ where: { gymId_orderId: { gymId: w.gymA.id, orderId: "order_open2" } } });
  });

  it("disconnecting with an open order keeps the keys aside and switches off", async () => {
    await disconnectRazorpay(ownerA, meta);
    const r = (await row())!;
    // The open order was made with the first (test) keys, so those stay aside; the unused live keys go.
    expect(r).toMatchObject({ enabled: false, keyId: "", prevKeyId: KEYS.keyId });
    expect((await getOnlinePaySettings(ownerA)).connected).toBe(false);
    // Connect again for the rest of the tests.
    await saveRazorpayKeys(ownerA, KEYS, meta);
  });

  it("never writes a secret into the audit log", async () => {
    const rows = await getOwnerDb().auditLog.findMany({ where: { gymId: w.gymA.id }, select: { changes: true } });
    expect(rows.length).toBeGreaterThan(0);
    const text = JSON.stringify(rows);
    for (const secret of ["secret-one", "secret-two", "hook-secret"]) expect(text).not.toContain(secret);
  });

  it("is for owners on plans with online payments, and not in support sessions", async () => {
    await expect(saveRazorpayKeys(deskA, KEYS, meta)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getOnlinePaySettings(deskA)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveRazorpayKeys(withoutFeature(ownerA), KEYS, meta)).rejects.toBeInstanceOf(FeatureNotInPlanError);
    await expect(setOnlinePayEnabled({ ...ownerA, supportSessionId: "s1" }, true, meta)).rejects.toBeInstanceOf(GymReadOnlyError);
  });
});

describe("the switch and Sell online", () => {
  it("can't be turned on until a plan is ticked", async () => {
    await expect(setOnlinePayEnabled(ownerA, true, meta)).rejects.toThrow('Tick "Sell online" on at least one plan');
  });

  it("refuses to tick trial-like problems: a total under ₹1", async () => {
    await expect(createMembershipPlan(ownerA, { ...plan, name: "Tiny", price: 50, sellOnline: true }, meta)).rejects.toBeInstanceOf(ValidationError);
  });

  it("an inactive plan is saved unticked", async () => {
    const p = (await createMembershipPlan(ownerA, { ...plan, name: "Paused", isActive: false, sellOnline: true }, meta))!;
    expect((await getOwnerDb().membershipPlan.findUniqueOrThrow({ where: { id: p.id } })).sellOnline).toBe(false);
  });

  it("turns on once a plan is ticked, and leaving sellOnline out keeps the tick", async () => {
    const p = (await createMembershipPlan(ownerA, { ...plan, sellOnline: true }, meta))!;
    await updateMembershipPlan(ownerA, p.id, { ...plan, price: 950000 }, meta);
    expect((await getOwnerDb().membershipPlan.findUniqueOrThrow({ where: { id: p.id } })).sellOnline).toBe(true);
    await setOnlinePayEnabled(ownerA, true, meta);
    expect((await getOnlinePaySettings(ownerA)).enabled).toBe(true);
  });

  it("is refused for gyms that don't charge in rupees", async () => {
    await setOnlinePayEnabled(ownerA, false, meta);
    const usd = { ...ownerA, gym: { ...ownerA.gym, currency: "USD" } };
    await expect(setOnlinePayEnabled(usd, true, meta)).rejects.toThrow("Online payment works for gyms that charge in rupees (INR)");
  });
});
