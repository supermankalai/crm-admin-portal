import type { Permission } from "@/domain/permissions";
import type { HubKey } from "@/domain/hubs";
import type { FeatureKey } from "@/domain/plan-limits";

/**
 * Icons are referenced by name so the (server-filtered) nav can be passed to a client component.
 * Each page in a hub has its own icon (shown on its tab).
 */
export type NavIcon =
  | "dashboard"
  | "members"
  | "payments"
  | "dues"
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
  | "leads"
  | "forms"
  | "ads"
  | "whatsapp"
  | "shop"
  | "studio"
  | "banners";

/**
 * `feature`: shown only when the gym's plan includes it. `hub`: its group in the dock (null:
 * reached elsewhere, e.g. Notifications on the bell). `keywords`: extra words for command search.
 * `group`: a run of tabs inside a hub (Grow); each run gets its own strip, and screen readers hear the name.
 */
export type NavItem = { label: string; path: string; icon: NavIcon; permission: Permission; hub: HubKey | null; feature?: FeatureKey; keywords?: string[]; group?: string };

/**
 * Gym navigation. Items are filtered on the server by the user's permissions; each target page
 * also checks the permission itself. Items are added here as their pages are built.
 */
export const GYM_NAV: NavItem[] = [
  { label: "Dashboard", path: "dashboard", icon: "dashboard", permission: "dashboard.view", hub: "desk", keywords: ["desk", "home", "today"] },
  { label: "Members", path: "members", icon: "members", permission: "members.view", hub: "members", keywords: ["clients", "people", "trial"] },
  { label: "Payments", path: "payments", icon: "payments", permission: "payments.view", hub: "money", keywords: ["invoices", "collect", "receipts"] },
  { label: "Pending payments", path: "payments/pending", icon: "dues", permission: "payments.view", hub: "money", keywords: ["dues", "owed", "overdue", "part payment", "balance", "collect"] },
  { label: "Membership plans", path: "plans", icon: "plans", permission: "plans.view", hub: "money", keywords: ["pricing", "packages", "memberships"] },
  { label: "Reports", path: "reports", icon: "reports", permission: "reports.view", hub: "money", keywords: ["analytics", "export", "revenue"] },
  { label: "Classes", path: "classes", icon: "classes", permission: "classes.view", hub: "classes", keywords: ["timetable", "sessions", "live"] },
  { label: "My schedule", path: "schedule", icon: "schedule", permission: "schedule.view", hub: "classes", keywords: ["calendar", "my classes"] },
  { label: "Personal training", path: "pt", icon: "pt", permission: "workouts.manage", hub: "classes", keywords: ["pt", "clients", "trainer"] },
  { label: "Workout plans", path: "workouts", icon: "workouts", permission: "workouts.manage", hub: "classes", keywords: ["exercise", "routine"] },
  { label: "Leads", path: "marketing", icon: "leads", permission: "leads.view", hub: "grow", feature: "marketing", group: "Find members", keywords: ["marketing", "enquiries", "lead board", "follow up", "trial"] },
  { label: "Lead forms", path: "marketing/forms", icon: "forms", permission: "marketing.manage", hub: "grow", feature: "marketing", group: "Find members", keywords: ["join page", "qr", "poster", "marketing"] },
  { label: "Meta ads", path: "marketing/meta", icon: "ads", permission: "leads.view", hub: "grow", feature: "marketing", group: "Find members", keywords: ["facebook", "instagram", "ads", "marketing"] },
  { label: "WhatsApp", path: "marketing/whatsapp", icon: "whatsapp", permission: "leads.view", hub: "grow", feature: "marketing", group: "Talk to members", keywords: ["messages", "reminders", "templates"] },
  { label: "Announcements", path: "announcements", icon: "announcements", permission: "announcements.manage", hub: "grow", group: "Talk to members", keywords: ["notice", "news"] },
  { label: "Home banners", path: "banners", icon: "banners", permission: "banners.manage", hub: "grow", group: "Talk to members", keywords: ["app", "home"] },
  { label: "Shop", path: "shop", icon: "shop", permission: "shop.orders", hub: "grow", feature: "shop", group: "Sell more", keywords: ["products", "orders", "store"] },
  { label: "Studio", path: "studio", icon: "studio", permission: "plans.manage", hub: "grow", feature: "studio", group: "Sell more", keywords: ["videos"] },
  { label: "Staff", path: "staff", icon: "staff", permission: "staff.view", hub: "setup", keywords: ["trainers", "team", "invite"] },
  { label: "Settings", path: "settings", icon: "settings", permission: "settings.manage", hub: "setup", keywords: ["profile", "branding", "hours", "devices", "biometric", "razorpay", "locations"] },
  { label: "Plan & billing", path: "billing", icon: "billing", permission: "billing.manage", hub: "setup", keywords: ["subscription", "upgrade"] },
  { label: "Audit log", path: "audit", icon: "audit", permission: "audit.view", hub: "setup", keywords: ["history", "activity"] },
  { label: "Notifications", path: "notifications", icon: "notifications", permission: "notifications.view", hub: null },
];
