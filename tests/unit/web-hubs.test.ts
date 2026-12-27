import { describe, expect, it } from "vitest";
import { buildHubs, HUBS, tabScrollLeft, tabStrips, type HubItem } from "@/domain/hubs";
import { GYM_NAV } from "@/components/layout/nav-config";

const base = "/g/x";
const item = (label: string, path: string, hub: HubItem["hub"]): HubItem => ({ label, href: `${base}/${path}`, hub });

const owner: HubItem[] = [
  item("Dashboard", "dashboard", "desk"),
  item("Members", "members", "members"),
  item("Payments", "payments", "money"),
  item("Classes", "classes", "classes"),
  item("Membership plans", "plans", "money"),
  item("Staff", "staff", "setup"),
  item("Marketing", "marketing", "grow"),
  item("Reports", "reports", "money"),
  item("Notifications", "notifications", null),
  item("Settings", "settings", "setup"),
];

describe("buildHubs", () => {
  it("keeps the HUBS order and drops hubs with no pages", () => {
    const { hubs } = buildHubs(owner, `${base}/dashboard`, base);
    expect(hubs.map((h) => h.key)).toEqual(["desk", "members", "money", "classes", "grow", "setup"]);
    const trainer = buildHubs([item("Dashboard", "dashboard", "desk"), item("My schedule", "schedule", "classes")], `${base}/schedule`, base);
    expect(trainer.hubs.map((h) => h.key)).toEqual(["desk", "classes"]);
    expect(HUBS.map((h) => h.key)).toEqual(["desk", "members", "money", "classes", "grow", "setup"]);
  });

  it("links each hub to its first page, in nav order", () => {
    const { hubs } = buildHubs(owner, `${base}/dashboard`, base);
    const money = hubs.find((h) => h.key === "money")!;
    expect(money.href).toBe(`${base}/payments`);
    expect(money.items.map((i) => i.label)).toEqual(["Payments", "Membership plans", "Reports"]);
  });

  it("marks the hub and page that contain the current path, including nested pages", () => {
    const r = buildHubs(owner, `${base}/members/123`, base);
    expect(r.current).toBe("members");
    expect(r.hubs.find((h) => h.key === "members")!.active).toBe(true);
    expect(r.hubs.find((h) => h.key === "members")!.items[0].active).toBe(true);
    expect(r.hubs.find((h) => h.key === "desk")!.active).toBe(false);
  });

  it("counts extra sections (invoices, live, deletion requests) in their hub", () => {
    expect(buildHubs(owner, `${base}/invoices/abc`, base).current).toBe("money");
    expect(buildHubs(owner, `${base}/live/class/s1`, base).current).toBe("classes");
    expect(buildHubs(owner, `${base}/deletion-requests`, base).current).toBe("members");
  });

  it("leaves pages outside every hub without a current hub", () => {
    expect(buildHubs(owner, `${base}/notifications`, base).current).toBeNull();
    expect(buildHubs(owner, `${base}/notifications`, base).hubs.some((h) => h.active)).toBe(false);
  });

  it("never matches a bare prefix of another page", () => {
    const r = buildHubs([...owner, item("Plans extra", "plansx", "setup")], `${base}/plansx`, base);
    expect(r.hubs.find((h) => h.key === "money")!.items.find((i) => i.label === "Membership plans")!.active).toBe(false);
    expect(r.current).toBe("setup");
  });

  it("works on a gym subdomain where the base is empty", () => {
    const sub = owner.map((i) => ({ ...i, href: i.href.replace(base, "") }));
    expect(buildHubs(sub, "/payments", "").current).toBe("money");
    expect(buildHubs(sub, "/invoices/1", "").current).toBe("money");
    expect(buildHubs(sub, "/", "").current).toBeNull();
  });

  it("lights the longest matching tab when one page sits inside another", () => {
    const grow: HubItem[] = [
      { label: "Leads", href: `${base}/marketing`, hub: "grow", group: "Find members" },
      { label: "Lead forms", href: `${base}/marketing/forms`, hub: "grow", group: "Find members" },
      { label: "WhatsApp", href: `${base}/marketing/whatsapp`, hub: "grow", group: "Talk to members" },
    ];
    const tabs = (path: string) => buildHubs(grow, path, base).hubs[0].items.filter((i) => i.active).map((i) => i.label);
    expect(tabs(`${base}/marketing/forms`)).toEqual(["Lead forms"]);
    expect(tabs(`${base}/marketing/whatsapp`)).toEqual(["WhatsApp"]);
    expect(tabs(`${base}/marketing/leads/abc`)).toEqual(["Leads"]);
    expect(tabs(`${base}/marketing`)).toEqual(["Leads"]);
  });

  it("passes tab groups through in nav order", () => {
    const grow: HubItem[] = [
      { label: "Leads", href: `${base}/marketing`, hub: "grow", group: "Find members" },
      { label: "WhatsApp", href: `${base}/marketing/whatsapp`, hub: "grow", group: "Talk to members" },
      { label: "Shop", href: `${base}/shop`, hub: "grow", group: "Sell more" },
    ];
    const hub = buildHubs(grow, `${base}/shop`, base).hubs[0];
    expect(hub.items.map((i) => [i.label, i.group])).toEqual([
      ["Leads", "Find members"],
      ["WhatsApp", "Talk to members"],
      ["Shop", "Sell more"],
    ]);
    expect(hub.href).toBe(`${base}/marketing`);
  });
});

describe("tab icons", () => {
  it("passes each tab's icon through", () => {
    const grow: HubItem[] = [
      { label: "Leads", href: `${base}/marketing`, hub: "grow", icon: "leads" },
      { label: "Shop", href: `${base}/shop`, hub: "grow" },
    ];
    const hub = buildHubs(grow, `${base}/shop`, base).hubs[0];
    expect(hub.items.map((i) => i.icon)).toEqual(["leads", undefined]);
    expect("icon" in hub.items[1]).toBe(false);
  });

  it("gives every page in a hub its own icon", () => {
    const byHub = new Map<string, string[]>();
    for (const i of GYM_NAV) if (i.hub) byHub.set(i.hub, [...(byHub.get(i.hub) ?? []), i.icon]);
    for (const [hub, icons] of byHub) expect(new Set(icons).size, hub).toBe(icons.length);
  });
});

describe("tabStrips", () => {
  const t = (label: string, group?: string) => ({ label, ...(group ? { group } : {}) });

  it("puts each run of the same group in its own strip, in nav order", () => {
    const strips = tabStrips([t("Leads", "Find"), t("Forms", "Find"), t("WhatsApp", "Talk"), t("Shop", "Sell"), t("Studio", "Sell")]);
    expect(strips.map((s) => [s.group, s.items.map((i) => i.label)])).toEqual([
      ["Find", ["Leads", "Forms"]],
      ["Talk", ["WhatsApp"]],
      ["Sell", ["Shop", "Studio"]],
    ]);
  });

  it("keeps a hub without groups in one strip", () => {
    const strips = tabStrips([t("Payments"), t("Plans"), t("Reports")]);
    expect(strips).toHaveLength(1);
    expect(strips[0].group).toBeUndefined();
    expect(strips[0].items.map((i) => i.label)).toEqual(["Payments", "Plans", "Reports"]);
  });

  it("starts a new strip when a group comes back after another", () => {
    const strips = tabStrips([t("A", "x"), t("B", "y"), t("C", "x")]);
    expect(strips.map((s) => s.group)).toEqual(["x", "y", "x"]);
  });

  it("returns no strips for no tabs", () => {
    expect(tabStrips([])).toEqual([]);
  });
});

describe("tabScrollLeft", () => {
  const view = { scrollLeft: 0, width: 360 };

  it("leaves the row alone when the open tab is in view", () => {
    expect(tabScrollLeft(view, { left: 100, width: 90 })).toBe(0);
    expect(tabScrollLeft({ scrollLeft: 50, width: 360 }, { left: 60, width: 90 })).toBe(50);
  });

  it("scrolls right so a tab past the right edge shows, with a margin", () => {
    // Studio at 880..980 in a 360 px wide row: its right edge plus 16 px lines up with the view's right edge.
    expect(tabScrollLeft(view, { left: 880, width: 100 })).toBe(980 + 16 - 360);
  });

  it("scrolls left so a tab before the left edge shows, never below 0", () => {
    expect(tabScrollLeft({ scrollLeft: 600, width: 360 }, { left: 300, width: 90 })).toBe(300 - 16);
    expect(tabScrollLeft({ scrollLeft: 600, width: 360 }, { left: 4, width: 90 })).toBe(0);
  });
});
