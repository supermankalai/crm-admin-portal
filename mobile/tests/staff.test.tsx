import { bookingText, minorToInput } from "@/lib/staff";
import { homeTab, routesFor, screenOrder, tabsFor, TABS_BY_ROLE } from "@/nav/tabs";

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
    // Four tabs around the Quick actions button; Progress and Shop open from Quick actions.
    expect(tabsFor("MEMBER", { shop: true })).toEqual(["home", "classes", "workouts", "more"]);
    expect(tabsFor("MEMBER", { shop: false })).toEqual(["home", "classes", "workouts", "more"]);
    expect(homeTab("MEMBER")).toBe("home");
    expect(routesFor("MEMBER", { shop: true })).toEqual(expect.arrayContaining(["card", "progress", "shop"]));
    expect(routesFor("MEMBER", { shop: false })).toEqual(expect.arrayContaining(["card", "progress"]));
    expect(routesFor("MEMBER", { shop: false })).not.toContain("shop");
    expect(tabsFor("OWNER", { shop: true })).toEqual(["dashboard", "members", "classes", "more"]);
  });
});

describe("follow-ups tab", () => {
  it("follow-ups: a tab for the front desk, a route without a tab for owners and managers", () => {
    expect(tabsFor("FRONT_DESK", { followUps: true })).toEqual(["dashboard", "members", "followups", "more"]);
    expect(tabsFor("FRONT_DESK", { followUps: false })).toEqual(["dashboard", "members", "classes", "more"]);
    // Classes moves into Quick actions for the front desk; the route stays.
    expect(routesFor("FRONT_DESK", { followUps: true })).toContain("classes");
    expect(tabsFor("OWNER", { followUps: true })).toEqual(["dashboard", "members", "classes", "more"]);
    expect(routesFor("OWNER", { followUps: true })).toContain("followups");
    expect(routesFor("MANAGER", { followUps: false })).not.toContain("followups");
    expect(routesFor("TRAINER", { followUps: true })).not.toContain("followups");
  });
});

describe("quick actions tab slot", () => {
  it("every role keeps four tabs, with the button in the middle", () => {
    for (const role of Object.keys(TABS_BY_ROLE) as (keyof typeof TABS_BY_ROLE)[]) {
      expect(tabsFor(role, { shop: true, followUps: true })).toHaveLength(4);
      expect(routesFor(role)).toContain("quick");
    }
    expect(routesFor("OWNER")).toEqual(expect.arrayContaining(["alerts"]));
    expect(routesFor("TRAINER")).toEqual(expect.arrayContaining(["classes"]));
  });

  it("orders the screens so the button sits third", () => {
    expect(screenOrder("MEMBER", { shop: true }).slice(0, 5)).toEqual(["home", "classes", "quick", "workouts", "more"]);
    expect(screenOrder("OWNER", { followUps: true }).slice(0, 5)).toEqual(["dashboard", "members", "quick", "classes", "more"]);
    expect(screenOrder("FRONT_DESK", { followUps: true }).slice(0, 5)).toEqual(["dashboard", "members", "quick", "followups", "more"]);
    expect(screenOrder("TRAINER").slice(0, 5)).toEqual(["schedule", "clients", "quick", "plans", "more"]);
    // Every route is still declared once (hidden ones after the tabs).
    const all = screenOrder("OWNER");
    expect(new Set(all).size).toBe(all.length);
    expect(all).toEqual(expect.arrayContaining(["alerts", "followups", "home", "progress"]));
    expect(screenOrder(null)).toEqual(expect.arrayContaining(["home", "quick"]));
  });
});
