import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, fromDateString, localDate, localDateTime } from "@/domain/dates";
import { getRevenueCard } from "@/server/services/desk-revenue";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);
const firstOfMonth = (d: string) => `${d.slice(0, 8)}01`;

let w: World;
let ownerA: TenantContext;
let deskA: TenantContext;
let planId: string;
let invoiceNo = 0;

async function member(gymId: string, name: string) {
  const id = createId();
  const n = await getOwnerDb().member.count({ where: { gymId } });
  await getOwnerDb().member.create({ data: { id, gymId, memberNumber: 300 + n, firstName: name, lastName: "Test", checkInCode: `R${id.slice(0, 9).toUpperCase()}` } });
  return id;
}

/** A paid invoice: for a membership starting on `start` when given, else an "other" charge. */
async function pay(gymId: string, memberId: string, amountMinor: number, at: Date, opts: { start?: string; isTest?: boolean } = {}) {
  invoiceNo += 1;
  let membershipId: string | null = null;
  if (opts.start) {
    membershipId = createId();
    await getOwnerDb().membership.create({ data: { id: membershipId, gymId, memberId, planId, startDate: fromDateString(opts.start), endDate: fromDateString(addDays(opts.start, 29)), priceMinor: amountMinor } });
  }
  const invoiceId = createId();
  await getOwnerDb().invoice.create({
    data: { id: invoiceId, gymId, number: invoiceNo, description: "Charge", memberId, membershipId, status: "PAID", currency: "INR", subtotalMinor: amountMinor, taxMinor: 0, totalMinor: amountMinor, amountPaidMinor: amountMinor, issuedAt: at, dueDate: fromDateString(localDate(at, TZ)), isTest: opts.isTest ?? false },
  });
  const p = await getOwnerDb().payment.create({
    data: { gymId, memberId, invoiceId, amountMinor, currency: "INR", method: "CASH", receivedAt: at, recordedById: gymId === w.gymA.id ? w.staff.ownerA.id : w.staff.ownerB.id, isTest: opts.isTest ?? false },
  });
  return p.id;
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const owner = getOwnerDb();
  const test = await owner.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await owner.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ } });
    await owner.gymSubscription.create({ data: { gymId: g.id, planId: test.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  planId = (await owner.membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 150_000, durationDays: 30 } })).id;
  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  deskA = (await resolveTenant(u(w.users.deskA), "gym-a"))!;

  const t = today();
  const thisFirst = firstOfMonth(t);
  const lastFirst = firstOfMonth(addDays(thisFirst, -1));
  const twoBack = firstOfMonth(addDays(lastFirst, -1));
  const noonThisMonth = localDateTime(thisFirst, "12:00", TZ);
  const noonLastMonth = localDateTime(lastFirst, "12:00", TZ);

  const priya = await member(w.gymA.id, "Priya");
  const arjun = await member(w.gymA.id, "Arjun");
  // Priya first joined two months ago, so this month's membership is a renewal.
  await pay(w.gymA.id, priya, 150_000, localDateTime(twoBack, "12:00", TZ), { start: twoBack });
  await pay(w.gymA.id, priya, 150_000, noonThisMonth, { start: thisFirst });
  // Arjun joins this month: new.
  await pay(w.gymA.id, arjun, 150_000, noonThisMonth, { start: thisFirst });
  // An "other" charge this month, partly refunded.
  const other = await pay(w.gymA.id, arjun, 20_000, noonThisMonth);
  await getOwnerDb().refund.create({ data: { gymId: w.gymA.id, paymentId: other, amountMinor: 5_000, reason: "Overcharged", refundedAt: noonThisMonth, recordedById: w.staff.ownerA.id } });
  // A test payment this month never counts.
  await pay(w.gymA.id, arjun, 999_000, noonThisMonth, { isTest: true });
  // Last month, on its 1st: one membership payment.
  await pay(w.gymA.id, priya, 100_000, noonLastMonth, { start: lastFirst });
  // Gym B's money never shows in gym A.
  const bob = await member(w.gymB.id, "Bob");
  await getOwnerDb().payment.create({ data: { gymId: w.gymB.id, memberId: bob, amountMinor: 777_000, currency: "INR", method: "CASH", receivedAt: noonThisMonth, recordedById: w.staff.ownerB.id } });
});

afterAll(async () => {
  await disconnectAll();
});

describe("Desk revenue card", () => {
  it("compares this month with the same days of last month, net of refunds, without test payments", async () => {
    const r = (await getRevenueCard(ownerA))!;
    expect(r.compare.net).toBe(150_000 + 150_000 + 20_000 - 5_000);
    expect(r.compare.lastSameSpan).toBe(100_000);
    expect(r.compare.diff).toBe(215_000);
    expect(r.thisDaily[0]).toBe(315_000);
    expect(r.thisDaily).toHaveLength(Number(today().slice(8, 10)));
  });

  it("splits what was sold and new members from renewals", async () => {
    const r = (await getRevenueCard(ownerA))!;
    const kinds = Object.fromEntries(r.breakdown.map((b) => [b.key, b]));
    expect(kinds.memberships).toMatchObject({ now: 300_000, before: 100_000 });
    expect(kinds.other).toMatchObject({ now: 15_000, before: 0 });
    expect(kinds.shop).toBeUndefined();
    expect(r.memberships.new).toEqual({ amount: 150_000, people: 1 });
    expect(r.memberships.renewal).toEqual({ amount: 150_000, people: 1 });
  });

  it("has 12 months, ending with this month", async () => {
    const r = (await getRevenueCard(ownerA))!;
    expect(r.months).toHaveLength(12);
    expect(r.months[11]).toEqual({ month: firstOfMonth(today()), net: 315_000 });
    expect(r.months[10].net).toBe(100_000);
  });

  it("is only for staff who see money figures", async () => {
    expect(await getRevenueCard(deskA)).toBeNull();
  });
});
