import { describe, expect, it } from "vitest";
import { canExceedDiscountLimit, discountLimitMinor, discountMinorFromInput, discountPercentLabel, discountProblem } from "@/domain/billing";
import { sellMembershipSchema } from "@/lib/validation/payments";
import { membershipPlanSchema } from "@/lib/validation/plans";

describe("discountLimitMinor", () => {
  it("is the plan's percentage of the price, rounded down to the paisa", () => {
    expect(discountLimitMinor(250_000, 10)).toBe(25_000);
    expect(discountLimitMinor(99_999, 10)).toBe(9_999);
    expect(discountLimitMinor(250_000, 0)).toBe(0);
    expect(discountLimitMinor(250_000, 100)).toBe(250_000);
  });
});

describe("discountProblem", () => {
  const base = { priceMinor: 250_000, maxDiscountPct: 10, canExceed: false };
  it("allows no discount and a discount up to the limit", () => {
    expect(discountProblem({ ...base, discountMinor: 0 })).toBeNull();
    expect(discountProblem({ ...base, discountMinor: 25_000 })).toBeNull();
  });
  it("refuses one paisa over the limit for staff who can't exceed it", () => {
    expect(discountProblem({ ...base, discountMinor: 25_001 })).toBe("above_limit");
  });
  it("lets owners and managers go over the limit", () => {
    expect(discountProblem({ ...base, discountMinor: 50_000, canExceed: true })).toBeNull();
  });
  it("refuses any discount on a 0% plan for front desk", () => {
    expect(discountProblem({ ...base, maxDiscountPct: 0, discountMinor: 100 })).toBe("above_limit");
  });
  it("never allows more than the price or a negative discount, even for owners", () => {
    expect(discountProblem({ ...base, discountMinor: 250_001, canExceed: true })).toBe("more_than_price");
    expect(discountProblem({ ...base, discountMinor: -1, canExceed: true })).toBe("negative");
  });
});

describe("canExceedDiscountLimit", () => {
  it("is owners and managers only", () => {
    expect(canExceedDiscountLimit("OWNER")).toBe(true);
    expect(canExceedDiscountLimit("MANAGER")).toBe(true);
    expect(canExceedDiscountLimit("FRONT_DESK")).toBe(false);
    expect(canExceedDiscountLimit("TRAINER")).toBe(false);
  });
});

describe("discountPercentLabel", () => {
  it("shows whole percentages plainly and keeps one decimal otherwise", () => {
    expect(discountPercentLabel(25_000, 250_000)).toBe("10%");
    expect(discountPercentLabel(12_500, 100_000)).toBe("12.5%");
    expect(discountPercentLabel(10_000, 30_000)).toBe("33.3%");
    expect(discountPercentLabel(0, 0)).toBe("0%");
  });
});

describe("sellMembershipSchema discount", () => {
  const sale = { memberId: "m1", planId: "p1", startDate: "2026-12-30", payNow: "none", amount: "", method: "CASH", reference: "" };
  it("reads the discount in rupees and an optional reason", () => {
    const r = sellMembershipSchema.parse({ ...sale, discount: "250", discountReason: " Festival offer " });
    expect(r.discountMinor).toBe(25_000);
    expect(r.discountReason).toBe("Festival offer");
  });
  it("treats a missing or empty discount as none (the phone app sends none)", () => {
    expect(sellMembershipSchema.parse(sale).discountMinor).toBe(0);
    const r = sellMembershipSchema.parse({ ...sale, discount: "", discountReason: "" });
    expect(r.discountMinor).toBe(0);
    expect(r.discountReason).toBeNull();
  });
  it("refuses a discount that isn't an amount", () => {
    const r = sellMembershipSchema.safeParse({ ...sale, discount: "ten" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].path).toEqual(["discount"]);
  });
});

describe("membershipPlanSchema maxDiscountPct", () => {
  const plan = { name: "Monthly", description: "", type: "MONTHLY", price: "2500", durationDays: "30", classCredits: "", allowFreeze: false, maxFreezeDays: "0", cancellationNoticeDays: "0", cancellationFee: "0", isActive: true };
  it("reads a whole percentage from 0 to 100", () => {
    expect(membershipPlanSchema.parse({ ...plan, maxDiscountPct: "10" }).maxDiscountPct).toBe(10);
    expect(membershipPlanSchema.safeParse({ ...plan, maxDiscountPct: "101" }).success).toBe(false);
    expect(membershipPlanSchema.safeParse({ ...plan, maxDiscountPct: "-1" }).success).toBe(false);
    expect(membershipPlanSchema.safeParse({ ...plan, maxDiscountPct: "7.5" }).success).toBe(false);
  });
  it("is left out by callers that don't send it, so the plan keeps its limit", () => {
    expect(membershipPlanSchema.parse(plan).maxDiscountPct).toBeUndefined();
  });
});

describe("discountMinorFromInput", () => {
  it("reads rupees as typed", () => {
    expect(discountMinorFromInput("amount", "250", 250_000)).toBe(25_000);
    expect(discountMinorFromInput("amount", "250.50", 250_000)).toBe(25_050);
    expect(discountMinorFromInput("amount", " ", 250_000)).toBe(0);
    expect(discountMinorFromInput("amount", "ten", 250_000)).toBeNull();
  });
  it("turns a percentage into rupees, rounded down like the limit so the limit itself is allowed", () => {
    expect(discountMinorFromInput("percent", "10", 250_000)).toBe(25_000);
    expect(discountMinorFromInput("percent", "10", 99_999)).toBe(discountLimitMinor(99_999, 10));
    expect(discountMinorFromInput("percent", "12.5", 100_000)).toBe(12_500);
    expect(discountMinorFromInput("percent", "0.29", 100_000)).toBe(290);
    expect(discountMinorFromInput("percent", "33.33", 300_000)).toBe(99_990);
    expect(discountMinorFromInput("percent", "-5", 100_000)).toBeNull();
    expect(discountMinorFromInput("percent", "1e2", 100_000)).toBeNull();
  });
});
