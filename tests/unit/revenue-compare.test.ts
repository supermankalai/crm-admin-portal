import { describe, expect, it } from "vitest";
import { breakdownRows, compareMonths, cumulative, daysInMonth, PACE_FROM_DAY } from "@/domain/revenue-compare";

const days = (n: number, v: number) => Array.from({ length: n }, () => v);

describe("daysInMonth and cumulative", () => {
  it("knows month lengths, leap years included", () => {
    expect(daysInMonth("2026-12-30")).toBe(31);
    expect(daysInMonth("2026-02-10")).toBe(28);
    expect(daysInMonth("2028-02-10")).toBe(29);
    expect(daysInMonth("2026-11-01")).toBe(30);
  });
  it("adds up a running total", () => {
    expect(cumulative([1, 2, 3])).toEqual([1, 3, 6]);
    expect(cumulative([])).toEqual([]);
  });
});

describe("compareMonths", () => {
  it("compares the same days of last month and says how far ahead", () => {
    const r = compareMonths({ today: "2026-12-30", thisDaily: days(30, 1000), lastDaily: days(30, 900), firstDay: "2025-01-04" });
    expect(r.day).toBe(30);
    expect(r.net).toBe(30000);
    expect(r.lastSameSpan).toBe(27000);
    expect(r.diff).toBe(3000);
    expect(r.pct).toBeCloseTo(11.11, 1);
    expect(r.thisLabel).toBe("1–30 Dec");
    expect(r.lastLabel).toBe("1–30 Nov");
    expect(r.lastMonthTotal).toBe(27000);
    expect(r.averageADay).toBe(1000);
  });

  it("projects the month only from day 7", () => {
    const early = compareMonths({ today: "2026-12-06", thisDaily: days(6, 1000), lastDaily: days(30, 900), firstDay: "2025-01-04" });
    expect(early.day).toBeLessThan(PACE_FROM_DAY);
    expect(early.pace).toBeNull();
    const later = compareMonths({ today: "2026-12-10", thisDaily: days(10, 615000), lastDaily: days(30, 900), firstDay: "2025-01-04" });
    expect(later.pace).toBe(19070000); // ₹61,500 a day × 31 = ₹1,90,650, shown to the ₹100
  });

  it("uses all of a shorter last month and says so", () => {
    const r = compareMonths({ today: "2026-03-30", thisDaily: days(30, 100), lastDaily: days(28, 100), firstDay: "2025-01-04" });
    expect(r.lastSameSpan).toBe(2800);
    expect(r.lastIsWholeMonth).toBe(true);
    expect(r.lastLabel).toBe("all of February");
  });

  it("has nothing to compare with in a gym's first month", () => {
    const r = compareMonths({ today: "2026-12-20", thisDaily: days(20, 500), lastDaily: days(30, 0), firstDay: "2026-12-12" });
    expect(r.firstMonth).toBe(true);
    expect(r.lastSameSpan).toBeNull();
    expect(r.diff).toBeNull();
    expect(r.pct).toBeNull();
  });

  it("gives no percentage when last month had nothing by this date", () => {
    const r = compareMonths({ today: "2026-12-03", thisDaily: [100, 0, 0], lastDaily: [0, 0, 0, ...days(27, 50)], firstDay: "2025-01-04" });
    expect(r.diff).toBe(100);
    expect(r.pct).toBeNull();
  });

  it("finds the best day and ignores a month with no payments", () => {
    const r = compareMonths({ today: "2026-12-04", thisDaily: [100, 400, 200, 0], lastDaily: days(30, 10), firstDay: "2025-01-04" });
    expect(r.bestDay).toEqual({ day: 2, net: 400 });
    const none = compareMonths({ today: "2026-12-01", thisDaily: [0], lastDaily: days(30, 10), firstDay: "2025-01-04" });
    expect(none.bestDay).toBeNull();
  });
});

describe("breakdownRows", () => {
  const rows = [
    { key: "memberships", now: 138000, before: 122200 },
    { key: "pt", now: 32000, before: 27500 },
    { key: "shop", now: 9500, before: 12700 },
    { key: "other", now: 5000, before: 9000 },
  ] as const;
  it("puts the biggest rise first when the month is ahead", () => {
    expect(breakdownRows([...rows], true).map((r) => r.key)).toEqual(["memberships", "pt", "shop", "other"]);
  });
  it("puts the biggest drop first when the month is behind", () => {
    expect(breakdownRows([...rows], false).map((r) => r.key)).toEqual(["other", "shop", "pt", "memberships"]);
  });
  it("drops kinds with nothing in either month", () => {
    expect(breakdownRows([{ key: "shop", now: 0, before: 0 }, { key: "pt", now: 5, before: 0 }], true).map((r) => r.key)).toEqual(["pt"]);
  });
});
