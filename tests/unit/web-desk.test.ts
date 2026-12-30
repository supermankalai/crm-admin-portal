import { describe, expect, it } from "vitest";
import { buildStories, greetingFor, hourlyProfile, joinsLine, niceScale, storyHeadline, usualLine, weekOfMonth, weekdayName, whenFrom } from "@/domain/desk";

describe("joinsLine", () => {
  it("compares this month's joins with the same days of last month", () => {
    expect(joinsLine(13, 9, "November")).toEqual({ text: "4 more than November by this date", tone: "good" });
    expect(joinsLine(5, 8, "November")).toEqual({ text: "3 fewer than November by this date", tone: "warn" });
    expect(joinsLine(6, 6, "November")).toEqual({ text: "Same as November by this date", tone: "muted" });
  });
});

describe("weekOfMonth", () => {
  it("puts days 1-7 in week 0, 8-14 in week 1 and 29-31 in week 4", () => {
    expect(weekOfMonth("2026-12-01")).toBe(0);
    expect(weekOfMonth("2026-12-07")).toBe(0);
    expect(weekOfMonth("2026-12-08")).toBe(1);
    expect(weekOfMonth("2026-12-28")).toBe(3);
    expect(weekOfMonth("2026-12-29")).toBe(4);
    expect(weekOfMonth("2026-12-31")).toBe(4);
  });
});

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
    const p = hourlyProfile(rows, today, 10, 0);
    const six = p.hours.find((h) => h.hour === 6)!;
    expect(six.today).toBe(10);
    expect(six.usual).toBe(6);
    expect(p.hasUsual).toBe(true);
  });

  it("shows 5 AM to 10 PM, widened when check-ins fall outside", () => {
    expect(hourlyProfile([], today, 9, 0).hours.map((h) => h.hour)).toEqual(Array.from({ length: 18 }, (_, i) => i + 5));
    const late = hourlyProfile([{ day: today, hour: 23, n: 2 }, { day: "2026-12-20", hour: 4, n: 1 }], today, 23, 0);
    expect(late.hours[0].hour).toBe(4);
    expect(late.hours.at(-1)!.hour).toBe(23);
  });

  it("compares today with the usual count by the end of the current hour", () => {
    const rows = [
      { day: today, hour: 6, n: 10 },
      { day: today, hour: 7, n: 5 },
      { day: "2026-12-20", hour: 6, n: 6 },
      { day: "2026-12-20", hour: 7, n: 4 },
      { day: "2026-12-20", hour: 18, n: 20 },
    ];
    const p = hourlyProfile(rows, today, 7, 59);
    expect(p.todaySoFar).toBe(15);
    expect(p.usualSoFar).toBe(10);
  });

  it("counts only the elapsed part of the current hour", () => {
    const rows = [
      { day: today, hour: 17, n: 12 },
      { day: "2026-12-20", hour: 17, n: 12 },
      { day: "2026-12-20", hour: 18, n: 40 },
    ];
    // 6:06 PM: 12 so far against a usual 12 + 40 × 6/60 = 16, not 52 (the rush hasn't started yet).
    expect(hourlyProfile(rows, today, 18, 6).usualSoFar).toBe(16);
  });

  it("has no usual figure before any past check-ins exist", () => {
    const p = hourlyProfile([{ day: today, hour: 6, n: 3 }], today, 8, 0);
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

  it("does not call members up while they are falling now, even if above where they started", () => {
    const r = buildStories({ months, activeMembers: [33, 55, 100, 110, 60, 48], revenue: null, visits: [5, 5, 5, 5, 5, 1] });
    expect(r.stories.find((s) => s.key === "members")).toMatchObject({ up: false, change: 15 });
    expect(r.defaultKey).toBe("visits");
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

describe("whenFrom", () => {
  const today = "2026-12-27"; // a Sunday

  it("names nearby days in words and farther ones by date", () => {
    expect(whenFrom("2026-12-27", today)).toBe("today");
    expect(whenFrom("2026-12-28", today)).toBe("tomorrow");
    expect(whenFrom("2026-12-26", today)).toBe("yesterday");
    expect(whenFrom("2026-12-29", today)).toBe("on Tuesday");
    expect(whenFrom("2026-12-22", today)).toBe("on Tuesday");
    expect(whenFrom("2026-12-20", today)).toBe("on 20 Dec");
    expect(whenFrom("2027-01-05", today)).toBe("on 5 Jan");
  });

  it("knows the weekday of a date", () => {
    expect(weekdayName("2026-12-27")).toBe("Sunday");
    expect(weekdayName("2027-01-01")).toBe("Friday");
  });
});

describe("usualLine", () => {
  it("says how today compares with a usual weekday by this hour", () => {
    expect(usualLine(30, 24, true, "Sunday")).toEqual({ text: "6 more than a usual Sunday by now", tone: "good" });
    expect(usualLine(20, 24, true, "Sunday")).toEqual({ text: "4 fewer than a usual Sunday by now", tone: "muted" });
    expect(usualLine(24, 24, true, "Sunday")).toEqual({ text: "Same as a usual Sunday by now", tone: "muted" });
  });

  it("promises the comparison when there is no past week yet", () => {
    expect(usualLine(3, 0, false, "Sunday")).toEqual({ text: "Compared with a usual Sunday from next week", tone: "muted" });
  });
});

describe("storyHeadline", () => {
  const months = ["2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"];
  const money = (minor: number) => `₹${minor / 100}`;
  const story = (r: ReturnType<typeof buildStories>, key: string) => r.stories.find((s) => s.key === key)!;

  it("leads with the member gain", () => {
    const r = buildStories({ months, activeMembers: [10, 12, 14, 15, 18, 22], revenue: null, visits: [1, 1, 1, 1, 1, 1] });
    expect(storyHeadline(story(r, "members"), money)).toEqual({ figure: "+12", caption: "active members since July" });
  });

  it("gives the revenue rise of the last full month", () => {
    const r = buildStories({ months, activeMembers: [9, 9, 9, 9, 9, 9], revenue: [1, 1, 1, 100_000, 120_000, 30_000], visits: [1, 1, 1, 1, 1, 1] });
    expect(storyHeadline(story(r, "revenue"), money)).toEqual({ figure: "+20%", caption: "more revenue in November than October" });
  });

  it("counts workouts since the first month that had any", () => {
    const r = buildStories({ months, activeMembers: [9, 9, 9, 9, 9, 8], revenue: null, visits: [0, 0, 5, 10, 8, 3] });
    expect(storyHeadline(story(r, "visits"), money)).toEqual({ figure: "26", caption: "workouts logged since September" });
  });

  it("states the plain current value when it did not go up", () => {
    const r = buildStories({ months, activeMembers: [10, 10, 10, 10, 10, 10], revenue: [0, 0, 0, 0, 0, 5_000], visits: [4, 4, 4, 4, 4, 1] });
    expect(storyHeadline(story(r, "members"), money)).toEqual({ figure: "10", caption: "active members today" });
    expect(storyHeadline(story(r, "revenue"), money)).toEqual({ figure: "₹50", caption: "collected so far in December" });
  });

  it("has nothing to say about an empty series", () => {
    const r = buildStories({ months, activeMembers: [0, 0, 0, 0, 0, 0], revenue: null, visits: [0, 0, 0, 0, 0, 0] });
    expect(storyHeadline(story(r, "members"), money)).toBeNull();
    expect(storyHeadline(story(r, "visits"), money)).toBeNull();
  });
});

describe("niceScale", () => {
  it("fits a rise in round steps instead of starting at zero", () => {
    expect(niceScale([402, 410, 409, 418, 425, 431])).toEqual({ domain: [380, 440], ticks: [380, 400, 420, 440] });
  });

  it("starts at zero when the data starts near zero", () => {
    expect(niceScale([0, 0, 5, 15, 23, 26])).toEqual({ domain: [0, 40], ticks: [0, 10, 20, 30, 40] });
  });

  it("keeps whole steps for a flat series", () => {
    expect(niceScale([10, 10, 10])).toEqual({ domain: [9, 11], ticks: [9, 10, 11] });
  });
});
