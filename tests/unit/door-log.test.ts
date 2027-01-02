import { describe, expect, it } from "vitest";
import { doorNote, doorRange, hourRangeLabel, howLabel, methodsFor, resultLabel, shiftDoorRange, type DoorNoteInput } from "@/domain/door-log";

const fmt = { money: (m: number) => `₹${m / 100}`, date: (d: string) => d };
const base: DoorNoteInput = { today: "2027-01-01", prospect: false, current: null, upcomingStart: null, lastEnd: null, lastEndTransferred: false, overdueMinor: null };

describe("door log labels", () => {
  it("names how a member came in", () => {
    expect(howLabel("BIOMETRIC")).toBe("Fingerprint");
    expect(howLabel("QR")).toBe("QR code");
    expect(howLabel("NAME_SEARCH", "Divya")).toBe("Desk · by Divya");
    expect(howLabel("MEMBER_ID", null)).toBe("Desk");
  });

  it("says why the door stayed shut", () => {
    expect(resultLabel("ALLOWED")).toBe("Let in");
    expect(resultLabel("DENIED_EXPIRED")).toBe("Expired");
    expect(resultLabel("DENIED_FROZEN")).toBe("Frozen");
    expect(resultLabel("DENIED_NO_MEMBERSHIP")).toBe("No membership");
  });

  it("maps the how filter to check-in methods", () => {
    expect(methodsFor("all")).toBeNull();
    expect(methodsFor("biometric")).toEqual(["BIOMETRIC"]);
    expect(methodsFor("desk")).toEqual(["NAME_SEARCH", "MEMBER_ID"]);
  });

  it("writes the busiest hour", () => {
    expect(hourRangeLabel(6)).toBe("6–7 AM");
    expect(hourRangeLabel(11)).toBe("11 AM–12 PM");
    expect(hourRangeLabel(12)).toBe("12–1 PM");
    expect(hourRangeLabel(23)).toBe("11 PM–12 AM");
    expect(hourRangeLabel(0)).toBe("12–1 AM");
  });
});

describe("door log date range", () => {
  const today = "2027-01-01";
  it("defaults to today and never goes past it", () => {
    expect(doorRange(undefined, undefined, today)).toEqual({ from: today, to: today });
    expect(doorRange("2027-01-05", "2027-01-09", today)).toEqual({ from: today, to: today });
    expect(doorRange("nonsense", "2026-12-30", today)).toEqual({ from: "2026-12-30", to: "2026-12-30" });
  });

  it("swaps a backwards range and caps its length", () => {
    expect(doorRange("2026-12-31", "2026-12-25", today)).toEqual({ from: "2026-12-25", to: "2026-12-31" });
    expect(doorRange("2026-01-01", "2026-12-31", today)).toEqual({ from: "2026-10-01", to: "2026-12-31" });
  });

  it("steps by the range's own length and stops at today", () => {
    expect(shiftDoorRange({ from: today, to: today }, -1, today)).toEqual({ from: "2026-12-31", to: "2026-12-31" });
    expect(shiftDoorRange({ from: today, to: today }, 1, today)).toBeNull();
    expect(shiftDoorRange({ from: "2026-12-19", to: "2026-12-25" }, 1, today)).toEqual({ from: "2026-12-26", to: "2027-01-01" });
  });
});

describe("what to say about the member", () => {
  it("flags trials, money owed and freezes first", () => {
    expect(doorNote({ ...base, prospect: true }, fmt)).toEqual({ text: "Trial visit", tone: "muted", action: "sell" });
    expect(doorNote({ ...base, overdueMinor: 400000, current: { endDate: "2027-03-01", renewed: false, frozenUntil: null } }, fmt)).toEqual({ text: "Owes ₹4000", tone: "warn", action: "collect" });
    expect(doorNote({ ...base, current: { endDate: "2027-03-01", renewed: false, frozenUntil: "2027-01-10" } }, fmt)).toEqual({ text: "Frozen till 2027-01-10", tone: "warn", action: null });
  });

  it("offers a renewal only when the plan ends within 3 days and isn't renewed", () => {
    expect(doorNote({ ...base, current: { endDate: "2027-01-03", renewed: false, frozenUntil: null } }, fmt)).toEqual({ text: "Ends in 2 days", tone: "warn", action: "renew" });
    expect(doorNote({ ...base, current: { endDate: "2027-01-01", renewed: false, frozenUntil: null } }, fmt).text).toBe("Ends today");
    expect(doorNote({ ...base, current: { endDate: "2027-01-03", renewed: true, frozenUntil: null } }, fmt)).toEqual({ text: "Renewed", tone: "muted", action: null });
    expect(doorNote({ ...base, current: { endDate: "2027-02-10", renewed: false, frozenUntil: null } }, fmt)).toEqual({ text: "40 days left", tone: "muted", action: null });
  });

  it("doesn't ask to renew when the next plan is already sold", () => {
    expect(doorNote({ ...base, lastEnd: "2026-12-28", upcomingStart: "2027-01-03" }, fmt)).toEqual({ text: "Starts 2027-01-03", tone: "muted", action: null });
    expect(doorNote({ ...base, upcomingStart: "2027-01-02" }, fmt)).toEqual({ text: "Starts 2027-01-02", tone: "muted", action: null });
  });

  it("says a plan was given away rather than that it ran out", () => {
    expect(doorNote({ ...base, lastEnd: "2026-12-20", lastEndTransferred: true }, fmt)).toEqual({ text: "Plan transferred 2026-12-20", tone: "warn", action: "sell" });
  });

  it("asks for a renewal after a plan ended, and a sale when there never was one", async () => {
    expect(doorNote({ ...base, lastEnd: "2026-12-28" }, fmt)).toEqual({ text: "Ended 2026-12-28", tone: "warn", action: "renew" });
    expect(doorNote(base, fmt)).toEqual({ text: "No membership", tone: "warn", action: "sell" });
  });
});
