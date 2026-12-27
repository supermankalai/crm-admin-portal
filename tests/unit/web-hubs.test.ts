import { describe, expect, it } from "vitest";
import { buildHubs, HUBS, type HubItem } from "@/domain/hubs";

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
