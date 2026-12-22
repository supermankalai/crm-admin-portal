import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { can } from "@/domain/permissions";
import { createTwoGyms, type World } from "../support/fixtures";
import { asApp, disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Online plan payment tables: tenant isolation, no member access, the owner lookup, the payment CHECK. */

let w: World;
const planId = createId();
const alice = createId();

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  await db.membershipPlan.create({ data: { id: planId, gymId: w.gymA.id, name: "6 Months", type: "MONTHLY", priceMinor: 900000, durationDays: 180, sellOnline: true } });
  await db.user.create({ data: { id: alice, email: "alice.app@test.example", name: "Alice", passwordHash: "$argon2id$placeholder" } });
  await db.memberAccount.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, userId: alice } });
  await db.onlinePlanPurchase.create({
    data: { gymId: w.gymA.id, memberId: w.memberA.id, planId, planName: "6 Months", durationDays: 180, subtotalMinor: 900000, taxMinor: 0, totalMinor: 900000, currency: "INR", startDate: new Date("2027-01-15"), keyId: "rzp_test_abc123", orderId: "order_1", testMode: true },
  });
});

afterAll(disconnectAll);

const owner = (gymId: string) => asApp({}, (tx) => tx.$queryRaw<{ user_id: string }[]>`SELECT user_id FROM app_online_pay_owner(${gymId})`);
const settings = (gymId: string) =>
  getOwnerDb().onlinePaymentSettings.create({ data: { gymId, keyId: "rzp_test_abc123", keySecretEnc: "v1.x", webhookSecretEnc: "v1.y", testMode: true } });

describe("online payments data access", () => {
  it("gym B's owner can't read gym A's settings or purchases", async () => {
    await settings(w.gymA.id);
    const asB = { userId: w.users.ownerB.id, gymId: w.gymB.id };
    expect(await asApp(asB, (tx) => tx.onlinePaymentSettings.count())).toBe(0);
    expect(await asApp(asB, (tx) => tx.onlinePlanPurchase.count())).toBe(0);
    const asA = { userId: w.users.ownerA.id, gymId: w.gymA.id };
    expect(await asApp(asA, (tx) => tx.onlinePaymentSettings.count())).toBe(1);
    expect(await asApp(asA, (tx) => tx.onlinePlanPurchase.count())).toBe(1);
  });

  it("a member reads neither table", async () => {
    const asAlice = { userId: alice, gymId: w.gymA.id, memberId: w.memberA.id };
    expect(await asApp(asAlice, (tx) => tx.onlinePaymentSettings.count())).toBe(0);
    expect(await asApp(asAlice, (tx) => tx.onlinePlanPurchase.count())).toBe(0);
  });

  it("the owner lookup answers only for gyms with online payments set up", async () => {
    expect(await owner(w.gymB.id)).toEqual([]);
    expect((await owner(w.gymA.id)).map((r) => r.user_id)).toEqual([w.users.ownerA.id]);
    expect(await owner("nope")).toEqual([]);
  });

  it("the owner lookup skips owners who were removed", async () => {
    await settings(w.gymB.id);
    await getOwnerDb().staffMember.update({ where: { id: w.staff.ownerB.id }, data: { status: "REMOVED" } });
    try {
      expect(await owner(w.gymB.id)).toEqual([]);
    } finally {
      await getOwnerDb().staffMember.update({ where: { id: w.staff.ownerB.id }, data: { status: "ACTIVE" } });
    }
  });

  it("the app role may call the lookup, as anyone", async () => {
    const rows = await asApp({}, (tx) => tx.$queryRaw<{ user_id: string }[]>`SELECT user_id FROM app_online_pay_owner(${w.gymA.id})`);
    expect(rows.map((r) => r.user_id)).toEqual([w.users.ownerA.id]);
  });

  it("only online payments may have no staff member recording them", async () => {
    const base = { gymId: w.gymA.id, memberId: w.memberA.id, amountMinor: 100, currency: "INR", receivedAt: new Date(), recordedById: null };
    await expect(getOwnerDb().payment.create({ data: { ...base, method: "CASH" } })).rejects.toThrow(/Payment_recorded_by/);
    await expect(getOwnerDb().payment.create({ data: { ...base, method: "ONLINE", reference: "pay_1" } })).resolves.toMatchObject({ method: "ONLINE" });
  });

  it("only owners manage online payments", () => {
    expect(can("OWNER", "payments.online.manage")).toBe(true);
    expect(can("MANAGER", "payments.online.manage")).toBe(false);
    expect(can("FRONT_DESK", "payments.online.manage")).toBe(false);
  });
});
