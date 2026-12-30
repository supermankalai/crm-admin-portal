import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localDate } from "@/domain/dates";
import { ValidationError } from "@/server/errors";
import { listPayments } from "@/server/services/billing/queries";
import { sellMembership } from "@/server/services/billing/sell";
import { createMembershipPlan, updateMembershipPlan } from "@/server/services/membership-plans";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);

let w: World;
let ownerA: TenantContext;
let managerA: TenantContext;
let deskA: TenantContext;
let planId: string;
let memberSeq = 300;

const planInput = {
  name: "Monthly",
  description: null,
  type: "MONTHLY" as const,
  price: 250_000,
  durationDays: 30,
  classCredits: null,
  allowFreeze: false,
  maxFreezeDays: 0,
  cancellationNoticeDays: 0,
  cancellationFee: 0,
  isActive: true,
};

async function newMember() {
  const id = createId();
  memberSeq += 1;
  await getOwnerDb().member.create({ data: { id, gymId: w.gymA.id, memberNumber: memberSeq, firstName: "Disc", lastName: `M${memberSeq}`, checkInCode: `D${id.slice(0, 9).toUpperCase()}` } });
  return id;
}

const sale = async (discountMinor: number, discountReason: string | null = null) => ({
  memberId: await newMember(),
  planId,
  startDate: today(),
  payNow: "none" as const,
  amount: "",
  amountMinor: null,
  method: "CASH" as const,
  reference: null,
  discountMinor,
  discountReason,
});

const saleAudit = (membershipId: string) =>
  getOwnerDb().auditLog.findFirstOrThrow({ where: { gymId: w.gymA.id, action: "membership.sell", entityId: membershipId } }).then((a) => a.changes as Record<string, unknown>);

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const owner = getOwnerDb();
  const test = await owner.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await owner.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ, taxRateBps: 1800 } });
    await owner.gymSubscription.create({ data: { gymId: g.id, planId: test.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
    await owner.gymCounter.createMany({ data: [{ gymId: g.id, key: "member", value: 1 }, { gymId: g.id, key: "invoice", value: 0 }] });
  }
  const managerUser = await owner.user.create({ data: { email: "manager.disc@test.example", name: "Manager M", passwordHash: "$argon2id$x" } });
  await owner.staffMember.create({ data: { gymId: w.gymA.id, userId: managerUser.id, role: "MANAGER" } });
  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  deskA = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  managerA = (await resolveTenant(u(managerUser), "gym-a"))!;
  planId = (await createMembershipPlan(ownerA, { ...planInput, maxDiscountPct: 10 }, meta))!.id;
});

afterAll(async () => {
  await disconnectAll();
});

describe("a plan's discount limit", () => {
  it("is saved with the plan, kept when a caller leaves it out, and changed when sent", async () => {
    const read = () => getOwnerDb().membershipPlan.findUniqueOrThrow({ where: { id: planId }, select: { maxDiscountPct: true } }).then((p) => p.maxDiscountPct);
    expect(await read()).toBe(10);
    await updateMembershipPlan(ownerA, planId, planInput, meta);
    expect(await read()).toBe(10);
    await updateMembershipPlan(ownerA, planId, { ...planInput, maxDiscountPct: 15 }, meta);
    expect(await read()).toBe(15);
    await updateMembershipPlan(ownerA, planId, { ...planInput, maxDiscountPct: 10 }, meta);
    expect(await read()).toBe(10);
  });
});

describe("selling with a discount", () => {
  it("front desk can give up to the limit: taxed after the discount, recorded on the invoice and in the audit log", async () => {
    const r = await sellMembership(deskA, await sale(25_000, "Festival offer"), meta);
    const inv = await getOwnerDb().invoice.findUniqueOrThrow({ where: { id: r.invoiceId } });
    expect(inv).toMatchObject({ subtotalMinor: 225_000, discountMinor: 25_000, discountReason: "Festival offer", taxMinor: 40_500, totalMinor: 265_500 });
    const m = await getOwnerDb().membership.findUniqueOrThrow({ where: { id: r.membershipId } });
    expect(m.priceMinor).toBe(225_000);
    expect(await saleAudit(r.membershipId)).toMatchObject({ discountMinor: 25_000, discountPercent: "10%", discountAboveLimit: false, discountReason: "Festival offer" });
  });

  it("front desk can't go over the limit, and nothing is created", async () => {
    const before = await getOwnerDb().invoice.count({ where: { gymId: w.gymA.id } });
    const err = await sellMembership(deskA, await sale(25_001), meta).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.message).toMatch(/Monthly allows up to 10% \(₹250\)/);
    expect(err.fieldErrors?.discount).toBeTruthy();
    expect(await getOwnerDb().invoice.count({ where: { gymId: w.gymA.id } })).toBe(before);
  });

  it("owners and managers can go over the limit; the audit log marks it", async () => {
    for (const ctx of [ownerA, managerA]) {
      const r = await sellMembership(ctx, await sale(50_000), meta);
      expect(await saleAudit(r.membershipId)).toMatchObject({ discountMinor: 50_000, discountPercent: "20%", discountAboveLimit: true });
    }
  });

  it("a 100% discount (a free membership) gives a paid ₹0 invoice, whatever payment was chosen", async () => {
    for (const payNow of ["full", "none"] as const) {
      const r = await sellMembership(ownerA, { ...(await sale(250_000)), payNow }, meta);
      const inv = await getOwnerDb().invoice.findUniqueOrThrow({ where: { id: r.invoiceId } });
      expect(inv).toMatchObject({ subtotalMinor: 0, taxMinor: 0, totalMinor: 0, discountMinor: 250_000, status: "PAID", amountPaidMinor: 0 });
      expect(inv.paidAt).not.toBeNull();
      expect(await getOwnerDb().payment.count({ where: { invoiceId: r.invoiceId } })).toBe(0);
    }
  });

  it("no one can give more than the price", async () => {
    await expect(sellMembership(ownerA, await sale(250_001), meta)).rejects.toThrow(/more than the plan's price/);
  });

  it("a sale without a discount stays at the full price", async () => {
    const r = await sellMembership(deskA, await sale(0), meta);
    const inv = await getOwnerDb().invoice.findUniqueOrThrow({ where: { id: r.invoiceId } });
    expect(inv).toMatchObject({ subtotalMinor: 250_000, discountMinor: 0, discountReason: null, totalMinor: 295_000 });
    expect(await saleAudit(r.membershipId)).not.toHaveProperty("discountMinor");
  });

  it("Money shows the discounts given in the period, whatever the payment method filter", async () => {
    // Above: front desk 250, owner 500, manager 500. Refused sales and the full-price one add nothing.
    // Plus two free memberships (2 × 2,500) from the 100% test.
    const all = await listPayments(ownerA, {});
    expect(all.totals).toMatchObject({ discountsMinor: 625_000, discountedSales: 5 });
    expect((await listPayments(ownerA, { method: "CARD" })).totals).toMatchObject({ discountsMinor: 625_000, discountedSales: 5 });
  });
});
