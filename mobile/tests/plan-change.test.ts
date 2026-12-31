import { discountCheck, membershipLabel, transferFee, upgradeBill, upgradeSteps } from "@/lib/plan-change";

const rs = (minor: number) => `₹${(minor / 100).toLocaleString("en-IN")}`;
const monthly = { name: "Monthly", priceMinor: 250000, maxDiscountPct: 10 };

describe("membership labels", () => {
  it("an upgraded or transferred plan says so, never Expired", () => {
    expect(membershipLabel({ state: "expired", endReason: "UPGRADED" })).toEqual({ label: "Upgraded", tone: "zinc" });
    expect(membershipLabel({ state: "cancelled", endReason: "TRANSFERRED" })).toEqual({ label: "Transferred", tone: "zinc" });
    expect(membershipLabel({ state: "expired", endReason: null })).toEqual({ label: "Expired", tone: "red" });
    expect(membershipLabel({ state: "active", endReason: null })).toEqual({ label: "Active", tone: "green" });
  });
});

describe("discount on a sale", () => {
  it("within the limit: allowed, with the limit as a hint", () => {
    expect(discountCheck({ plan: monthly, canExceed: false, text: "250", money: rs })).toEqual({ discountMinor: 25000, blocked: false, overLimit: false, note: "Monthly allows up to 10% (₹250) off." });
    expect(discountCheck({ plan: monthly, canExceed: false, text: "", money: rs })).toMatchObject({ discountMinor: 0, blocked: false });
  });

  it("above the limit: front desk blocked, owner and manager allowed with a warning", () => {
    expect(discountCheck({ plan: monthly, canExceed: false, text: "300", money: rs })).toEqual({
      discountMinor: 30000,
      blocked: true,
      overLimit: true,
      note: "More than Monthly's limit of 10% (₹250). Lower it, or ask an owner or manager to do this sale.",
    });
    expect(discountCheck({ plan: monthly, canExceed: true, text: "300", money: rs })).toEqual({
      discountMinor: 30000,
      blocked: false,
      overLimit: true,
      note: "Above Monthly's limit of 10% (₹250). You can still give it; the invoice is marked “Above limit”.",
    });
  });

  it("unreadable or more than the price is blocked for everyone; a plan with no discount says so", () => {
    expect(discountCheck({ plan: monthly, canExceed: true, text: "abc", money: rs })).toMatchObject({ discountMinor: null, blocked: true, note: "Enter the discount like 250 or 250.50." });
    expect(discountCheck({ plan: monthly, canExceed: true, text: "3000", money: rs })).toMatchObject({ blocked: true, note: "The discount can't be more than the price (₹2,500)." });
    expect(discountCheck({ plan: { ...monthly, maxDiscountPct: 0 }, canExceed: false, text: "", money: rs }).note).toBe("Monthly allows no discount.");
  });
});

describe("upgrade bill", () => {
  it("price less the credit and any discount, then tax", () => {
    expect(upgradeBill({ priceMinor: 550000, creditMinor: 208333, discountMinor: 0, taxRateBps: 0 })).toEqual({ leftMinor: 341667, taxMinor: 0, totalMinor: 341667, tooMuchDiscount: false });
    expect(upgradeBill({ priceMinor: 550000, creditMinor: 250000, discountMinor: 50000, taxRateBps: 1800 })).toEqual({ leftMinor: 300000, taxMinor: 45000, totalMinor: 295000, tooMuchDiscount: false });
    expect(upgradeBill({ priceMinor: 550000, creditMinor: 250000, discountMinor: 400000, taxRateBps: 0 })).toMatchObject({ tooMuchDiscount: true, totalMinor: 0 });
  });
});

describe("transfer fee", () => {
  it("the fee with tax", () => {
    expect(transferFee(50000, 1800)).toEqual({ taxMinor: 9000, totalMinor: 59000 });
    expect(transferFee(0, 1800)).toEqual({ taxMinor: 0, totalMinor: 0 });
  });
});

describe("upgrade sum, step by step", () => {
  // Biometric DF: Monthly ₹2,500 paid for 27 Dec – 19 Jan (24 days), upgraded on 31 Dec with 20 days left.
  const current = { planName: "Monthly", paidMinor: 250000, startDate: "2026-12-27", endDate: "2027-01-19", paidDays: 24, daysLeft: 20 };
  const quarterly = { name: "Quarterly", priceMinor: 550000, durationDays: 90 };
  const d = (s: string) => s;

  it("credit unused days: the per-day sum, what is left to pay and the new dates", () => {
    const s = upgradeSteps("UNUSED_DAYS", current, quarterly, { creditMinor: 208333, startDate: "2026-12-31", endDate: "2027-03-30" }, rs, d);
    expect(s.steps).toEqual([
      ["Paid for Monthly", "₹2,500 for 24 days"],
      ["Days not used", "20 of 24"],
      ["Credit", "₹2,500 × 20 ÷ 24 = ₹2,083.33"],
      ["To pay", "₹5,500 − ₹2,083.33 = ₹3,416.67, before any discount and tax"],
      ["New Quarterly", "2026-12-31 → 2027-03-30 (90 days)"],
    ]);
    expect(s.note).toBe("The member gets 94 days in all (4 on Monthly, 90 on Quarterly).");
  });

  it("from the first day: all of the money counts and the dates start on day one", () => {
    const s = upgradeSteps("FROM_START", current, quarterly, { creditMinor: 250000, startDate: "2026-12-27", endDate: "2027-03-26" }, rs, d);
    expect(s.steps[0]).toEqual(["Monthly is swapped from", "2026-12-27, its first day"]);
    expect(s.steps).toContainEqual(["To pay", "₹5,500 − ₹2,500 = ₹3,000, before any discount and tax"]);
    expect(s.note).toBe("The member gets 90 days, the same as buying Quarterly on 2026-12-27. It ends 4 days earlier than starting today.");
  });

  it("full credit: the gym gives the used days free and says how much", () => {
    const s = upgradeSteps("FULL", current, quarterly, { creditMinor: 250000, startDate: "2026-12-31", endDate: "2027-03-30" }, rs, d);
    expect(s.steps[0]).toEqual(["Credit", "All ₹2,500 paid for Monthly"]);
    expect(s.note).toBe("The member gets 94 days. The gym gives the 4 used days free: ₹416.67 more credit than “Credit unused days”.");
  });

  it("when the credit isn't a plain day sum (a class pack), it shows the credit without a formula", () => {
    const s = upgradeSteps("UNUSED_DAYS", current, quarterly, { creditMinor: 150000, startDate: "2026-12-31", endDate: "2027-03-30" }, rs, d);
    expect(s.steps).toContainEqual(["Credit", "₹1,500 for what isn't used"]);
    expect(s.steps.some(([label]) => label === "Days not used")).toBe(false);
  });
});
