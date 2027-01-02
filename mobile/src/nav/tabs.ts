import type { GymRole } from "@fitcrm/shared/api/schemas";

/**
 * Bottom tabs by role: each user sees only their own screens. Routes for other roles are not just
 * hidden but protected (Tabs.Protected), and the server checks every request regardless.
 */
export type TabKey = "home" | "dashboard" | "schedule" | "card" | "shop" | "members" | "followups" | "clients" | "classes" | "workouts" | "alerts" | "plans" | "progress" | "diet" | "quick" | "more";

export const TABS_BY_ROLE: Record<GymRole, readonly TabKey[]> = {
  OWNER: ["dashboard", "members", "classes", "more"],
  MANAGER: ["dashboard", "members", "classes", "more"],
  FRONT_DESK: ["dashboard", "members", "classes", "more"],
  TRAINER: ["schedule", "clients", "plans", "more"],
  MEMBER: ["home", "classes", "workouts", "more"],
};

/**
 * Routes a role may open without a tab of their own (from Home, the Dashboard bell or Quick actions).
 * Every role has "quick": the middle slot of the bar, which opens Quick actions instead of a screen.
 */
export const EXTRA_ROUTES_BY_ROLE: Record<GymRole, readonly TabKey[]> = {
  OWNER: ["alerts", "quick"],
  MANAGER: ["alerts", "quick"],
  FRONT_DESK: ["quick"],
  TRAINER: ["classes", "quick"],
  MEMBER: ["card", "progress", "diet", "quick"],
};

/** Declaration order of the tab routes (the visible order follows it). */
export const ALL_TABS: readonly TabKey[] = ["home", "dashboard", "schedule", "card", "shop", "members", "followups", "clients", "classes", "workouts", "alerts", "plans", "progress", "diet", "quick", "more"];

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
  diet: { title: "Diet", icon: "nutrition-outline", iconActive: "nutrition" },
  quick: { title: "Quick actions", icon: "apps-outline", iconActive: "apps" },
  more: { title: "More", icon: "ellipsis-horizontal-circle-outline", iconActive: "ellipsis-horizontal-circle" },
};

export type GymFlags = { shop?: boolean; followUps?: boolean } | null | undefined;

export function tabsFor(role: GymRole | null | undefined, gym?: GymFlags): readonly TabKey[] {
  if (!role) return [];
  const tabs = TABS_BY_ROLE[role];
  // The front desk calls leads all day, so Follow-ups takes the Classes tab (Classes opens from Quick actions).
  if (role === "FRONT_DESK" && gym?.followUps) return tabs.map((t) => (t === "classes" ? "followups" : t));
  return tabs;
}

/**
 * Tabs plus routes the role may open without a tab (members: their card, Progress, Diet and, when the gym
 * has one, the shop; owners and managers: Alerts and Follow-ups; the front desk: Classes when
 * Follow-ups took its tab; trainers: Classes).
 */
export function routesFor(role: GymRole | null | undefined, gym?: GymFlags): readonly TabKey[] {
  if (!role) return [];
  const tabs = tabsFor(role, gym);
  const extra: TabKey[] = [...EXTRA_ROUTES_BY_ROLE[role]];
  if (role === "MEMBER" && gym?.shop) extra.push("shop");
  if ((role === "OWNER" || role === "MANAGER") && gym?.followUps) extra.push("followups");
  if (role === "FRONT_DESK" && !tabs.includes("classes")) extra.push("classes");
  return [...tabs, ...extra.filter((k) => !tabs.includes(k))];
}

/**
 * The order the tab screens are declared in: the role's tabs with the Quick actions slot third (the
 * middle of four), then every other route (hidden or not allowed). The bar shows them in this order.
 */
export function screenOrder(role: GymRole | null | undefined, gym?: GymFlags): readonly TabKey[] {
  const tabs = tabsFor(role, gym);
  const first: TabKey[] = [...tabs.slice(0, 2), "quick", ...tabs.slice(2)];
  return [...first, ...ALL_TABS.filter((k) => !first.includes(k))];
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
