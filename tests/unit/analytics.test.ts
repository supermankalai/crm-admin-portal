import { describe, expect, it } from "vitest";
import { buildInsights, frequencyBucket, frequencyWindow, FREQUENCY_BUCKETS, missYouMessage, perWeek, riskLevel, sharePct, type InsightInput } from "@/domain/analytics";

describe("riskLevel", () => {
  it("is high when someone stopped coming and their plan ends within 30 days", () => {
    expect(riskLevel({ daysSinceVisit: 14, endsInDays: 30, visitsNow: 0, visitsBefore: 2 })).toBe("high");
    expect(riskLevel({ daysSinceVisit: null, endsInDays: 5, visitsNow: 0, visitsBefore: 0, memberForDays: 40 })).toBe("high");
  });
  it("is not high when the plan has longer to run or they came recently", () => {
    expect(riskLevel({ daysSinceVisit: 20, endsInDays: 31, visitsNow: 0, visitsBefore: 1 })).toBe(null);
    expect(riskLevel({ daysSinceVisit: 13, endsInDays: 3, visitsNow: 2, visitsBefore: 3 })).toBe(null);
  });
  it("does not flag a brand-new member who has not come yet", () => {
    expect(riskLevel({ daysSinceVisit: null, endsInDays: 25, visitsNow: 0, visitsBefore: 0, memberForDays: 5 })).toBe(null);
  });
  it("is medium when visits halved from at least weekly", () => {
    expect(riskLevel({ daysSinceVisit: 3, endsInDays: 90, visitsNow: 4, visitsBefore: 9 })).toBe("medium");
    expect(riskLevel({ daysSinceVisit: 3, endsInDays: 90, visitsNow: 5, visitsBefore: 9 })).toBe(null);
    // Too few visits before to call it a drop.
    expect(riskLevel({ daysSinceVisit: 3, endsInDays: 90, visitsNow: 1, visitsBefore: 3 })).toBe(null);
  });
});

describe("visit frequency", () => {
  it("turns visits in a span into visits a week", () => {
    expect(perWeek(30, 30)).toBeCloseTo(7, 5);
    expect(perWeek(0, 30)).toBe(0);
  });
  it("buckets members by how often they came", () => {
    expect(frequencyBucket(0, 28)).toBe("none");
    expect(frequencyBucket(3, 28)).toBe("under1");
    expect(frequencyBucket(4, 28)).toBe("1to2");
    expect(frequencyBucket(8, 28)).toBe("2to3");
    expect(frequencyBucket(12, 28)).toBe("3plus");
    expect(FREQUENCY_BUCKETS.map((b) => b.key)).toEqual(["none", "under1", "1to2", "2to3", "3plus"]);
  });
  it("gives a share as a whole percent, or null with nothing to share", () => {
    expect(sharePct(1, 3)).toBe(33);
    expect(sharePct(0, 0)).toBeNull();
  });
});

describe("buildInsights", () => {
  const base: InsightInput = {
    leavingHigh: 0,
    visitsPerWeek: { now: 2.1, before: 2.1 },
    rareVisitors: { now: 10, before: 10 },
    sources: [],
    fullClasses: [],
    renewalsAhead: { count: 0, worthMinor: 0, expectedMinor: null },
    renewalRate: { now: 78, before: 78 },
    currency: "INR",
  };
  it("says nothing when nothing stands out", () => {
    expect(buildInsights(base)).toEqual([]);
  });
  it("leads with members likely to leave", () => {
    const list = buildInsights({ ...base, leavingHigh: 7, renewalRate: { now: 80, before: 74 } });
    expect(list[0]).toMatchObject({ tone: "bad", title: "7 members are likely to leave", page: "leaving" });
    expect(list.at(-1)).toMatchObject({ tone: "good", title: "Renewal rate is up to 80%" });
  });
  it("flags falling visits, weak sources, full classes and renewals ahead", () => {
    const list = buildInsights({
      ...base,
      visitsPerWeek: { now: 1.8, before: 2.3 },
      rareVisitors: { now: 30, before: 22 },
      sources: [
        { label: "Walk-in", enquiries: 22, joined: 9 },
        { label: "Instagram", enquiries: 18, joined: 2 },
        { label: "Phone call", enquiries: 3, joined: 0 },
      ],
      fullClasses: [{ name: "HIIT", when: "Tue 7:00 am", waitlisted: 6 }],
      renewalsAhead: { count: 24, worthMinor: 5_800_000, expectedMinor: 4_520_000 },
    });
    expect(list.map((i) => i.page)).toEqual(["visits", "enquiries", "classes", "money"]);
    expect(list[0].title).toBe("Visits per member fell to 1.8 a week");
    expect(list[1].text).toBe("2 of 18 joined (11%), against 9 of 22 walk-in enquiries (41%).");
    expect(list[2].title).toBe("HIIT (Tue 7:00 am) is full, with 6 on the waitlist");
    expect(list[3].title).toBe("24 memberships end in the next 30 days");
  });
  it("warns when the renewal rate drops by 5 points or more", () => {
    expect(buildInsights({ ...base, renewalRate: { now: 70, before: 76 } })[0]).toMatchObject({ tone: "warn", title: "Renewal rate fell to 70%" });
  });
});

describe("missYouMessage", () => {
  it("writes a friendly WhatsApp message with a ready link", () => {
    const m = missYouMessage({ name: "Karthik Raja", phone: "98765 43210", gymName: "Kalai Gym" });
    expect(m.text).toBe("Hi Karthik, we've missed you at Kalai Gym! Is everything okay? Reply here if we can help you get back into your routine.");
    expect(m.url).toMatch(/^https:\/\/wa\.me\/919876543210\?text=Hi%20Karthik/);
  });
  it("has no link without a phone number", () => {
    expect(missYouMessage({ name: "A", phone: null, gymName: "G" }).url).toBeNull();
  });
});

describe("frequencyWindow", () => {
  it("keeps a period of a week or more", () => {
    expect(frequencyWindow({ from: "2026-12-01", to: "2026-12-30" })).toEqual({ from: "2026-12-01", to: "2026-12-30" });
    expect(frequencyWindow({ from: "2026-12-01", to: "2026-12-07" })).toEqual({ from: "2026-12-01", to: "2026-12-07" });
  });
  it("widens a shorter period to the 7 days ending on its last day", () => {
    expect(frequencyWindow({ from: "2027-01-01", to: "2027-01-02" })).toEqual({ from: "2026-12-27", to: "2027-01-02" });
  });
});
