import type { Permission } from "@/domain/permissions";
import type { FeatureKey } from "@/domain/plan-limits";

/** Icons are referenced by name so the (server-filtered) nav can be passed to a client component. */
export type NavIcon =
  | "dashboard"
  | "members"
  | "payments"
  | "plans"
  | "classes"
  | "staff"
  | "schedule"
  | "reports"
  | "notifications"
  | "settings"
  | "audit"
  | "billing"
  | "announcements"
  | "workouts"
  | "pt"
  | "marketing"
  | "shop"
  | "studio"
  | "banners";

/** `feature`: shown only when the gym's plan includes it. */
export type NavItem = { label: string; path: string; icon: NavIcon; permission: Permission; feature?: FeatureKey };

/**
 * Gym navigation. Items are filtered on the server by the user's permissions; each target page
 * also checks the permission itself. Items are added here as their pages are built.
 */
export const GYM_NAV: NavItem[] = [
  { label: "Dashboard", path: "dashboard", icon: "dashboard", permission: "dashboard.view" },
  { label: "Members", path: "members", icon: "members", permission: "members.view" },
  { label: "Payments", path: "payments", icon: "payments", permission: "payments.view" },
  { label: "Classes", path: "classes", icon: "classes", permission: "classes.view" },
  { label: "Membership plans", path: "plans", icon: "plans", permission: "plans.view" },
  { label: "Staff", path: "staff", icon: "staff", permission: "staff.view" },
  { label: "My schedule", path: "schedule", icon: "schedule", permission: "schedule.view" },
  { label: "Personal training", path: "pt", icon: "pt", permission: "workouts.manage" },
  { label: "Marketing", path: "marketing", icon: "marketing", permission: "leads.view", feature: "marketing" },
  { label: "Shop", path: "shop", icon: "shop", permission: "shop.orders", feature: "shop" },
  { label: "Studio", path: "studio", icon: "studio", permission: "plans.manage", feature: "studio" },
  { label: "Workout plans", path: "workouts", icon: "workouts", permission: "workouts.manage" },
  { label: "Announcements", path: "announcements", icon: "announcements", permission: "announcements.manage" },
  { label: "Home banners", path: "banners", icon: "banners", permission: "banners.manage" },
  { label: "Reports", path: "reports", icon: "reports", permission: "reports.view" },
  { label: "Notifications", path: "notifications", icon: "notifications", permission: "notifications.view" },
  { label: "Settings", path: "settings", icon: "settings", permission: "settings.manage" },
  { label: "Audit log", path: "audit", icon: "audit", permission: "audit.view" },
  { label: "Plan & billing", path: "billing", icon: "billing", permission: "billing.manage" },
];
