import { quickActionsFor, trainerQuickData, type QuickGym } from "@/nav/quick-actions";

const ALL_STAFF = ["members.create", "payments.record", "leads.manage", "members.edit", "shop.orders", "classes.view", "expenses.add"];
const gym = (role: QuickGym["role"], over: Partial<QuickGym> = {}): QuickGym => ({
  role,
  permissions: role === "MEMBER" ? [] : ALL_STAFF,
  shop: true,
  studio: true,
  followUps: true,
  access: { writable: true },
  ...over,
});
const labels = (g: QuickGym, d = {}) => quickActionsFor(g, d).map((a) => a.label);

describe("quick actions: members", () => {
  it("lists the ten member shortcuts, Book a class first in the gym colour", () => {
    const a = quickActionsFor(gym("MEMBER"), { daysLeft: 40 });
    expect(a.map((x) => x.label)).toEqual(["Book a class", "Today's workout", "Today's diet", "Log weight", "Renew plan", "Studio videos", "Gym shop", "Bring a friend", "Freeze my plan", "My visits"]);
    expect(a.filter((x) => x.primary).map((x) => x.label)).toEqual(["Book a class"]);
    expect(a.find((x) => x.label === "Log weight")?.to).toEqual({ kind: "route", href: "/progress/log" });
    expect(a.find((x) => x.label === "Bring a friend")?.to).toEqual({ kind: "more", href: "/more/friends" });
    expect(a.find((x) => x.label === "Renew plan")?.to).toEqual({ kind: "renew" });
  });

  it("puts Renew plan first in the gym colour when the plan ends within 7 days", () => {
    const a = quickActionsFor(gym("MEMBER"), { daysLeft: 7 });
    expect(a[0]).toMatchObject({ label: "Renew plan", primary: true });
    expect(a.filter((x) => x.primary)).toHaveLength(1);
    expect(quickActionsFor(gym("MEMBER"), { daysLeft: 8 })[0].label).toBe("Book a class");
    expect(quickActionsFor(gym("MEMBER"), { daysLeft: null })[0].label).toBe("Book a class");
  });

  it("leaves out Studio and the shop when the gym doesn't have them", () => {
    expect(labels(gym("MEMBER", { studio: false, shop: false }))).not.toEqual(expect.arrayContaining(["Studio videos"]));
    expect(labels(gym("MEMBER", { studio: false, shop: false }))).not.toContain("Gym shop");
  });
});

describe("quick actions: owners and managers", () => {
  it("lists the nine owner shortcuts, Add member first, with waiting counts", () => {
    const a = quickActionsFor(gym("OWNER"), { followUpsToCall: 6, freezeRequests: 2 });
    expect(a.map((x) => x.label)).toEqual(["Add member", "Collect payment", "Sell a plan", "Add enquiry", "Follow-ups", "Freeze requests", "Expiring soon", "Today's classes", "Add expense", "Shop orders"]);
    expect(a.find((x) => x.label === "Add expense")?.to).toEqual({ kind: "more", href: "/more/expenses/add" });
    expect(a[0].primary).toBe(true);
    expect(a.find((x) => x.label === "Follow-ups")?.badge).toBe(6);
    expect(a.find((x) => x.label === "Freeze requests")).toMatchObject({ badge: 2, to: { kind: "route", href: "/alerts" } });
    expect(a.find((x) => x.label === "Sell a plan")?.to).toEqual({ kind: "route", href: "/members?pick=sell" });
    expect(a.find((x) => x.label === "Expiring soon")?.to).toEqual({ kind: "route", href: "/members?status=ending" });
    expect(a.find((x) => x.label === "Add enquiry")?.to).toEqual({ kind: "route", href: "/members/enquiry" });
    expect(a.find((x) => x.label === "Shop orders")?.to).toEqual({ kind: "more", href: "/more/shop-orders" });
  });

  it("shows no badge for zero", () => {
    expect(quickActionsFor(gym("MANAGER"), { followUpsToCall: 0, freezeRequests: 0 }).some((x) => x.badge)).toBe(false);
  });

  it("follows permissions and what the gym has on", () => {
    const g = gym("MANAGER", { permissions: ["classes.view"], followUps: false, shop: false });
    expect(labels(g)).toEqual(["Expiring soon", "Today's classes"]);
    expect(quickActionsFor(g, {})[0].primary).toBe(true);
    // A read-only gym can't add members, enquiries or take payments.
    expect(labels(gym("OWNER", { access: { writable: false } }))).not.toEqual(expect.arrayContaining(["Add member"]));
    expect(labels(gym("OWNER", { access: { writable: false } }))).not.toContain("Add enquiry");
    expect(labels(gym("OWNER", { access: { writable: false } }))).not.toContain("Collect payment");
    expect(labels(gym("OWNER", { access: { writable: false } }))).not.toContain("Add expense");
    expect(labels(gym("FRONT_DESK", { permissions: ALL_STAFF.filter((p) => p !== "expenses.add") }))).not.toContain("Add expense");
  });
});

describe("quick actions: front desk", () => {
  it("lists six shortcuts, Add enquiry first", () => {
    const a = quickActionsFor(gym("FRONT_DESK"), { followUpsToCall: 6 });
    expect(a.map((x) => x.label)).toEqual(["Add enquiry", "Follow-ups", "Add member", "Collect payment", "Today's classes", "Expiring soon", "Add expense"]);
    expect(a[0].primary).toBe(true);
  });

  it("starts with Add member when the gym has no follow-ups", () => {
    const a = quickActionsFor(gym("FRONT_DESK", { followUps: false }), {});
    expect(a[0]).toMatchObject({ label: "Add member", primary: true });
  });
});

describe("quick actions: trainers", () => {
  it("opens the next class for attendance, and online PT only when one is today", () => {
    const a = quickActionsFor(gym("TRAINER"), { nextClassId: "s1", nextOnlinePt: { kind: "pt", sessionId: "p9" } });
    expect(a.map((x) => x.label)).toEqual(["Take attendance", "Log PT session", "Join online PT", "Assign a plan", "New template", "Classes", "Diet check"]);
    expect(a[0]).toMatchObject({ primary: true, to: { kind: "route", href: "/classes/s1" } });
    expect(a.find((x) => x.label === "Join online PT")?.to).toEqual({ kind: "live", link: { kind: "pt", sessionId: "p9" } });
    expect(a.find((x) => x.label === "Log PT session")?.to).toEqual({ kind: "route", href: "/clients?pick=session" });
    expect(a.find((x) => x.label === "Assign a plan")?.to).toEqual({ kind: "route", href: "/plans?pick=assign" });

    const none = quickActionsFor(gym("TRAINER"), {});
    expect(none.map((x) => x.label)).not.toContain("Join online PT");
    expect(none[0].to).toEqual({ kind: "route", href: "/classes" });
  });
});

describe("trainer quick data from the schedule", () => {
  const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 29, h, m)).toISOString(); // UTC; Kolkata is +5:30
  const cls = (id: string, start: string, end: string, status = "SCHEDULED") => ({ kind: "class" as const, id, startsAt: start, endsAt: end, title: "HIIT", color: "#f00", room: "1", booked: 1, capacity: 10, status, deliveryMode: "IN_PERSON" as const });
  const pt = (id: string, start: string, end: string, mode: "ONLINE" | "IN_PERSON" | "HYBRID") => ({ kind: "pt" as const, id, startsAt: start, endsAt: end, member: { id: "m", name: "Priya" }, focus: null, status: "SCHEDULED", deliveryMode: mode });
  const now = new Date(at(10)).getTime(); // 3:30 PM in Kolkata

  it("picks the next class that hasn't ended, and an online PT session still to come today", () => {
    const items = [cls("old", at(6), at(7)), cls("cancelled", at(11), at(12), "CANCELLED"), cls("c2", at(12), at(13)), cls("c1", at(9, 45), at(10, 30)), pt("p0", at(11), at(12), "IN_PERSON"), pt("p1", at(14), at(15), "ONLINE")];
    expect(trainerQuickData(items, now, "Asia/Kolkata")).toEqual({ nextClassId: "c1", nextOnlinePt: { kind: "pt", sessionId: "p1" } });
  });

  it("no online PT when the next one is tomorrow (in the gym's time zone)", () => {
    // 19:00 UTC is 00:30 the next day in Kolkata.
    expect(trainerQuickData([pt("p2", at(19), at(20), "HYBRID")], now, "Asia/Kolkata")).toEqual({ nextClassId: null, nextOnlinePt: null });
  });
});
