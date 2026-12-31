import { describe, expect, it } from "vitest";
import { planTransfer, planUpgrade, upgradeCredit, type ChangingMembership } from "@/domain/plan-change";

const today = "2026-12-13";

/** Monthly ₹2,000 paid, 1–30 Dec 2026. */
const monthly = (over: Partial<ChangingMembership> = {}): ChangingMembership => ({
  id: "m1",
  status: "ACTIVE",
  startDate: "2026-12-01",
  endDate: "2026-12-30",
  cancelledAt: null,
  freezes: [],
  priceMinor: 200_000,
  classCreditsRemaining: null,
  freezeDaysCarried: 0,
  transferCount: 0,
  plan: { priceMinor: 200_000, classCredits: null, allowUpgrade: true, allowTransfer: true, transferFeeMinor: 50_000, transferMinDaysLeft: 15, maxTransfers: 1 },
  ...over,
});

const quarterly = { id: "q", priceMinor: 540_000, type: "QUARTERLY", isActive: true };

describe("upgrade credit", () => {
  it("is the price paid ÷ days paid for × days left, today included", () => {
    // ₹2,000 ÷ 30 × 18 (13–30 Dec) = ₹1,200
    expect(upgradeCredit(monthly(), today)).toEqual({ creditMinor: 120_000, daysLeft: 18, basis: "days" });
  });

  it("does not pay for freeze days: they pushed the end date out for free", () => {
    // Froze 5 days earlier, so it now ends 4 Jan: 35 days long, 30 paid for, 23 left.
    const m = monthly({ endDate: "2027-01-04", freezes: [{ startDate: "2026-12-05", endDate: "2026-12-09" }] });
    expect(upgradeCredit(m, today)).toEqual({ creditMinor: Math.floor((200_000 * 23) / 30), daysLeft: 23, basis: "days" });
  });

  it("never gives more credit than was paid", () => {
    const m = monthly({ startDate: today, endDate: "2027-01-11" });
    expect(upgradeCredit(m, today).creditMinor).toBe(200_000);
  });

  it("counts unused classes for a class pack", () => {
    const m = monthly({ classCreditsRemaining: 3, plan: { ...monthly().plan, classCredits: 10 } });
    expect(upgradeCredit(m, today)).toEqual({ creditMinor: 60_000, daysLeft: 18, basis: "classes" });
  });

  it("is nothing for a membership that was given free", () => {
    expect(upgradeCredit(monthly({ priceMinor: 0 }), today).creditMinor).toBe(0);
  });
});

describe("planUpgrade", () => {
  it("ends the old membership yesterday and starts the new plan today", () => {
    expect(planUpgrade(monthly(), quarterly, today)).toEqual({ creditMinor: 120_000, daysLeft: 18, basis: "days", oldEndDate: "2026-12-12", oldUnused: false });
  });

  it("cancels an old membership that started today (none of it was used)", () => {
    const r = planUpgrade(monthly({ startDate: today, endDate: "2027-01-11" }), quarterly, today);
    expect(r.oldUnused).toBe(true);
    expect(r.oldEndDate).toBe(today);
  });

  it("only moves to a plan that costs more", () => {
    expect(() => planUpgrade(monthly(), { ...quarterly, priceMinor: 200_000 }, today)).toThrow("costs more");
    expect(() => planUpgrade(monthly(), { ...quarterly, priceMinor: 150_000 }, today)).toThrow("A cheaper plan starts at renewal");
  });

  it("refuses the free trial, a plan not on sale, and plans with upgrades turned off", () => {
    expect(() => planUpgrade(monthly(), { ...quarterly, type: "TRIAL" }, today)).toThrow();
    expect(() => planUpgrade(monthly(), { ...quarterly, isActive: false }, today)).toThrow("not on sale");
    expect(() => planUpgrade(monthly({ plan: { ...monthly().plan, allowUpgrade: false } }), quarterly, today)).toThrow("doesn't allow upgrades");
  });

  it("refuses a frozen, ended, upcoming or cancelling membership", () => {
    expect(() => planUpgrade(monthly({ status: "FROZEN", freezes: [{ startDate: "2026-12-10", endDate: "2026-12-20" }] }), quarterly, today)).toThrow("Unfreeze");
    expect(() => planUpgrade(monthly({ endDate: "2026-12-12" }), quarterly, today)).toThrow("current membership");
    expect(() => planUpgrade(monthly({ startDate: "2026-12-20" }), quarterly, today)).toThrow("hasn't started");
    expect(() => planUpgrade(monthly({ cancelledAt: new Date() }), quarterly, today)).toThrow("being cancelled");
  });
});

describe("planTransfer", () => {
  it("hands the days left to the new person: same end date, starting today", () => {
    expect(planTransfer(monthly(), today)).toEqual({
      daysLeft: 18,
      giverEndDate: "2026-12-12",
      giverUnused: false,
      receiverStart: today,
      receiverEnd: "2026-12-30",
      feeMinor: 50_000,
      freezeDaysUsed: 0,
      classCredits: null,
      transferCount: 1,
    });
  });

  it("carries the freeze days already used, so the allowance isn't given twice", () => {
    const m = monthly({ endDate: "2027-01-04", freezes: [{ startDate: "2026-12-05", endDate: "2026-12-09" }], freezeDaysCarried: 2 });
    expect(planTransfer(m, today).freezeDaysUsed).toBe(7);
  });

  it("moves the classes left on a class pack", () => {
    expect(planTransfer(monthly({ classCreditsRemaining: 4, plan: { ...monthly().plan, classCredits: 10 } }), today).classCredits).toBe(4);
  });

  it("needs the plan to allow it and enough days left", () => {
    expect(() => planTransfer(monthly({ plan: { ...monthly().plan, allowTransfer: false } }), today)).toThrow("doesn't allow transfers");
    expect(() => planTransfer(monthly({ plan: { ...monthly().plan, transferMinDaysLeft: 30 } }), today)).toThrow("Only 18 days left. This plan needs at least 30 days left to transfer.");
  });

  it("allows only as many transfers as the plan says", () => {
    expect(() => planTransfer(monthly({ transferCount: 1 }), today)).toThrow("already been transferred");
  });

  it("refuses a frozen, ended or cancelling membership", () => {
    expect(() => planTransfer(monthly({ status: "FROZEN", freezes: [{ startDate: "2026-12-10", endDate: "2026-12-20" }] }), today)).toThrow("Unfreeze");
    expect(() => planTransfer(monthly({ endDate: "2026-12-12" }), today)).toThrow("current membership");
    expect(() => planTransfer(monthly({ cancelledAt: new Date() }), today)).toThrow("being cancelled");
  });
});

describe("freeze allowance after a transfer", () => {
  it("counts the freeze days used before the transfer", async () => {
    const { freezeDaysUsed, planFreeze } = await import("@/domain/membership");
    const m = { id: "m2", status: "ACTIVE" as const, startDate: today, endDate: "2027-01-30", cancelledAt: null, freezes: [], freezeDaysCarried: 10 };
    expect(freezeDaysUsed(m)).toBe(10);
    expect(() => planFreeze(m, { allowFreeze: true, maxFreezeDays: 15 }, today, 6)).toThrow("Only 5 freeze days left");
  });

  it("doesn't count them as unpaid days in an upgrade credit", () => {
    // Started today with 10 carried freeze days: all 30 days are still paid days.
    const m = monthly({ startDate: today, endDate: "2027-01-11", freezeDaysCarried: 10 });
    expect(upgradeCredit(m, today).creditMinor).toBe(200_000);
  });
});
