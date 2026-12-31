import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, localDate, toDateString } from "@/domain/dates";
import { extendEndDate } from "@/domain/offers";
import { ValidationError } from "@/server/errors";
import { refundPayment, voidInvoice } from "@/server/services/billing/payments";
import { sellMembership } from "@/server/services/billing/sell";
import { createMembershipPlan } from "@/server/services/membership-plans";
import { extendMembership, extendOptions } from "@/server/services/members/extend";
import { addPresetOffer, archivePlanOffer, listPlanOffers, savePlanOffer, setPlanOfferActive } from "@/server/services/plan-offers";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import type { ExtraChoice } from "@/lib/validation/payments";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Offers with extra time on a sale, custom extra time, and extending a membership later. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);
const db = () => getOwnerDb();

let w: World;
let ownerA: TenantContext;
let deskA: TenantContext;
let ownerB: TenantContext;
let planId: string;
let seq = 500;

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
  extendMinMonth: 80_000,
};

async function newMember() {
  const id = createId();
  seq += 1;
  await db().member.create({ data: { id, gymId: w.gymA.id, memberNumber: seq, firstName: "Offer", lastName: `M${seq}`, checkInCode: `O${id.slice(0, 9).toUpperCase()}` } });
  return id;
}

const NO_PAY = { payNow: "none" as const, amount: "", amountMinor: null, method: "CASH" as const, reference: null };

async function sell(ctx: TenantContext, extra: ExtraChoice, memberId?: string, startDate = today()) {
  return sellMembership(ctx, { memberId: memberId ?? (await newMember()), planId, startDate, ...NO_PAY, discountMinor: 0, discountReason: null, extra }, meta);
}

async function offer(name: string, extra: { extraCount: number; extraUnit: "DAYS" | "WEEKS" | "MONTHS"; extraPrice: number }, audiences: ("NEW_MEMBERS" | "RENEWALS" | "EXTENDING")[], dates: { startsOn?: string | null; endsOn?: string | null } = {}) {
  return (await savePlanOffer(ownerA, { planId, name, ...extra, audiences, startsOn: dates.startsOn ?? null, endsOn: dates.endsOn ?? null, isActive: true }, meta)).id;
}

async function rejects(p: Promise<unknown>, field: string) {
  const error = await p.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(ValidationError);
  expect(Object.keys((error as ValidationError).fieldErrors ?? {})).toContain(field);
  return (error as ValidationError).message;
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const owner = db();
  const test = await owner.platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 500 } });
  for (const g of [w.gymA, w.gymB]) {
    await owner.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ, taxRateBps: 0 } });
    await owner.gymSubscription.create({ data: { gymId: g.id, planId: test.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
    await owner.gymCounter.createMany({ data: [{ gymId: g.id, key: "member", value: 1 }, { gymId: g.id, key: "invoice", value: 0 }] });
  }
  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  deskA = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  ownerB = (await resolveTenant(u(w.users.ownerB), "gym-b"))!;
  planId = (await createMembershipPlan(ownerA, planInput, meta))!.id;
});

afterAll(async () => {
  await disconnectAll();
});

describe("offers on a sale", () => {
  it("adds a free offer's days to a new member's membership and counts its use", async () => {
    const id = await offer("New year join offer", { extraCount: 15, extraUnit: "DAYS", extraPrice: 0 }, ["NEW_MEMBERS"]);
    const r = await sell(deskA, { kind: "offer", offerId: id });
    expect(r.bonusDays).toBe(15);
    expect(r.endDate).toBe(addDays(today(), 29 + 15));
    expect(r.totalMinor).toBe(250_000);
    const m = await db().membership.findUniqueOrThrow({ where: { id: r.membershipId } });
    expect(m.bonusDays).toBe(15);
    const inv = await db().invoice.findUniqueOrThrow({ where: { id: r.invoiceId } });
    expect(inv.description).toBe("Monthly membership +15 days (New year join offer)");
    const ext = await db().membershipExtension.findFirstOrThrow({ where: { membershipId: r.membershipId } });
    expect(ext).toMatchObject({ kind: "SALE", days: 15, offerId: id, invoiceId: r.invoiceId });
    const listed = (await listPlanOffers(ownerA)).find((o) => o.id === id)!;
    expect(listed).toMatchObject({ used: 1, status: "on", planName: "Monthly" });
  });

  it("adds a paid offer's price to the invoice, in calendar months", async () => {
    const id = await offer("Pay ₹500 more, get +1 month", { extraCount: 1, extraUnit: "MONTHS", extraPrice: 50_000 }, ["NEW_MEMBERS", "RENEWALS"]);
    const r = await sell(deskA, { kind: "offer", offerId: id });
    expect(r.totalMinor).toBe(300_000);
    expect(r.endDate).toBe(extendEndDate(addDays(today(), 29), 1, "MONTHS"));
    const m = await db().membership.findUniqueOrThrow({ where: { id: r.membershipId } });
    expect(m.priceMinor).toBe(300_000);
  });

  it("keeps a new member's offer off a renewal, and an ended or switched-off offer off any sale", async () => {
    const joinOnly = await offer("Join only", { extraCount: 7, extraUnit: "DAYS", extraPrice: 0 }, ["NEW_MEMBERS"]);
    const member = await newMember();
    const first = await sell(deskA, { kind: "none" }, member);
    await rejects(sell(deskA, { kind: "offer", offerId: joinOnly }, member, addDays(first.endDate, 1)), "offer");

    const ended = await offer("Diwali", { extraCount: 7, extraUnit: "DAYS", extraPrice: 0 }, ["NEW_MEMBERS"], { startsOn: addDays(today(), -30), endsOn: addDays(today(), -1) });
    await rejects(sell(deskA, { kind: "offer", offerId: ended }), "offer");
    expect((await listPlanOffers(ownerA)).find((o) => o.id === ended)!.status).toBe("ended");

    await setPlanOfferActive(ownerA, joinOnly, false, meta);
    await rejects(sell(deskA, { kind: "offer", offerId: joinOnly }), "offer");
    await archivePlanOffer(ownerA, joinOnly, meta);
    expect((await listPlanOffers(ownerA)).some((o) => o.id === joinOnly)).toBe(false);
  });

  it("can't use another gym's offer", async () => {
    const id = await offer("A's offer", { extraCount: 7, extraUnit: "DAYS", extraPrice: 0 }, ["NEW_MEMBERS"]);
    expect((await listPlanOffers(ownerB)).some((o) => o.id === id)).toBe(false);
    await expect(savePlanOffer(ownerB, { offerId: id, planId, name: "Taken", extraCount: 1, extraUnit: "DAYS", extraPrice: 0, audiences: ["NEW_MEMBERS"], startsOn: null, endsOn: null, isActive: true }, meta)).rejects.toThrow();
  });

  it("adds a ready-made offer priced for the plan", async () => {
    const { id } = await addPresetOffer(ownerA, planId, "pay_little_more", meta);
    const row = await db().planOffer.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ name: "Pay a little more", extraCount: 1, extraUnit: "MONTHS", extraPriceMinor: 80_000 });
    await expect(addPresetOffer(deskA, planId, "join_bonus", meta)).rejects.toThrow();
  });
});

describe("custom extra time on a sale", () => {
  it("lets front desk add custom time at or above the lowest price", async () => {
    const r = await sell(deskA, { kind: "custom", count: 2, unit: "WEEKS", priceMinor: 40_000, reason: null });
    expect(r.bonusDays).toBe(14);
    expect(r.totalMinor).toBe(290_000);
  });

  it("refuses front desk below the lowest price, and asks an owner for a reason", async () => {
    const free = { kind: "custom" as const, count: 1, unit: "MONTHS" as const, priceMinor: 0, reason: null };
    const text = await rejects(sell(deskA, free), "extraPrice");
    expect(text).toContain("ask an owner or manager");
    await rejects(sell(ownerA, free), "extraReason");
    const r = await sell(ownerA, { ...free, reason: "Long-time member" });
    expect(r.totalMinor).toBe(250_000);
    const ext = await db().membershipExtension.findFirstOrThrow({ where: { membershipId: r.membershipId } });
    expect(ext).toMatchObject({ belowMinimum: true, reason: "Long-time member", label: "+1 month extra time" });
  });

  it("refuses custom time on a plan that turned it off", async () => {
    const off = (await createMembershipPlan(ownerA, { ...planInput, name: "No custom", allowCustomExtend: false }, meta))!.id;
    const error = await sellMembership(deskA, { memberId: await newMember(), planId: off, startDate: today(), ...NO_PAY, extra: { kind: "custom", count: 5, unit: "DAYS", priceMinor: 100_000, reason: null } }, meta).then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
  });
});

describe("extending a membership", () => {
  it("moves the last day, bills the price, and pushes a booked renewal after it", async () => {
    const extending = await offer("Extend a month", { extraCount: 1, extraUnit: "MONTHS", extraPrice: 100_000 }, ["EXTENDING"]);
    const member = await newMember();
    const current = await sell(deskA, { kind: "none" }, member);
    const renewal = await sell(deskA, { kind: "none" }, member, addDays(current.endDate, 1));

    const options = await extendOptions(deskA, current.membershipId);
    expect(options.blocked).toBeNull();
    expect(options.offers.map((o) => o.id)).toContain(extending);
    expect(options.offers.every((o) => o.name !== "New year join offer")).toBe(true);

    const r = await extendMembership(deskA, { membershipId: current.membershipId, extra: { kind: "offer", offerId: extending }, payNow: "full", amount: "", amountMinor: null, method: "CASH", reference: null }, meta);
    const newEnd = extendEndDate(current.endDate, 1, "MONTHS");
    expect(r.endDate).toBe(newEnd);
    expect(r.totalMinor).toBe(100_000);
    expect(r.paidMinor).toBe(100_000);
    const m = await db().membership.findUniqueOrThrow({ where: { id: current.membershipId } });
    expect(toDateString(m.endDate)).toBe(newEnd);
    expect(m.bonusDays).toBe(r.days);
    const moved = await db().membership.findUniqueOrThrow({ where: { id: renewal.membershipId } });
    expect(toDateString(moved.startDate)).toBe(addDays(newEnd, 1));
    expect(toDateString(moved.endDate)).toBe(addDays(newEnd, 30));
    const inv = await db().invoice.findUniqueOrThrow({ where: { id: r.invoiceId! } });
    expect(inv).toMatchObject({ status: "PAID", membershipId: current.membershipId, totalMinor: 100_000 });
  });

  it("extends free with custom time, no invoice", async () => {
    const current = await sell(deskA, { kind: "none" });
    const r = await extendMembership(ownerA, { membershipId: current.membershipId, extra: { kind: "custom", count: 10, unit: "DAYS", priceMinor: 0, reason: "Gym closed for repairs" }, ...NO_PAY }, meta);
    expect(r.days).toBe(10);
    expect(r.invoiceId).toBeNull();
    const audit = await db().auditLog.findFirstOrThrow({ where: { action: "membership.extend", entityId: current.membershipId } });
    expect(audit.changes).toMatchObject({ days: 10, belowMinimum: true, reason: "Gym closed for repairs" });
  });

  it("won't extend an expired membership or use a sale-only offer", async () => {
    const member = await newMember();
    const old = await sell(deskA, { kind: "none" }, member, addDays(today(), -7));
    await db().membership.update({ where: { id: old.membershipId }, data: { endDate: new Date(`${addDays(today(), -1)}T00:00:00Z`) } });
    expect((await extendOptions(deskA, old.membershipId)).blocked).toContain("Only a current");
    await expect(extendMembership(deskA, { membershipId: old.membershipId, extra: { kind: "custom", count: 5, unit: "DAYS", priceMinor: 100_000, reason: null }, ...NO_PAY }, meta)).rejects.toThrow(ValidationError);

    const saleOnly = await offer("Sale only", { extraCount: 7, extraUnit: "DAYS", extraPrice: 0 }, ["NEW_MEMBERS", "RENEWALS"]);
    const current = await sell(deskA, { kind: "none" });
    await rejects(extendMembership(deskA, { membershipId: current.membershipId, extra: { kind: "offer", offerId: saleOnly }, ...NO_PAY }, meta), "offer");
  });
});

describe("limits on custom extra time", () => {
  it("front desk can't give custom time until a lowest price is set; an owner can", async () => {
    const noMin = (await createMembershipPlan(ownerA, { ...planInput, name: "No lowest price", extendMinMonth: 0 }, meta))!.id;
    const year = { kind: "custom" as const, count: 12, unit: "MONTHS" as const, priceMinor: 0, reason: null };
    const desk = sellMembership(deskA, { memberId: await newMember(), planId: noMin, startDate: today(), ...NO_PAY, extra: year }, meta);
    expect(await rejects(desk, "offer")).toContain("lowest price");
    const current = await sell(deskA, { kind: "none" });
    await db().membership.update({ where: { id: current.membershipId }, data: { planId: noMin } });
    await rejects(extendMembership(deskA, { membershipId: current.membershipId, extra: year, ...NO_PAY }, meta), "offer");
    const r = await sellMembership(ownerA, { memberId: await newMember(), planId: noMin, startDate: today(), ...NO_PAY, extra: { ...year, count: 1 } }, meta);
    expect(r.bonusDays).toBeGreaterThan(27);
  });

  it("a free trial can't get extra time", async () => {
    const trial = await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Free trial", type: "TRIAL", priceMinor: 0, durationDays: 3 } });
    const error = sellMembership(ownerA, { memberId: await newMember(), planId: trial.id, startDate: today(), ...NO_PAY, extra: { kind: "custom", count: 6, unit: "MONTHS", priceMinor: 0, reason: "Friend of the owner" } }, meta);
    expect(await rejects(error, "offer")).toContain("trial");
  });
});

describe("undoing an extension", () => {
  const ext = (membershipId: string, pay: "none" | "full" = "none") =>
    extendMembership(deskA, { membershipId, extra: { kind: "custom", count: 1, unit: "MONTHS", priceMinor: 100_000, reason: null }, ...NO_PAY, payNow: pay }, meta);

  it("voiding an unpaid Extend bill takes the extra time back and keeps the membership", async () => {
    const member = await newMember();
    const current = await sell(deskA, { kind: "none" }, member);
    const renewal = await sell(deskA, { kind: "none" }, member, addDays(current.endDate, 1));
    const r = await ext(current.membershipId);
    await voidInvoice(ownerA, r.invoiceId!, "Member said no", meta);
    const m = await db().membership.findUniqueOrThrow({ where: { id: current.membershipId } });
    expect(m).toMatchObject({ status: "ACTIVE", cancelledAt: null, bonusDays: 0, priceMinor: 250_000 });
    expect(toDateString(m.endDate)).toBe(current.endDate);
    const back = await db().membership.findUniqueOrThrow({ where: { id: renewal.membershipId } });
    expect(toDateString(back.startDate)).toBe(addDays(current.endDate, 1));
    expect((await db().invoice.findUniqueOrThrow({ where: { id: r.invoiceId! } })).status).toBe("VOID");
  });

  it("refunding an Extend payment with 'cancel what it paid for' takes the extra time back, not the membership", async () => {
    const current = await sell(deskA, { kind: "none" });
    const r = await ext(current.membershipId, "full");
    const payment = await db().payment.findFirstOrThrow({ where: { invoiceId: r.invoiceId! } });
    const out = await refundPayment(ownerA, { paymentId: payment.id, amount: payment.amountMinor, reason: "Changed mind", cancelMembership: true }, meta);
    expect(out!.cancelledMembershipId).toBeNull();
    const m = await db().membership.findUniqueOrThrow({ where: { id: current.membershipId } });
    expect(m).toMatchObject({ status: "ACTIVE", cancelledAt: null, bonusDays: 0 });
    expect(toDateString(m.endDate)).toBe(current.endDate);
  });
});

describe("extending around a booked renewal", () => {
  it("won't move a renewal that has a freeze or a freeze request", async () => {
    const member = await newMember();
    const current = await sell(deskA, { kind: "none" }, member);
    const renewal = await sell(deskA, { kind: "none" }, member, addDays(current.endDate, 1));
    const freezeStart = new Date(`${addDays(current.endDate, 5)}T00:00:00Z`);
    await db().membershipFreeze.create({ data: { gymId: w.gymA.id, membershipId: renewal.membershipId, startDate: freezeStart, endDate: new Date(`${addDays(current.endDate, 9)}T00:00:00Z`) } });
    const text = await extendMembership(deskA, { membershipId: current.membershipId, extra: { kind: "custom", count: 1, unit: "MONTHS", priceMinor: 100_000, reason: null }, ...NO_PAY }, meta).then(() => "", (e: Error) => e.message);
    expect(text).toContain("freeze");
    expect((await extendOptions(deskA, current.membershipId)).blocked).toContain("freeze");
  });

  it("cancels expiry reminders queued for the old last day", async () => {
    const member = await newMember();
    const current = await sell(deskA, { kind: "none" }, member);
    const msg = await db().whatsAppMessage.create({ data: { gymId: w.gymA.id, memberId: member, kind: "EXPIRING", dedupeKey: `expiring:${current.membershipId}:3`, paramsEnc: "x", notAfter: new Date(Date.now() + 86_400_000) } });
    await extendMembership(deskA, { membershipId: current.membershipId, extra: { kind: "custom", count: 1, unit: "MONTHS", priceMinor: 100_000, reason: null }, ...NO_PAY }, meta);
    expect((await db().whatsAppMessage.findUniqueOrThrow({ where: { id: msg.id } })).status).toBe("CANCELLED");
  });
});
