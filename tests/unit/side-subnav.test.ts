import { describe, expect, it } from "vitest";
import { TRIAL_STRIP_HIDE_MS, trialStripCookie, trialStripHidden } from "@/domain/subscription-access";
import { memberFilterItems } from "@/lib/member-filters";

const now = Date.UTC(2026, 11, 29, 10, 0);
const counts = { all: 248, active: 186, ending: 14, expired: 31, frozen: 6, none: 9, trial: 12, nofinger: null, dues: null };

describe("trial strip", () => {
  it("names one cookie per gym", () => {
    expect(trialStripCookie("run-fit")).toBe("gp_trial_hidden_run-fit");
  });

  it("shows when nobody hid it", () => {
    expect(trialStripHidden(undefined, now, 5)).toBe(false);
  });

  it("stays hidden for a day after Hide, then comes back", () => {
    expect(trialStripHidden(String(now - 60_000), now, 5)).toBe(true);
    expect(trialStripHidden(String(now - TRIAL_STRIP_HIDE_MS + 1), now, 5)).toBe(true);
    expect(trialStripHidden(String(now - TRIAL_STRIP_HIDE_MS), now, 5)).toBe(false);
  });

  it("can't be hidden on the last day", () => {
    expect(trialStripHidden(String(now - 60_000), now, 1)).toBe(false);
    expect(trialStripHidden(String(now - 60_000), now, 0)).toBe(false);
  });

  it("ignores a broken or future value", () => {
    expect(trialStripHidden("yesterday", now, 5)).toBe(false);
    expect(trialStripHidden(String(now + 3_600_000), now, 5)).toBe(false);
  });
});

describe("member filter items", () => {
  it("lists every filter with its count, in order", () => {
    expect(memberFilterItems(counts, "all")).toEqual([
      { key: "all", label: "All", count: 248 },
      { key: "active", label: "Active", count: 186 },
      { key: "ending", label: "Ending", count: 14 },
      { key: "expired", label: "Expired", count: 31 },
      { key: "frozen", label: "Frozen", count: 6 },
      { key: "none", label: "No membership", count: 9 },
      { key: "trial", label: "Trial visitors", count: 12 },
    ]);
  });

  it("adds Has dues after Expired, only for staff who can see payments", () => {
    const items = memberFilterItems({ ...counts, dues: 6 }, "all");
    expect(items.map((i) => i.key).slice(3, 5)).toEqual(["expired", "dues"]);
    expect(items[4]).toEqual({ key: "dues", label: "Has dues", count: 6 });
    expect(memberFilterItems(counts, "all").some((i) => i.key === "dues")).toBe(false);
  });

  it("adds No fingerprint only for gyms with a device", () => {
    expect(memberFilterItems({ ...counts, nofinger: 23 }, "all").at(-1)).toEqual({ key: "nofinger", label: "No fingerprint", count: 23 });
  });

  it("adds Inactive only while a link has it open", () => {
    const items = memberFilterItems(counts, "inactive");
    expect(items.find((i) => i.key === "inactive")).toEqual({ key: "inactive", label: "Inactive", count: 31 + 6 + 9 });
    expect(memberFilterItems(counts, "all").some((i) => i.key === "inactive")).toBe(false);
  });
});
