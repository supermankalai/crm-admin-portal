import { describe, expect, it } from "vitest";
import { usageSummary } from "@/domain/plan-limits";
import { gymStatusView, humanizeEnum, periodText, subscriptionStatusView } from "@/domain/status-views";

describe("humanizeEnum", () => {
  it("turns an enum into words", () => {
    expect(humanizeEnum("PAST_DUE")).toBe("Past due");
    expect(humanizeEnum("ACTIVE")).toBe("Active");
  });
});

describe("gymStatusView", () => {
  it("maps known statuses to words and tones", () => {
    expect(gymStatusView("SUSPENDED")).toEqual({ label: "Suspended", tone: "warn" });
    expect(gymStatusView("ACTIVE")).toEqual({ label: "Active", tone: "good" });
    expect(gymStatusView("TRIAL")).toEqual({ label: "Trial", tone: "info" });
    expect(gymStatusView("CANCELLED")).toEqual({ label: "Cancelled", tone: "bad" });
  });

  it("says an unknown status in words, neutral", () => {
    expect(gymStatusView("ON_HOLD")).toEqual({ label: "On hold", tone: "neutral" });
  });
});

describe("subscriptionStatusView", () => {
  it("maps known statuses to words and tones", () => {
    expect(subscriptionStatusView("PAST_DUE")).toEqual({ label: "Past due", tone: "warn" });
    expect(subscriptionStatusView("TRIALING")).toEqual({ label: "Trialing", tone: "info" });
    expect(subscriptionStatusView("CANCELLED").tone).toBe("bad");
    expect(subscriptionStatusView("EXPIRED").tone).toBe("warn");
  });
});

describe("periodText", () => {
  const d = new Date("2027-01-03T00:00:00Z");
  const fmt = () => "3 Jan 2027";

  it("says when a trial ends and how many days are left", () => {
    expect(periodText({ isTrial: true, endsAt: d, daysRemaining: 7 }, fmt)).toBe("Trial ends 3 Jan 2027, 7 days left");
  });

  it("uses one day in the singular", () => {
    expect(periodText({ isTrial: false, endsAt: d, daysRemaining: 1 }, fmt)).toBe("Current period ends 3 Jan 2027, 1 day left");
  });

  it("says a period has ended once no days are left", () => {
    expect(periodText({ isTrial: true, endsAt: d, daysRemaining: 0 }, fmt)).toBe("Trial ended 3 Jan 2027");
    expect(periodText({ isTrial: false, endsAt: d, daysRemaining: -4 }, fmt)).toBe("Period ended 3 Jan 2027");
  });

  it("says when there is no period", () => {
    expect(periodText({ isTrial: false, endsAt: null, daysRemaining: null }, fmt)).toBe("No active period");
  });
});

describe("usageSummary", () => {
  it("gives the fill and plain words under the limit", () => {
    expect(usageSummary(12, 50)).toEqual({ pct: 24, level: "ok", text: "12 of 50" });
  });

  it("warns when almost full", () => {
    expect(usageSummary(48, 50)).toEqual({ pct: 96, level: "near", text: "48 of 50, almost full" });
  });

  it("caps the fill at the limit and over it", () => {
    expect(usageSummary(55, 50)).toEqual({ pct: 100, level: "full", text: "55 of 50, limit reached" });
  });

  it("treats a limit of zero as full", () => {
    expect(usageSummary(0, 0)).toEqual({ pct: 100, level: "full", text: "0 of 0, limit reached" });
  });

  it("groups digits the Indian way", () => {
    expect(usageSummary(1500, 2000).text).toBe("1,500 of 2,000");
  });
});
