import type { GymRole } from "@fitcrm/shared/api/schemas";

/**
 * Bottom tabs by role: each user sees only their own screens. Routes for other roles are not just
 * hidden but protected (Tabs.Protected), and the server checks every request regardless.
 */
export type TabKey = "home" | "dashboard" | "schedule" | "card" | "shop" | "members" | "followups" | "clients" | "classes" | "workouts" | "alerts" | "plans" | "progress" | "more";

export const TABS_BY_ROLE: Record<GymRole, readonly TabKey[]> = {
  OWNER: ["dashboard", "members", "classes", "alerts", "more"],
  MANAGER: ["dashboard", "members", "classes", "alerts", "more"],
  FRONT_DESK: ["dashboard", "members", "classes", "more"],
  TRAINER: ["schedule", "clients", "classes", "plans", "more"],
  // The 4th member tab is the shop when the gym has one on show (see tabsFor).
  MEMBER: ["home", "classes", "workouts", "progress", "more"],
};

/** Routes a role may open without a tab of their own: members reach their card from Home. */
export const EXTRA_ROUTES_BY_ROLE: Partial<Record<GymRole, readonly TabKey[]>> = { MEMBER: ["card"] };

/** Declaration order of the tab routes (the visible order follows it). */
export const ALL_TABS: readonly TabKey[] = ["home", "dashboard", "schedule", "card", "shop", "members", "followups", "clients", "classes", "workouts", "alerts", "plans", "progress", "more"];

export const TAB_META: Record<TabKey, { title: string; icon: string; iconActive: string }> = {
  home: { title: "Home", icon: "home-outline", iconActive: "home" },
  shop: { title: "Shop", icon: "bag-handle-outline", iconActive: "bag-handle" },
  dashboard: { title: "Dashboard", icon: "grid-outline", iconActive: "grid" },
  schedule: { title: "Schedule", icon: "calendar-outline", iconActive: "calendar" },
  card: { title: "Membership", icon: "card-outline", iconActive: "card" },
  members: { title: "Members", icon: "people-outline", iconActive: "people" },
  followups: { title: "Follow-ups", icon: "call-outline", iconActive: "call" },
  clients: { title: "Clients", icon: "people-outline", iconActive: "people" },
  classes: { title: "Classes", icon: "barbell-outline", iconActive: "barbell" },
  workouts: { title: "Workouts", icon: "fitness-outline", iconActive: "fitness" },
  alerts: { title: "Alerts", icon: "notifications-outline", iconActive: "notifications" },
  plans: { title: "Plans", icon: "clipboard-outline", iconActive: "clipboard" },
  progress: { title: "Progress", icon: "trending-up-outline", iconActive: "trending-up" },
  more: { title: "More", icon: "ellipsis-horizontal-circle-outline", iconActive: "ellipsis-horizontal-circle" },
};

export type GymFlags = { shop?: boolean; followUps?: boolean } | null | undefined;

export function tabsFor(role: GymRole | null | undefined, gym?: GymFlags): readonly TabKey[] {
  if (!role) return [];
  const tabs = TABS_BY_ROLE[role];
  if (role === "MEMBER" && gym?.shop) return tabs.map((t) => (t === "progress" ? "shop" : t));
  // The front desk calls leads all day, so Follow-ups gets a tab after Members.
  if (role === "FRONT_DESK" && gym?.followUps) return tabs.flatMap((t) => (t === "members" ? [t, "followups" as const] : [t]));
  return tabs;
}

/**
 * Tabs plus routes the role may open without a tab (members: their card, and Progress or Shop;
 * owners and managers: Follow-ups, opened from the Dashboard card).
 */
export function routesFor(role: GymRole | null | undefined, gym?: GymFlags): readonly TabKey[] {
  if (!role) return [];
  const tabs = tabsFor(role, gym);
  const extra =
    role === "MEMBER"
      ? [...(EXTRA_ROUTES_BY_ROLE.MEMBER ?? []), tabs.includes("shop") ? "progress" : "shop"]
      : (role === "OWNER" || role === "MANAGER") && gym?.followUps
        ? ["followups"]
        : (EXTRA_ROUTES_BY_ROLE[role] ?? []);
  return [...tabs, ...(extra as TabKey[])];
}

export function homeTab(role: GymRole): TabKey {
  return TABS_BY_ROLE[role][0];
}

/**
 * Extra screen options per tab. More pops back to its menu when you leave it: Home opens Studio
 * (a screen inside More), and without this the More tab would reopen on Studio.
 */
export function tabScreenExtras(key: TabKey): { popToTopOnBlur?: boolean } {
  return key === "more" ? { popToTopOnBlur: true } : {};
}
