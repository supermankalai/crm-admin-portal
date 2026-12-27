import { bookingText, minorToInput } from "@/lib/staff";
import { homeTab, routesFor, tabsFor, TABS_BY_ROLE } from "@/nav/tabs";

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

describe("member tabs", () => {
  it("member tabs follow the shop", () => {
    expect(tabsFor("MEMBER", { shop: true })).toEqual(["home", "classes", "workouts", "shop", "more"]);
    expect(tabsFor("MEMBER", { shop: false })).toEqual(["home", "classes", "workouts", "progress", "more"]);
    expect(homeTab("MEMBER")).toBe("home");
    expect(routesFor("MEMBER", { shop: true })).toEqual(expect.arrayContaining(["card", "progress"]));
    expect(routesFor("MEMBER", { shop: false })).toEqual(expect.arrayContaining(["card", "shop"]));
    expect(tabsFor("OWNER", { shop: true })).toEqual(["dashboard", "members", "classes", "alerts", "more"]);
  });
});

describe("follow-ups tab", () => {
  it("follow-ups: a tab for the front desk, a route without a tab for owners and managers", () => {
    expect(tabsFor("FRONT_DESK", { followUps: true })).toEqual(["dashboard", "members", "followups", "classes", "more"]);
    expect(tabsFor("FRONT_DESK", { followUps: false })).toEqual(["dashboard", "members", "classes", "more"]);
    expect(tabsFor("OWNER", { followUps: true })).toEqual(["dashboard", "members", "classes", "alerts", "more"]);
    expect(routesFor("OWNER", { followUps: true })).toContain("followups");
    expect(routesFor("MANAGER", { followUps: false })).not.toContain("followups");
    expect(routesFor("TRAINER", { followUps: true })).not.toContain("followups");
  });
});
