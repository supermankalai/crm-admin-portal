import { describe, expect, it } from "vitest";
import { groupFromFolder, setFromFolder, STUDIO_GROUPS, STUDIO_LIMITS, studioAccess } from "@/domain/studio";

type M = Parameters<typeof studioAccess>[0][number];
const m = (over: Partial<M>): M => ({
  id: "m1",
  status: "ACTIVE",
  startDate: "2026-12-15",
  endDate: "2027-01-10",
  cancelledAt: null,
  freezes: [],
  includesStudio: true,
  planName: "6-Month",
  ...over,
});
const today = "2027-01-10";

describe("studio folders", () => {
  it("maps group folders case-insensitively", () => {
    expect(groupFromFolder("abs")).toBe("ABS");
    expect(groupFromFolder("Trapezius")).toBe("TRAPEZIUS");
    expect(groupFromFolder("mix")).toBe("MIX");
    expect(groupFromFolder(".DS_Store")).toBeNull();
    expect(groupFromFolder("legs")).toBeNull();
  });
  it("maps set folders", () => {
    expect(setFromFolder("girl")).toBe("WOMEN");
    expect(setFromFolder("men")).toBe("MEN");
    expect(setFromFolder("kids")).toBeNull();
  });
  it("orders groups Chest first, Mix last", () => {
    expect(STUDIO_GROUPS[0]).toBe("CHEST");
    expect(STUDIO_GROUPS.at(-1)).toBe("MIX");
    expect(STUDIO_LIMITS.linkTtlSeconds).toBe(300);
  });
});

describe("studioAccess", () => {
  it("unlocks on the last day of a ticked membership", () => {
    expect(studioAccess([m({})], today)).toEqual({ unlocked: true, until: "2027-01-10", planName: "6-Month" });
  });
  it("locks the day after it ends", () => {
    expect(studioAccess([m({ endDate: "2027-01-09" })], today).unlocked).toBe(false);
  });
  it("unlocks for an upcoming ticked membership", () => {
    expect(studioAccess([m({ startDate: "2027-02-01", endDate: "2027-07-31" })], today)).toEqual({ unlocked: true, until: "2027-07-31", planName: "6-Month" });
  });
  it("locks while a freeze covers today", () => {
    expect(studioAccess([m({ endDate: "2027-03-01", freezes: [{ startDate: "2027-01-05", endDate: "2027-01-20" }] })], today).unlocked).toBe(false);
  });
  it("locks for an unticked plan", () => {
    expect(studioAccess([m({ includesStudio: false })], today)).toEqual({ unlocked: false, until: null, planName: null });
  });
  it("uses the latest end among unlocking memberships", () => {
    const r = studioAccess([m({ endDate: "2027-01-31", planName: "Monthly" }), m({ id: "m2", startDate: "2027-02-01", endDate: "2027-07-31", planName: "6-Month" })], today);
    expect(r).toEqual({ unlocked: true, until: "2027-07-31", planName: "6-Month" });
  });
  it("ignores cancelled and expired memberships", () => {
    expect(studioAccess([m({ status: "CANCELLED", endDate: "2027-03-01" }), m({ id: "m3", status: "EXPIRED", endDate: "2027-03-01" })], today).unlocked).toBe(false);
  });
});
