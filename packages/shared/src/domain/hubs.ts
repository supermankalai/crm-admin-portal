/**
 * The web app's dock (docs/superpowers/specs/2026-12-27-web-redesign-design.md): pages are
 * grouped into up to six hubs. A hub shows only when the user can see at least one of its pages,
 * and its dock link opens the first of them.
 */
export type HubKey = "desk" | "members" | "money" | "classes" | "grow" | "setup";

export const HUBS: { key: HubKey; label: string }[] = [
  { key: "desk", label: "Desk" },
  { key: "members", label: "Members" },
  { key: "money", label: "Money" },
  { key: "classes", label: "Classes" },
  { key: "grow", label: "Grow" },
  { key: "setup", label: "Setup" },
];

/** Sections that are not in the nav themselves but belong to a hub (detail pages, sub-flows). */
export const HUB_PATHS: Record<HubKey, string[]> = {
  desk: [],
  members: ["deletion-requests"],
  money: ["invoices"],
  classes: ["live"],
  grow: [],
  setup: [],
};

/**
 * A nav page. hub null: reached elsewhere (e.g. Notifications, on the bell). group: the run of tabs
 * it belongs to (Grow: Find members, Talk to members, ...); each run gets its own strip. icon: the
 * key of the icon shown on its tab.
 */
export type HubItem = { label: string; href: string; hub: HubKey | null; group?: string; icon?: string };

export type Hub = {
  key: HubKey;
  label: string;
  href: string;
  active: boolean;
  items: { label: string; href: string; active: boolean; group?: string; icon?: string }[];
};

function isWithin(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** First path segment after the gym's base ("" on a gym subdomain, "/g/<slug>" otherwise). */
function firstSegment(pathname: string, base: string): string | null {
  if (base && !isWithin(pathname, base)) return null;
  return pathname.slice(base.length).split("/").filter(Boolean)[0] ?? null;
}

export function buildHubs(items: HubItem[], pathname: string, base: string): { hubs: Hub[]; current: HubKey | null } {
  // The longest matching link wins, so a page nested in another (marketing/forms in marketing) lights its own tab.
  const activeItem = items.filter((i) => isWithin(pathname, i.href)).sort((a, b) => b.href.length - a.href.length)[0];
  let current: HubKey | null = activeItem?.hub ?? null;
  if (!activeItem) {
    const seg = firstSegment(pathname, base);
    current = seg ? (HUBS.find((h) => HUB_PATHS[h.key].includes(seg))?.key ?? null) : null;
  }

  const hubs: Hub[] = [];
  for (const h of HUBS) {
    const own = items.filter((i) => i.hub === h.key);
    if (own.length === 0) continue;
    hubs.push({
      key: h.key,
      label: h.label,
      href: own[0].href,
      active: current === h.key,
      items: own.map((i) => ({
        label: i.label,
        href: i.href,
        active: i === activeItem,
        ...(i.group ? { group: i.group } : {}),
        ...(i.icon ? { icon: i.icon } : {}),
      })),
    });
  }
  return { hubs, current };
}

/** A hub's tabs split into strips: each run of tabs with the same group, in nav order. */
export function tabStrips<T extends { group?: string }>(items: T[]): { group?: string; items: T[] }[] {
  const strips: { group?: string; items: T[] }[] = [];
  for (const item of items) {
    const last = strips.at(-1);
    if (last && last.group === item.group) last.items.push(item);
    else strips.push({ ...(item.group ? { group: item.group } : {}), items: [item] });
  }
  return strips;
}

/**
 * Where to scroll a row of tabs so the open tab shows, with `margin` px beside it. Positions are in
 * the row's own coordinates. Unchanged when the tab is already in view.
 */
export function tabScrollLeft(view: { scrollLeft: number; width: number }, tab: { left: number; width: number }, margin = 16): number {
  const right = tab.left + tab.width;
  if (right > view.scrollLeft + view.width) return right + margin - view.width;
  if (tab.left < view.scrollLeft) return Math.max(0, tab.left - margin);
  return view.scrollLeft;
}
