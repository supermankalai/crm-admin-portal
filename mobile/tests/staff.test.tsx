import { bookingText, minorToInput } from "@/lib/staff";
import { routesFor, TABS_BY_ROLE } from "@/nav/tabs";

describe("staff display rules", () => {
  it("formats booking numbers and payment amounts", () => {
    expect(bookingText({ booked: 8, capacity: 10, waitlisted: 0 })).toBe("8/10 booked");
    expect(bookingText({ booked: 10, capacity: 10, waitlisted: 3 })).toBe("10/10 booked · 3 waiting");
    expect(minorToInput(118000)).toBe("1180");
    expect(minorToInput(118050)).toBe("1180.50");
  });
});

describe("staff screens", () => {
  it("has no check-in screen for any role; the front desk starts on the dashboard", () => {
    for (const role of Object.keys(TABS_BY_ROLE) as (keyof typeof TABS_BY_ROLE)[]) {
      expect(routesFor(role)).not.toContain("checkin");
    }
    expect(TABS_BY_ROLE.FRONT_DESK[0]).toBe("dashboard");
  });
});
