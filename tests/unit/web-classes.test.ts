import { describe, expect, it } from "vitest";
import { classFill, classRowStatus, weekSegments } from "@/domain/classes-view";

describe("classFill", () => {
  it("counts the spots still open", () => {
    expect(classFill(3, 12, false)).toEqual({ tone: "good", text: "9 spots left", fraction: 0.25 });
    expect(classFill(11, 12, false)).toEqual({ tone: "good", text: "1 spot left", fraction: 11 / 12 });
  });

  it("calls a class full at capacity, even when overbooked", () => {
    expect(classFill(12, 12, false)).toEqual({ tone: "warn", text: "Full", fraction: 1 });
    expect(classFill(13, 12, false)).toEqual({ tone: "warn", text: "Full", fraction: 1 });
  });

  it("says cancelled whatever the bookings", () => {
    expect(classFill(5, 12, true)).toEqual({ tone: "neutral", text: "Cancelled", fraction: null });
  });

  it("only counts bookings when there is no capacity", () => {
    expect(classFill(4, 0, false)).toEqual({ tone: "neutral", text: "4 booked", fraction: null });
  });
});

describe("classRowStatus", () => {
  const at = (hhmm: string) => new Date(`2026-12-30T${hhmm}:00Z`);
  const s = (start: string, end: string, extra: Partial<{ booked: number; capacity: number; waitlisted: number; cancelled: boolean }> = {}) => ({
    startsAt: at(start),
    endsAt: at(end),
    booked: 3,
    capacity: 12,
    waitlisted: 0,
    cancelled: false,
    ...extra,
  });
  const now = at("16:40");

  it("marks finished classes done and cancelled ones cancelled", () => {
    expect(classRowStatus(s("10:00", "11:00"), now)).toEqual({ tone: "neutral", text: "Done", past: true });
    expect(classRowStatus(s("18:00", "19:00", { cancelled: true }), now)).toEqual({ tone: "neutral", text: "Cancelled", past: false });
    expect(classRowStatus(s("10:00", "11:00", { cancelled: true }), now)).toEqual({ tone: "neutral", text: "Cancelled", past: true });
  });

  it("says a class is on now, or how soon it starts within three hours", () => {
    expect(classRowStatus(s("16:00", "17:00"), now)).toEqual({ tone: "good", text: "On now", past: false });
    expect(classRowStatus(s("17:05", "18:00"), now).text).toBe("Starts in 25 min");
    expect(classRowStatus(s("18:00", "19:00"), now).text).toBe("Starts in 1 h 20 min");
    expect(classRowStatus(s("18:40", "19:40"), now).text).toBe("Starts in 2 h");
  });

  it("shows how full a later class is, with its waitlist", () => {
    expect(classRowStatus(s("19:45", "20:45"), now)).toEqual({ tone: "good", text: "9 spots left", past: false });
    expect(classRowStatus(s("19:45", "20:45", { booked: 12, waitlisted: 2 }), now)).toEqual({ tone: "warn", text: "Full · 2 waiting", past: false });
    expect(classRowStatus(s("19:45", "20:45", { capacity: 0, booked: 4 }), now)).toEqual({ tone: "neutral", text: "4 booked", past: false });
  });
});

describe("weekSegments", () => {
  const days = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"];

  it("keeps days with classes and folds runs of empty days into one line", () => {
    const busy = new Set(["2026-12-28", "2027-01-01"]);
    expect(weekSegments(days, (d) => busy.has(d))).toEqual([
      { kind: "day", day: "2026-12-28" },
      { kind: "empty", from: "2026-12-29", to: "2026-12-31" },
      { kind: "day", day: "2027-01-01" },
      { kind: "empty", from: "2027-01-02", to: "2027-01-03" },
    ]);
  });

  it("returns one empty run for a week with no classes", () => {
    expect(weekSegments(days, () => false)).toEqual([{ kind: "empty", from: "2026-12-28", to: "2027-01-03" }]);
  });
});
