import { describe, expect, it } from "vitest";
import { classFill } from "@/domain/classes-view";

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
