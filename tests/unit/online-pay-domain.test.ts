import { describe, expect, it } from "vitest";
import {
  formatStartDay,
  isTestKey,
  KEY_ID_PATTERN,
  ONLINE_PAY_LIMITS,
  paidMessage,
  SELL_ONLINE_PROBLEM_TEXT,
  sellOnlineProblem,
  SWITCH_PROBLEM_TEXT,
  switchProblem,
} from "@/domain/online-pay";
import { onlinePayAttentionText, onlinePaymentReceivedText, preferenceFor } from "@/domain/notifications";
import { razorpayKeysSchema, startPurchaseSchema } from "@/lib/validation/online-pay";
import { membershipPlanSchema } from "@/lib/validation/plans";

const plan = (over: Partial<{ type: string; isActive: boolean; priceMinor: number }> = {}) => ({ type: "MONTHLY", isActive: true, priceMinor: 500000, ...over });

describe("online payment rules", () => {
  it("limits", () => {
    expect(ONLINE_PAY_LIMITS).toEqual({ reuseMinutes: 30, expireHours: 24, minTotalMinor: 100, linkTtlSeconds: 1800, keyRetireHours: 24 });
  });

  it("test and live keys", () => {
    expect(isTestKey("rzp_test_abc123")).toBe(true);
    expect(isTestKey("rzp_live_abc123")).toBe(false);
    expect(KEY_ID_PATTERN.test("rzp_live_abc123")).toBe(true);
    expect(KEY_ID_PATTERN.test("rzp_x_1")).toBe(false);
    expect(KEY_ID_PATTERN.test("key")).toBe(false);
  });

  it("which plans can be sold online", () => {
    expect(sellOnlineProblem(plan(), 0, "INR")).toBeNull();
    expect(sellOnlineProblem(plan({ type: "TRIAL" }), 0, "INR")).toBe("trial");
    expect(sellOnlineProblem(plan({ isActive: false }), 0, "INR")).toBe("inactive");
    expect(sellOnlineProblem(plan({ priceMinor: 99 }), 0, "INR")).toBe("too_small");
    // 85 paise + 18% tax (15) = 100: just enough.
    expect(sellOnlineProblem(plan({ priceMinor: 85 }), 1800, "INR")).toBeNull();
    expect(sellOnlineProblem(plan(), 0, "USD")).toBe("currency");
    expect(SELL_ONLINE_PROBLEM_TEXT.too_small).toBe("Online payment needs a total of at least ₹1");
    expect(SELL_ONLINE_PROBLEM_TEXT.trial).toBe("Trial plans can't be sold online");
  });

  it("when the switch can be on (keys, then currency, then plans)", () => {
    expect(switchProblem({ connected: false, currency: "USD", sellablePlans: 0 })).toBe("keys");
    expect(switchProblem({ connected: true, currency: "USD", sellablePlans: 0 })).toBe("currency");
    expect(switchProblem({ connected: true, currency: "INR", sellablePlans: 0 })).toBe("plans");
    expect(switchProblem({ connected: true, currency: "INR", sellablePlans: 1 })).toBeNull();
    expect(SWITCH_PROBLEM_TEXT.plans).toBe('Tick "Sell online" on at least one plan');
  });

  it("member copy", () => {
    expect(formatStartDay("2027-01-15")).toBe("15 Jan");
    expect(paidMessage("6 Months", "2027-01-15")).toBe("Paid. Your 6 Months plan starts 15 Jan");
  });

  it("notification texts", () => {
    expect(onlinePaymentReceivedText("6 Months", "2027-01-15")).toEqual({ title: "Payment received", body: "Your 6 Months plan starts 15 Jan." });
    expect(onlinePayAttentionText("renewed", { member: "Priya Raman", plan: "6 Months", total: "₹9,000" })).toEqual({ title: "Priya Raman renewed online", body: "6 Months, ₹9,000" });
    expect(onlinePayAttentionText("not_applied", { member: "Priya", plan: "6 Months", total: "₹9,000" }).title).toBe("Online payment not applied");
    expect(preferenceFor("ONLINE_PAYMENT_RECEIVED", "member")).toBe("payments");
    expect(preferenceFor("ONLINE_PAYMENT_ATTENTION", "staff")).toBe("staffAlerts");
  });

  it("validation", () => {
    const ok = razorpayKeysSchema.parse({ keyId: " rzp_test_abc123 ", keySecret: " secret12 ", webhookSecret: "hook-secret" });
    expect(ok).toEqual({ keyId: "rzp_test_abc123", keySecret: "secret12", webhookSecret: "hook-secret" });
    expect(razorpayKeysSchema.safeParse({ keyId: "rzp_test_abc123", keySecret: "1234567", webhookSecret: "hook-secret" }).success).toBe(false);
    expect(razorpayKeysSchema.safeParse({ keyId: "nope", keySecret: "secret12", webhookSecret: "hook-secret" }).success).toBe(false);
    expect(startPurchaseSchema.safeParse({ planId: "" }).success).toBe(false);
    const base = { name: "Gold", description: "", type: "MONTHLY", price: "100", durationDays: "30", classCredits: "", allowFreeze: false, maxFreezeDays: "0", cancellationNoticeDays: "0", cancellationFee: "0", isActive: true };
    expect(membershipPlanSchema.parse(base).sellOnline).toBe(false);
    expect(membershipPlanSchema.parse({ ...base, sellOnline: true }).sellOnline).toBe(true);
  });
});
