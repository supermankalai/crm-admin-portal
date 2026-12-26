import { describe, expect, it } from "vitest";
import { buildStories, greetingFor, hourlyProfile } from "@/domain/desk";

describe("greetingFor", () => {
  it("greets by the gym's local hour", () => {
    expect(greetingFor(5)).toBe("Good morning");
    expect(greetingFor(11)).toBe("Good morning");
    expect(greetingFor(12)).toBe("Good afternoon");
    expect(greetingFor(16)).toBe("Good afternoon");
    expect(greetingFor(17)).toBe("Good evening");
    expect(greetingFor(21)).toBe("Good evening");
    expect(greetingFor(22)).toBe("Working late");
    expect(greetingFor(3)).toBe("Working late");
  });
});

describe("hourlyProfile", () => {
  const today = "2026-12-27";
  it("averages only past weekdays that had check-ins", () => {
    const rows = [
      { day: today, hour: 6, n: 10 },
      { day: "2026-12-20", hour: 6, n: 8 },
      { day: "2026-12-13", hour: 6, n: 4 },
      // 6 Dec and 29 Nov had no check-ins at all (gym closed or new), so they don't drag the average down
    ];
    const p = hourlyProfile(rows, today, 10);
    const six = p.hours.find((h) => h.hour === 6)!;
    expect(six.today).toBe(10);
    expect(six.usual).toBe(6);
    expect(p.hasUsual).toBe(true);
  });

  it("shows 5 AM to 10 PM, widened when check-ins fall outside", () => {
    expect(hourlyProfile([], today, 9).hours.map((h) => h.hour)).toEqual(Array.from({ length: 18 }, (_, i) => i + 5));
    const late = hourlyProfile([{ day: today, hour: 23, n: 2 }, { day: "2026-12-20", hour: 4, n: 1 }], today, 23);
    expect(late.hours[0].hour).toBe(4);
    expect(late.hours.at(-1)!.hour).toBe(23);
  });

  it("compares today with the usual count up to the current hour", () => {
    const rows = [
      { day: today, hour: 6, n: 10 },
      { day: today, hour: 7, n: 5 },
      { day: "2026-12-20", hour: 6, n: 6 },
      { day: "2026-12-20", hour: 7, n: 4 },
      { day: "2026-12-20", hour: 18, n: 20 },
    ];
    const p = hourlyProfile(rows, today, 7);
    expect(p.todaySoFar).toBe(15);
    expect(p.usualSoFar).toBe(10);
  });

  it("has no usual figure before any past check-ins exist", () => {
    const p = hourlyProfile([{ day: today, hour: 6, n: 3 }], today, 8);
    expect(p.hasUsual).toBe(false);
    expect(p.usualSoFar).toBe(0);
  });
});

describe("buildStories", () => {
  const months = ["2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"];

  it("leads with members when active members went up", () => {
    const r = buildStories({ months, activeMembers: [100, 104, 110, 112, 115, 118], revenue: [5, 5, 5, 5, 5, 1], visits: [9, 9, 9, 9, 9, 2] });
    expect(r.defaultKey).toBe("members");
    const m = r.stories.find((s) => s.key === "members")!;
    expect(m).toMatchObject({ up: true, change: 18, cumulative: false });
  });

  it("leads with revenue when members are flat and the last full month beat the one before", () => {
    const r = buildStories({ months, activeMembers: [90, 90, 90, 90, 90, 90], revenue: [100, 100, 100, 100_000, 112_000, 30_000], visits: [5, 5, 5, 5, 5, 1] });
    expect(r.defaultKey).toBe("revenue");
    expect(r.stories.find((s) => s.key === "revenue")).toMatchObject({ up: true, change: 12 });
  });

  it("falls back to cumulative visits when nothing went up", () => {
    const r = buildStories({ months, activeMembers: [90, 88, 85, 85, 84, 80], revenue: [9, 9, 9, 9, 8, 1], visits: [300, 280, 260, 250, 240, 60] });
    expect(r.defaultKey).toBe("visits");
    const v = r.stories.find((s) => s.key === "visits")!;
    expect(v.cumulative).toBe(true);
    expect(v.change).toBeNull();
    expect(v.points.map((p) => p.value)).toEqual([300, 580, 840, 1090, 1330, 1390]);
    for (let i = 1; i < v.points.length; i++) expect(v.points[i].value).toBeGreaterThanOrEqual(v.points[i - 1].value);
  });

  it("never divides by zero when the month before had nothing", () => {
    const r = buildStories({ months, activeMembers: [0, 0, 0, 0, 0, 0], revenue: [0, 0, 0, 0, 0, 0], visits: [0, 0, 0, 0, 7, 3] });
    const v = r.stories.find((s) => s.key === "visits");
    expect(r.stories.find((s) => s.key === "revenue")).toMatchObject({ up: false, change: null });
    // Visits went from 0 to 7: no percentage, but the cumulative fallback still tells the truth.
    expect(v).toMatchObject({ cumulative: true, change: null });
  });

  it("leaves revenue out without the financial permission", () => {
    const r = buildStories({ months, activeMembers: [1, 1, 1, 1, 1, 1], revenue: null, visits: [1, 1, 1, 1, 2, 1] });
    expect(r.stories.map((s) => s.key)).toEqual(["members", "visits"]);
    expect(r.defaultKey).toBe("visits");
  });

  it("starts a brand-new gym on members with nothing to claim", () => {
    const r = buildStories({ months, activeMembers: [0, 0, 0, 0, 0, 0], revenue: null, visits: [0, 0, 0, 0, 0, 0] });
    expect(r.defaultKey).toBe("members");
    expect(r.stories.every((s) => !s.up)).toBe(true);
  });
});
