import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, fromDateString, localDate, localDateTime, toDateString, type DateString } from "@/domain/dates";
import { ValidationError } from "@/server/errors";
import { memberSchema } from "@/lib/validation/members";
import { ForbiddenError } from "@/server/errors";
import { voidInvoice } from "@/server/services/billing/payments";
import { createMember } from "@/server/services/members/commands";
import { createMembershipPlan, updateMembershipPlan } from "@/server/services/membership-plans";
import { transferMembership, transferOptions, upgradeMembership, upgradeOptions } from "@/server/services/members/plan-change";
import { queueDailyReminders } from "@/server/services/whatsapp/queue";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);
const db = () => getOwnerDb();
const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });

let w: World;
let owner: TenantContext;
let desk: TenantContext;
let monthly: string;
let quarterly: string;
let cheap: string;
let seq = 500;

const pay = { payNow: "full" as const, amount: "", amountMinor: null, method: "CASH" as const, reference: null };
const up = { ...pay, credit: "UNUSED_DAYS" as const };
const none = { discountMinor: 0, discountReason: null };

async function newMember(first = "Priya") {
  const id = createId();
  seq += 1;
  await db().member.create({ data: { id, gymId: w.gymA.id, memberNumber: seq, firstName: first, lastName: `M${seq}`, checkInCode: `P${id.slice(0, 9).toUpperCase()}` } });
  return id;
}

/** Monthly ₹2,000 paid, started 12 days ago: 30 days long, 18 left today (today included). */
async function monthlyFor(memberId: string, over: { start?: DateString; end?: DateString; priceMinor?: number; paid?: boolean; planId?: string } = {}) {
  const start = over.start ?? addDays(today(), -12);
  const end = over.end ?? addDays(start, 29);
  const id = createId();
  await db().membership.create({ data: { id, gymId: w.gymA.id, memberId, planId: over.planId ?? monthly, startDate: fromDateString(start), endDate: fromDateString(end), priceMinor: over.priceMinor ?? 200_000 } });
  const counter = await db().gymCounter.update({ where: { gymId_key: { gymId: w.gymA.id, key: "invoice" } }, data: { value: { increment: 1 } } });
  const total = Math.round((over.priceMinor ?? 200_000) * 1.18);
  await db().invoice.create({
    data: {
      gymId: w.gymA.id, number: counter.value, description: "Monthly membership", memberId, membershipId: id, currency: "INR",
      subtotalMinor: over.priceMinor ?? 200_000, taxMinor: total - (over.priceMinor ?? 200_000), totalMinor: total,
      amountPaidMinor: over.paid === false ? 0 : total, status: over.paid === false ? "OPEN" : "PAID", issuedAt: new Date(), dueDate: fromDateString(start),
    },
  });
  return id;
}

const membership = (id: string) => db().membership.findUniqueOrThrow({ where: { id } });
const refuses = async (p: Promise<unknown>, text: string) => {
  const e = await p.then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(ValidationError);
  expect((e as Error).message).toContain(text);
};

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  await db().platformPlan.updateMany({ data: { maxMembers: 500 } });
  const test = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: TZ, taxRateBps: 1800 } });
  await db().gymSubscription.create({ data: { gymId: w.gymA.id, planId: test.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  await db().gymCounter.createMany({ data: [{ gymId: w.gymA.id, key: "member", value: 1000 }, { gymId: w.gymA.id, key: "invoice", value: 0 }] });
  monthly = (await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 200_000, durationDays: 30, allowFreeze: true, maxFreezeDays: 15, allowTransfer: true, transferFeeMinor: 50_000, transferMinDaysLeft: 15 } })).id;
  quarterly = (await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Quarterly", type: "QUARTERLY", priceMinor: 540_000, durationDays: 90, maxDiscountPct: 10 } })).id;
  cheap = (await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Student", type: "MONTHLY", priceMinor: 150_000, durationDays: 30 } })).id;
  owner = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  desk = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
});

afterAll(disconnectAll);

describe("upgrade", () => {
  it("credits the unused days, starts the new plan today and ends the old one yesterday", async () => {
    const priya = await newMember();
    const old = await monthlyFor(priya);
    const options = await upgradeOptions(owner, old);
    expect(options.blocked).toBeNull();
    expect(options.plans.map((p) => p.name)).toEqual(["Quarterly"]);
    expect(options.current).toMatchObject({ creditMinor: 120_000, daysLeft: 18 });

    const r = await upgradeMembership(desk, { membershipId: old, planId: quarterly, ...up, discountMinor: 0, discountReason: null }, meta);
    // ₹5,400 − ₹1,200 credit = ₹4,200 + 18% GST ₹756 = ₹4,956
    expect(r).toMatchObject({ creditMinor: 120_000, totalMinor: 495_600, paidMinor: 495_600, startDate: today(), endDate: addDays(today(), 89) });
    const invoice = await db().invoice.findUniqueOrThrow({ where: { id: r.invoiceId } });
    expect(invoice).toMatchObject({ subtotalMinor: 420_000, taxMinor: 75_600, totalMinor: 495_600, status: "PAID", description: "Quarterly membership, upgraded from Monthly (₹1,200 credit)" });

    const before = await membership(old);
    expect(before).toMatchObject({ status: "EXPIRED", endReason: "UPGRADED", cancelledAt: null });
    expect(toDateString(before.endDate)).toBe(addDays(today(), -1));
    expect(await membership(r.membershipId)).toMatchObject({ changedFromId: old, priceMinor: 540_000, status: "ACTIVE" });
    const audit = await db().auditLog.findFirstOrThrow({ where: { action: "membership.upgrade", entityId: old } });
    expect(audit.changes).toMatchObject({ from: "Monthly", to: "Quarterly", creditMinor: 120_000 });
  });

  it("cancels an old membership that only started today: none of it was used, all of it is credit", async () => {
    const id = await newMember();
    const old = await monthlyFor(id, { start: today() });
    const r = await upgradeMembership(owner, { membershipId: old, planId: quarterly, ...up, discountMinor: 0, discountReason: null }, meta);
    expect(r.creditMinor).toBe(200_000);
    expect(await membership(old)).toMatchObject({ status: "CANCELLED", endReason: "UPGRADED", cancelReason: "Upgraded to Quarterly" });
  });

  it("refuses a cheaper plan, money still owed, a renewal already booked, and a discount bigger than what's left", async () => {
    const a = await newMember();
    const oldA = await monthlyFor(a);
    await refuses(upgradeMembership(owner, { membershipId: oldA, planId: cheap, ...up, discountMinor: 0, discountReason: null }, meta), "costs more");
    await refuses(upgradeMembership(owner, { membershipId: oldA, planId: quarterly, ...up, discountMinor: 450_000, discountReason: null }, meta), "what's left to pay");

    const b = await newMember();
    const oldB = await monthlyFor(b, { paid: false });
    await refuses(upgradeMembership(owner, { membershipId: oldB, planId: quarterly, ...up, discountMinor: 0, discountReason: null }, meta), "still due on this membership");
    expect((await upgradeOptions(owner, oldB)).blocked).toContain("still due");

    const c = await newMember();
    const oldC = await monthlyFor(c);
    await monthlyFor(c, { start: addDays(today(), 18) });
    await refuses(upgradeMembership(owner, { membershipId: oldC, planId: quarterly, ...up, discountMinor: 0, discountReason: null }, meta), "already booked");
    // Nothing changed on a refusal.
    expect(await membership(oldA)).toMatchObject({ status: "ACTIVE", endReason: null });
  });

  it("front desk stays within the new plan's discount limit", async () => {
    const id = await newMember();
    const old = await monthlyFor(id);
    await refuses(upgradeMembership(desk, { membershipId: old, planId: quarterly, ...up, discountMinor: 60_000, discountReason: null }, meta), "allows up to 10%");
    const r = await upgradeMembership(owner, { membershipId: old, planId: quarterly, ...up, discountMinor: 60_000, discountReason: "Loyal" }, meta);
    // ₹5,400 − ₹600 discount − ₹1,200 credit = ₹3,600 + GST
    expect(r.totalMinor).toBe(424_800);
  });
});

describe("upgrade ways", () => {
  it("Start from the first day: all that was paid counts, the new plan starts on the old start date, the old one is cancelled", async () => {
    const id = await newMember();
    const old = await monthlyFor(id);
    const start = addDays(today(), -12);
    const options = await upgradeOptions(desk, old);
    expect(options.ways.map((x) => x.way)).toEqual(["UNUSED_DAYS", "FROM_START"]);
    expect(options.defaultWay).toBe("UNUSED_DAYS");
    expect(options.current).toMatchObject({ paidDays: 30, daysLeft: 18 });
    expect(options.plans[0].ways.FROM_START).toMatchObject({ creditMinor: 200_000, startDate: start, endDate: addDays(start, 89), problem: null });

    const r = await upgradeMembership(desk, { membershipId: old, planId: quarterly, ...up, credit: "FROM_START", ...none }, meta);
    // ₹5,400 − ₹2,000 = ₹3,400 + 18% GST ₹612 = ₹4,012
    expect(r).toMatchObject({ creditMinor: 200_000, totalMinor: 401_200, startDate: start, endDate: addDays(start, 89) });
    const invoice = await db().invoice.findUniqueOrThrow({ where: { id: r.invoiceId } });
    expect(invoice.description).toBe(`Quarterly membership from ${start}, upgraded from Monthly (₹2,000 paid counted)`);
    expect(await membership(old)).toMatchObject({ status: "CANCELLED", endReason: "UPGRADED", cancelReason: "Upgraded to Quarterly from its first day" });
    expect(await membership(r.membershipId)).toMatchObject({ changedFromId: old, status: "ACTIVE" });
    const audit = await db().auditLog.findFirstOrThrow({ where: { action: "membership.upgrade", entityId: old } });
    expect(audit.changes).toMatchObject({ way: "FROM_START", creditMinor: 200_000 });
  });

  it("Full credit: only when the plan allows it, and only by an owner or manager", async () => {
    const id = await newMember();
    const old = await monthlyFor(id);
    await refuses(upgradeMembership(owner, { membershipId: old, planId: quarterly, ...up, credit: "FULL", ...none }, meta), "doesn't allow “Full credit, start today”");
    await db().membershipPlan.update({ where: { id: monthly }, data: { upgradeCredits: ["UNUSED_DAYS", "FROM_START", "FULL"] } });
    try {
      await refuses(upgradeMembership(desk, { membershipId: old, planId: quarterly, ...up, credit: "FULL", ...none }, meta), "Only owners and managers");
      expect((await upgradeOptions(desk, old)).plans[0].ways.FULL.problem).toContain("Only owners and managers");
      expect((await upgradeOptions(owner, old)).plans[0].ways.FULL.problem).toBeNull();
      const r = await upgradeMembership(owner, { membershipId: old, planId: quarterly, ...up, credit: "FULL", ...none }, meta);
      expect(r).toMatchObject({ creditMinor: 200_000, startDate: today(), endDate: addDays(today(), 89) });
      const before = await membership(old);
      expect(before).toMatchObject({ status: "EXPIRED", endReason: "UPGRADED" });
      expect(toDateString(before.endDate)).toBe(addDays(today(), -1));
    } finally {
      await db().membershipPlan.update({ where: { id: monthly }, data: { upgradeCredits: ["UNUSED_DAYS", "FROM_START"] } });
    }
  });

  it("starts the page on the plan's chosen way, and a plan keeps its default one of its ways", async () => {
    const base = { description: null, type: "MONTHLY" as const, price: 100_000, durationDays: 30, classCredits: null, allowFreeze: false, maxFreezeDays: 0, cancellationNoticeDays: 0, cancellationFee: 0, isActive: true };
    const planId = (await createMembershipPlan(owner, { ...base, name: "Ways test", upgradeCredits: ["UNUSED_DAYS", "FROM_START"], upgradeDefault: "FROM_START" }, meta))!.id;
    expect(await db().membershipPlan.findUniqueOrThrow({ where: { id: planId } })).toMatchObject({ upgradeCredits: ["UNUSED_DAYS", "FROM_START"], upgradeDefault: "FROM_START" });
    const id = await newMember();
    const old = await monthlyFor(id, { planId, priceMinor: 100_000 });
    expect((await upgradeOptions(owner, old)).defaultWay).toBe("FROM_START");
    // Taking the default's way off moves the default to the first way left.
    await updateMembershipPlan(owner, planId, { ...base, name: "Ways test", upgradeCredits: ["UNUSED_DAYS"] }, meta);
    expect(await db().membershipPlan.findUniqueOrThrow({ where: { id: planId } })).toMatchObject({ upgradeCredits: ["UNUSED_DAYS"], upgradeDefault: "UNUSED_DAYS" });
    await refuses(updateMembershipPlan(owner, planId, { ...base, name: "Ways test", upgradeDefault: "FULL" }, meta), "Tick this way too");
  });
});

describe("transfer", () => {
  it("hands the days left to an existing member and invoices the fee to the giver", async () => {
    const rahul = await newMember("Rahul");
    const arun = await newMember("Arun");
    const old = await monthlyFor(rahul);
    await db().membershipFreeze.create({ data: { gymId: w.gymA.id, membershipId: old, startDate: fromDateString(addDays(today(), -10)), endDate: fromDateString(addDays(today(), -8)) } });
    const opts = await transferOptions(owner, old);
    expect(opts.blocked).toBeNull();
    expect(opts.current).toMatchObject({ daysLeft: 18, freezeDaysLeft: 12, maxFreezeDays: 15 });

    // Like cancelling, a transfer is for owners and managers.
    await expect(transferMembership(desk, { membershipId: old, to: { kind: "member", memberId: arun }, feePaidBy: "giver", agreed: true, ...pay }, meta)).rejects.toBeInstanceOf(ForbiddenError);
    const r = await transferMembership(owner, { membershipId: old, to: { kind: "member", memberId: arun }, feePaidBy: "giver", agreed: true, ...pay }, meta);
    expect(r).toMatchObject({ receiverId: arun, daysLeft: 18, endDate: addDays(today(), 17), fee: { totalMinor: 59_000, paidMinor: 59_000 } });

    const given = await membership(old);
    expect(given).toMatchObject({ status: "EXPIRED", endReason: "TRANSFERRED" });
    expect(toDateString(given.endDate)).toBe(addDays(today(), -1));
    const got = await membership(r.newMembershipId);
    expect(got).toMatchObject({ memberId: arun, planId: monthly, priceMinor: 0, changedFromId: old, transferCount: 1, freezeDaysCarried: 3, status: "ACTIVE" });
    expect(toDateString(got.startDate)).toBe(today());
    expect(toDateString(got.endDate)).toBe(addDays(today(), 17));
    const fee = await db().invoice.findUniqueOrThrow({ where: { id: r.fee!.invoiceId } });
    expect(fee).toMatchObject({ memberId: rahul, membershipId: old, description: "Transfer fee — Monthly", subtotalMinor: 50_000, taxMinor: 9_000, status: "PAID" });

    // The days can't be handed on again (the plan allows one transfer).
    const third = await newMember("Kiran");
    await refuses(transferMembership(owner, { membershipId: r.newMembershipId, to: { kind: "member", memberId: third }, feePaidBy: "giver", agreed: true, ...pay }, meta), "already been transferred");
  });

  it("adds a new person in the same step, who pays the fee", async () => {
    const giver = await newMember("Meena");
    const old = await monthlyFor(giver);
    const r = await transferMembership(owner, { membershipId: old, to: { kind: "new", firstName: "Arjun", lastName: "Rao", phone: "+91 98765 40001", whatsappOptIn: false }, feePaidBy: "receiver", agreed: true, ...pay, payNow: "none" }, meta);
    const person = await db().member.findUniqueOrThrow({ where: { id: r.receiverId } });
    expect(person).toMatchObject({ firstName: "Arjun", lastName: "Rao", prospect: false });
    const fee = await db().invoice.findUniqueOrThrow({ where: { id: r.fee!.invoiceId } });
    expect(fee).toMatchObject({ memberId: r.receiverId, membershipId: r.newMembershipId, status: "OPEN" });

    // Voiding the unpaid fee drops only the fee: Arjun keeps the days.
    await voidInvoice(owner, fee.id, "Waived", meta);
    expect(await membership(r.newMembershipId)).toMatchObject({ status: "ACTIVE" });
  });

  it("refuses someone who already has a membership, the giver themselves, too few days left, and plans that don't allow it", async () => {
    const giver = await newMember();
    const old = await monthlyFor(giver);
    const busy = await newMember();
    await monthlyFor(busy);
    await refuses(transferMembership(owner, { membershipId: old, to: { kind: "member", memberId: busy }, feePaidBy: "giver", agreed: true, ...pay }, meta), "already has a membership");
    await refuses(transferMembership(owner, { membershipId: old, to: { kind: "member", memberId: giver }, feePaidBy: "giver", agreed: true, ...pay }, meta), "someone other than");

    const late = await newMember();
    const nearlyDone = await monthlyFor(late, { start: addDays(today(), -20) });
    const free = await newMember();
    await refuses(transferMembership(owner, { membershipId: nearlyDone, to: { kind: "member", memberId: free }, feePaidBy: "giver", agreed: true, ...pay }, meta), "Only 10 days left");

    const q = await newMember();
    const onQuarterly = await monthlyFor(q, { planId: quarterly });
    await refuses(transferMembership(owner, { membershipId: onQuarterly, to: { kind: "member", memberId: free }, feePaidBy: "giver", agreed: true, ...pay }, meta), "doesn't allow transfers");
    expect(await membership(old)).toMatchObject({ status: "ACTIVE", endReason: null });
  });

  it("sends no 'membership expired' WhatsApp to the person who gave their days away", async () => {
    await db().member.updateMany({ where: { gymId: w.gymA.id, deletedAt: null }, data: { deletedAt: new Date() } });
    await db().whatsAppConnection.create({ data: { gymId: w.gymA.id, wabaId: "5550001", phoneNumberId: "5550002", displayPhone: "+91 98765 43210", verifiedName: "Iron Temple", connectedById: w.staff.ownerA.id, tokenEnc: "x" } });
    await db().whatsAppTemplate.create({ data: { gymId: w.gymA.id, kind: "EXPIRED", enabled: true, liveName: "gp_expired_1", liveBody: "x", liveVersion: 1 } });
    const withPhone = async (first: string, n: number) =>
      (await createMember(owner, memberSchema.parse({ firstName: first, lastName: "S", email: "", phone: `98100 7000${n}`, address: "", dateOfBirth: "", healthNotes: "", emergencyContact: { name: "", phone: "", relation: "" }, whatsappOptIn: true }), meta)).id;
    const giver = await withPhone("Rahul", 1);
    const taker = await newMember("Arun");
    const old = await monthlyFor(giver);
    await transferMembership(owner, { membershipId: old, to: { kind: "member", memberId: taker }, feePaidBy: "giver", agreed: true, ...pay }, meta);
    // Control: someone whose membership simply ran out yesterday does get it.
    const lapsed = await withPhone("Lata", 2);
    await monthlyFor(lapsed, { end: addDays(today(), -1), start: addDays(today(), -30) });

    const counts = await queueDailyReminders(db(), w.gymA.id, localDateTime(today(), "09:00", TZ));
    expect(counts.expired).toBe(1);
    expect(await db().whatsAppMessage.count({ where: { memberId: giver, kind: "EXPIRED" } })).toBe(0);
    expect(await db().whatsAppMessage.count({ where: { memberId: lapsed, kind: "EXPIRED" } })).toBe(1);
  });
});

describe("reports after a transfer", () => {
  it("don't count the person who gave their days away as a member who left", async () => {
    const { getDashboard } = await import("@/server/services/dashboard");
    const { membersAnalytics } = await import("@/server/services/analytics/members");
    const leftSoFar = async () => (await membersAnalytics(owner)).months.reduce((sum, m) => sum + m.left, 0);
    const before = await leftSoFar();

    const giver = await newMember("Rahul");
    const taker = await newMember("Arun");
    const old = await monthlyFor(giver);
    await transferMembership(owner, { membershipId: old, to: { kind: "member", memberId: taker }, feePaidBy: "giver", agreed: true, ...pay }, meta);
    // Control: a membership that simply ran out yesterday is a member who left.
    const lapsed = await newMember("Lata");
    await monthlyFor(lapsed, { end: addDays(today(), -1), start: addDays(today(), -30) });

    expect(await leftSoFar()).toBe(before + 1);
    const toCall = (await getDashboard(owner)).toCall.map((c) => c.memberId);
    expect(toCall).toContain(lapsed);
    expect(toCall).not.toContain(giver);
  });
});
