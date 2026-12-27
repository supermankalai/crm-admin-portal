import { describe, expect, it } from "vitest";
import { memberRowStatus, usualVisitTime, visitCalendar } from "@/domain/member-list";
import { formatMoneyFigure } from "@/domain/money";

const today = "2026-12-27"; // a Sunday
const row = (over: Partial<Parameters<typeof memberRowStatus>[0]>) => ({
  prospect: false,
  status: "active" as const,
  startDate: "2026-12-01",
  endDate: "2027-02-04",
  cancelling: false,
  renewed: false,
  ...over,
});

describe("formatMoneyFigure", () => {
  it("drops .00 but keeps real paise", () => {
    expect(formatMoneyFigure(21_936_200, "INR")).toBe("₹2,19,362");
    expect(formatMoneyFigure(445_110, "INR")).toBe("₹4,451.10");
    expect(formatMoneyFigure(0, "INR")).toBe("₹0");
  });
});

describe("memberRowStatus", () => {
  it("names people without a running membership", () => {
    expect(memberRowStatus(row({ prospect: true, status: "none", startDate: null, endDate: null }), today)).toEqual({ tone: "neutral", text: "Trial visitor" });
    expect(memberRowStatus(row({ status: "none", startDate: null, endDate: null }), today)).toEqual({ tone: "neutral", text: "No membership" });
    expect(memberRowStatus(row({ status: "expired", endDate: "2026-11-08" }), today)).toEqual({ tone: "bad", text: "Expired" });
    expect(memberRowStatus(row({ status: "frozen" }), today)).toEqual({ tone: "info", text: "Frozen" });
  });

  it("counts days left, warning in the last week", () => {
    expect(memberRowStatus(row({ endDate: today }), today)).toEqual({ tone: "warn", text: "Last day" });
    expect(memberRowStatus(row({ endDate: "2026-12-29" }), today)).toEqual({ tone: "warn", text: "3 days left" });
    expect(memberRowStatus(row({ endDate: "2027-02-04" }), today)).toEqual({ tone: "good", text: "40 days left" });
  });

  it("doesn't warn about a member who already renewed", () => {
    expect(memberRowStatus(row({ endDate: "2026-12-29", renewed: true }), today)).toEqual({ tone: "good", text: "Renewed" });
    expect(memberRowStatus(row({ endDate: "2027-02-04", renewed: true }), today)).toEqual({ tone: "good", text: "40 days left" });
  });

  it("shows cancelling and not-yet-started memberships", () => {
    expect(memberRowStatus(row({ endDate: "2027-01-05", cancelling: true }), today)).toEqual({ tone: "warn", text: "Cancelling, 10 days left" });
    expect(memberRowStatus(row({ startDate: "2027-01-03", endDate: "2027-02-01" }), today)).toEqual({ tone: "neutral", text: "Starts 3 Jan" });
  });
});

describe("visitCalendar", () => {
  const cols = visitCalendar(["2026-12-27", "2026-12-21", "2026-07-01"], today);

  it("lays out 26 weeks, Monday first, with today in the last column", () => {
    expect(cols).toHaveLength(26);
    expect(cols.every((c) => c.length === 7)).toBe(true);
    expect(cols[25][0].date).toBe("2026-12-21"); // Monday of this week
    expect(cols[25][6]).toEqual({ date: "2026-12-27", visited: true, today: true, future: false });
    expect(cols[0][0].date).toBe("2026-06-29");
  });

  it("marks visit days and days still to come", () => {
    expect(cols[25][0].visited).toBe(true);
    expect(cols[0][2]).toMatchObject({ date: "2026-07-01", visited: true });
    expect(cols[25][1].visited).toBe(false);
    const thursday = visitCalendar([], "2026-12-24")[25];
    expect(thursday[3].today).toBe(true);
    expect(thursday[4].future).toBe(true);
  });
});

describe("usualVisitTime", () => {
  it("names the most common hour once there are a few visits", () => {
    expect(usualVisitTime([6, 6, 6, 7, 18])).toBe("6–7 AM");
    expect(usualVisitTime([18, 18, 18])).toBe("6–7 PM");
    expect(usualVisitTime([11, 11, 11])).toBe("11 AM–12 PM");
    expect(usualVisitTime([0, 0, 0])).toBe("12–1 AM");
  });

  it("says nothing with too few visits", () => {
    expect(usualVisitTime([6, 7])).toBeNull();
    expect(usualVisitTime([])).toBeNull();
  });
});
