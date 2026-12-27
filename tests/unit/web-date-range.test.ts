import { describe, expect, it } from "vitest";
import { presetFor, rangePreset } from "@/domain/date-range";

describe("rangePreset", () => {
  it("this month runs from the 1st to today", () => {
    expect(rangePreset("month", "2026-12-27")).toEqual({ from: "2026-12-01", to: "2026-12-27" });
  });

  it("this month on the 1st is just today", () => {
    expect(rangePreset("month", "2026-12-01")).toEqual({ from: "2026-12-01", to: "2026-12-01" });
  });

  it("last 30 days counts today", () => {
    expect(rangePreset("30d", "2026-12-27")).toEqual({ from: "2026-11-28", to: "2026-12-27" });
  });

  it("last 90 days counts today", () => {
    expect(rangePreset("90d", "2026-12-27")).toEqual({ from: "2026-09-29", to: "2026-12-27" });
  });
});

describe("presetFor", () => {
  it("names the preset a range matches", () => {
    expect(presetFor("2026-11-28", "2026-12-27", "2026-12-27")).toBe("30d");
    expect(presetFor("2026-12-01", "2026-12-27", "2026-12-27")).toBe("month");
    expect(presetFor("2026-09-29", "2026-12-27", "2026-12-27")).toBe("90d");
  });

  it("prefers this month when it is also the last 30 days", () => {
    expect(presetFor("2026-11-01", "2026-11-30", "2026-11-30")).toBe("month");
  });

  it("calls anything else custom", () => {
    expect(presetFor("2026-12-01", "2026-12-20", "2026-12-27")).toBe("custom");
    expect(presetFor("2026-11-27", "2026-12-26", "2026-12-27")).toBe("custom");
  });
});
