import { describe, expect, it } from "vitest";
import { conversionText, followUpWhen, leadAge, leadGoalLine } from "@/domain/leads-view";

const TZ = "Asia/Kolkata";
// Wednesday 23 Dec 2026, 15:00 in Kolkata.
const NOW = new Date("2026-12-23T09:30:00Z");
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);

describe("leadAge", () => {
  it("counts minutes in the first hour, never zero", () => {
    expect(leadAge(ago(0), NOW, TZ)).toBe("1 min");
    expect(leadAge(ago(12), NOW, TZ)).toBe("12 min");
    expect(leadAge(ago(59), NOW, TZ)).toBe("59 min");
  });

  it("counts hours later the same day", () => {
    expect(leadAge(ago(60), NOW, TZ)).toBe("1 h");
    expect(leadAge(ago(14 * 60), NOW, TZ)).toBe("14 h");
  });

  it("names yesterday and the days of this week, in the gym's time zone", () => {
    // 23:00 on 22 Dec in Kolkata is 17:30 UTC: yesterday there, though only 16 hours ago.
    expect(leadAge(new Date("2026-12-22T17:30:00Z"), NOW, TZ)).toBe("Yesterday");
    expect(leadAge(new Date("2026-12-18T06:00:00Z"), NOW, TZ)).toBe("Friday");
  });

  it("gives the date once it's a week old", () => {
    expect(leadAge(new Date("2026-12-16T06:00:00Z"), NOW, TZ)).toBe("16 Dec");
  });
});

describe("leadGoalLine", () => {
  it("joins the goal and the time of day they want to train", () => {
    expect(leadGoalLine("WEIGHT_LOSS", "MORNING")).toBe("Weight loss, mornings");
    expect(leadGoalLine("MUSCLE_GAIN", null)).toBe("Build muscle");
    expect(leadGoalLine(null, "EVENING")).toBe("Evenings");
    expect(leadGoalLine(null, null)).toBeNull();
  });
});

describe("followUpWhen", () => {
  it("leaves out the year when the follow-up is this year, so it fits on a board card", () => {
    // 18:00 on 23 Dec in Kolkata.
    expect(followUpWhen(new Date("2026-12-23T12:30:00Z"), NOW, TZ)).toBe("23 Dec, 6:00 pm");
  });

  it("keeps the year for another year, judged in the gym's time zone", () => {
    expect(followUpWhen(new Date("2027-01-04T04:30:00Z"), NOW, TZ)).toBe("4 Jan 2027, 10:00 am");
    // 00:30 on 1 Jan 2027 in Kolkata is still 31 Dec in UTC.
    expect(followUpWhen(new Date("2026-12-31T19:00:00Z"), NOW, TZ)).toBe("1 Jan 2027, 12:30 am");
  });
});

describe("conversionText", () => {
  it("gives a percentage of new leads", () => {
    expect(conversionText(1, 4)).toBe("25%");
    expect(conversionText(0, 7)).toBe("0%");
  });

  it("says so in words when there were no new leads, instead of 0%", () => {
    expect(conversionText(2, 0)).toBe("No new leads");
  });
});
