import { describe, expect, it } from "vitest";
import {
  customExtraProblem,
  customMinimumMinor,
  extendEndDate,
  extraDays,
  extraLabel,
  extraTimeLabel,
  offerOpen,
  offerPresets,
  offerStatus,
  offerSummary,
  planRateMinor,
  saleAudience,
  type OfferRecord,
} from "@/domain/offers";

const offer = (o: Partial<OfferRecord> = {}): OfferRecord => ({
  id: "o1",
  name: "New year offer",
  extraCount: 15,
  extraUnit: "DAYS",
  extraPriceMinor: 0,
  audiences: ["NEW_MEMBERS"],
  startsOn: null,
  endsOn: null,
  isActive: true,
  ...o,
});

describe("extendEndDate", () => {
  it("adds days and weeks", () => {
    expect(extendEndDate("2027-01-30", 15, "DAYS")).toBe("2027-02-14");
    expect(extendEndDate("2027-01-30", 2, "WEEKS")).toBe("2027-02-13");
  });
  it("adds calendar months, kept inside the month", () => {
    expect(extendEndDate("2027-01-30", 1, "MONTHS")).toBe("2027-02-28");
    expect(extendEndDate("2028-01-31", 1, "MONTHS")).toBe("2028-02-29");
    expect(extendEndDate("2027-03-15", 2, "MONTHS")).toBe("2027-05-15");
    expect(extendEndDate("2027-11-30", 3, "MONTHS")).toBe("2028-02-29");
    expect(extendEndDate("2027-12-31", 12, "MONTHS")).toBe("2028-12-31");
  });
  it("counts the days added", () => {
    expect(extraDays("2027-01-30", 1, "MONTHS")).toBe(29);
    expect(extraDays("2027-03-15", 15, "DAYS")).toBe(15);
  });
});

describe("prices", () => {
  it("works out the lowest price and the plan rate per day", () => {
    expect(customMinimumMinor(80000, 30)).toBe(80000);
    expect(customMinimumMinor(80000, 15)).toBe(40000);
    expect(customMinimumMinor(0, 30)).toBe(0);
    expect(planRateMinor({ priceMinor: 250000, durationDays: 30 }, 15)).toBe(125000);
    expect(planRateMinor({ priceMinor: 650000, durationDays: 90 }, 30)).toBe(216667);
  });
  it("refuses front desk below the lowest price and asks owners for a reason", () => {
    const base = { days: 30, priceMinor: 50000, minMonthMinor: 80000 };
    expect(customExtraProblem({ ...base, canGoBelow: false, reason: null })).toBe("below_minimum");
    expect(customExtraProblem({ ...base, canGoBelow: true, reason: null })).toBe("reason_needed");
    expect(customExtraProblem({ ...base, canGoBelow: true, reason: "Long-time member" })).toBeNull();
    expect(customExtraProblem({ ...base, priceMinor: 80000, canGoBelow: false, reason: null })).toBeNull();
    // No lowest price set: front desk can't give custom time at all (else it's free months, no reason); owners can.
    expect(customExtraProblem({ days: 30, priceMinor: 0, minMonthMinor: 0, canGoBelow: false, reason: null })).toBe("no_minimum");
    expect(customExtraProblem({ days: 30, priceMinor: 50000, minMonthMinor: 0, canGoBelow: false, reason: null })).toBe("no_minimum");
    expect(customExtraProblem({ days: 30, priceMinor: 0, minMonthMinor: 0, canGoBelow: true, reason: null })).toBeNull();
  });
});

describe("offers", () => {
  it("is open only for its audience, while on and inside its dates", () => {
    expect(offerOpen(offer(), "NEW_MEMBERS", "2027-01-10")).toBe(true);
    expect(offerOpen(offer(), "RENEWALS", "2027-01-10")).toBe(false);
    expect(offerOpen(offer({ isActive: false }), "NEW_MEMBERS", "2027-01-10")).toBe(false);
    expect(offerOpen(offer({ endsOn: "2027-01-31" }), "NEW_MEMBERS", "2027-01-31")).toBe(true);
    expect(offerOpen(offer({ endsOn: "2027-01-31" }), "NEW_MEMBERS", "2027-02-01")).toBe(false);
    expect(offerOpen(offer({ startsOn: "2027-02-01" }), "NEW_MEMBERS", "2027-01-31")).toBe(false);
  });
  it("shows its status", () => {
    expect(offerStatus(offer({ endsOn: "2027-01-31" }), "2027-02-01")).toBe("ended");
    expect(offerStatus(offer({ startsOn: "2027-02-01" }), "2027-01-01")).toBe("upcoming");
    expect(offerStatus(offer({ isActive: false }), "2027-01-01")).toBe("off");
    expect(offerStatus(offer(), "2027-01-01")).toBe("on");
  });
  it("labels the extra time", () => {
    const money = (m: number) => `₹${m / 100}`;
    expect(extraTimeLabel(1, "WEEKS")).toBe("1 week");
    expect(extraTimeLabel(2, "MONTHS")).toBe("2 months");
    expect(offerSummary(offer(), money)).toBe("+15 days free");
    expect(offerSummary(offer({ extraCount: 1, extraUnit: "MONTHS", extraPriceMinor: 50000 }), money)).toBe("+1 month for ₹500 more");
    expect(extraLabel(1, "MONTHS", "New year offer")).toBe("+1 month (New year offer)");
    expect(extraLabel(10, "DAYS", null)).toBe("+10 days extra time");
  });
  it("tells a new member from a renewal", () => {
    expect(saleAudience(false)).toBe("NEW_MEMBERS");
    expect(saleAudience(true)).toBe("RENEWALS");
  });
  it("suggests ready-made offers, the long-plan one only on long plans", () => {
    const monthly = offerPresets({ priceMinor: 250000, durationDays: 30 });
    expect(monthly.map((p) => p.key)).toEqual(["join_bonus", "pay_little_more", "renew_early"]);
    expect(monthly[1]!.extraPriceMinor).toBe(80000);
    const yearly = offerPresets({ priceMinor: 1800000, durationDays: 365 });
    expect(yearly.map((p) => p.key)).toContain("long_plan");
  });
});
