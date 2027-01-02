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
  | "insights"
  | "leaving"
  | "visits"
  | "revenue"
  | "notifications"
  | "settings"
  | "audit"
  | "billing"
  | "announcements"
  | "workouts"
  | "diet"
  | "pt"
  | "ptClients"
  | "leads"
  | "forms"
  | "ads"
  | "whatsapp"
  | "shop"
  | "studio"
  | "banners"
  | "expenses"
  | "bills"
  | "profit"
  | "expenseSetup";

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
  { label: "Check-ins", path: "check-ins", icon: "visits", permission: "checkin.perform", hub: "members", keywords: ["attendance", "door", "at the door", "fingerprint", "turned away", "visits log"] },
  { label: "Payments", path: "payments", icon: "payments", permission: "payments.view", hub: "money", keywords: ["invoices", "collect", "receipts"] },
  { label: "Pending payments", path: "payments/pending", icon: "dues", permission: "payments.view", hub: "money", keywords: ["dues", "owed", "overdue", "part payment", "balance", "collect"] },
  { label: "Expenses", path: "expenses", icon: "expenses", permission: "expenses.add", hub: "money", keywords: ["spend", "costs", "rent", "salary", "eb bill", "vendor", "receipt"] },
  { label: "Bills to pay", path: "expenses/bills", icon: "bills", permission: "expenses.manage", hub: "money", keywords: ["rent", "repeating", "due", "electricity", "recurring"] },
  { label: "Membership plans", path: "plans", icon: "plans", permission: "plans.view", hub: "money", keywords: ["pricing", "packages", "memberships"] },
  { label: "Classes", path: "classes", icon: "classes", permission: "classes.view", hub: "classes", keywords: ["timetable", "sessions", "live"] },
  { label: "My schedule", path: "schedule", icon: "schedule", permission: "schedule.view", hub: "classes", keywords: ["calendar", "my classes"] },
  { label: "PT clients", path: "pt/clients", icon: "ptClients", permission: "workouts.manage", hub: "classes", keywords: ["pt", "personal training", "clients", "trainer", "sessions left"] },
  { label: "Personal training", path: "pt", icon: "pt", permission: "workouts.manage", hub: "classes", keywords: ["pt", "trainer", "packages", "sessions"] },
  { label: "Workout plans", path: "workouts", icon: "workouts", permission: "workouts.manage", hub: "classes", keywords: ["exercise", "routine"] },
  { label: "Diet plans", path: "diet", icon: "diet", permission: "workouts.manage", hub: "classes", keywords: ["diet", "meal plan", "nutrition", "food", "calories", "protein"] },
  { label: "Leads", path: "marketing", icon: "leads", permission: "leads.view", hub: "grow", feature: "marketing", group: "Find members", keywords: ["marketing", "enquiries", "lead board", "follow up", "trial"] },
  { label: "Lead forms", path: "marketing/forms", icon: "forms", permission: "marketing.manage", hub: "grow", feature: "marketing", group: "Find members", keywords: ["join page", "qr", "poster", "marketing"] },
  { label: "Meta ads", path: "marketing/meta", icon: "ads", permission: "leads.view", hub: "grow", feature: "marketing", group: "Find members", keywords: ["facebook", "instagram", "ads", "marketing"] },
  { label: "WhatsApp", path: "marketing/whatsapp", icon: "whatsapp", permission: "leads.view", hub: "grow", feature: "marketing", group: "Talk to members", keywords: ["messages", "reminders", "templates"] },
  { label: "Announcements", path: "announcements", icon: "announcements", permission: "announcements.manage", hub: "grow", group: "Talk to members", keywords: ["notice", "news"] },
  { label: "Home banners", path: "banners", icon: "banners", permission: "banners.manage", hub: "grow", group: "Talk to members", keywords: ["app", "home"] },
  { label: "Shop", path: "shop", icon: "shop", permission: "shop.orders", hub: "grow", feature: "shop", group: "Sell more", keywords: ["products", "orders", "store"] },
  { label: "Studio", path: "studio", icon: "studio", permission: "plans.manage", hub: "grow", feature: "studio", group: "Sell more", keywords: ["videos"] },
  { label: "Overview", path: "analytics", icon: "insights", permission: "reports.view", hub: "analytics", feature: "reports", keywords: ["analytics", "reports", "kpi", "insights"] },
  { label: "Members", path: "analytics/members", icon: "members", permission: "reports.view", hub: "analytics", feature: "reports", keywords: ["retention", "churn", "joined", "left", "renewal rate"] },
  { label: "Likely to leave", path: "analytics/leaving", icon: "leaving", permission: "reports.view", hub: "analytics", feature: "reports", keywords: ["at risk", "churn", "not visiting", "inactive"] },
  { label: "Visits", path: "analytics/visits", icon: "visits", permission: "reports.view", hub: "analytics", feature: "reports", keywords: ["attendance", "check-ins", "busy hours", "peak"] },
  { label: "Enquiries", path: "analytics/enquiries", icon: "leads", permission: "reports.view", hub: "analytics", feature: "reports", keywords: ["leads", "conversion", "sources", "funnel"] },
  { label: "Money", path: "analytics/money", icon: "revenue", permission: "reports.view", hub: "analytics", feature: "reports", keywords: ["revenue", "income", "export", "payment methods"] },
  { label: "Classes & trainers", path: "analytics/classes", icon: "classes", permission: "reports.view", hub: "analytics", feature: "reports", keywords: ["class fill", "trainers", "pt", "no-shows"] },
  { label: "Profit", path: "analytics/profit", icon: "profit", permission: "expenses.manage", hub: "analytics", feature: "reports", keywords: ["profit", "loss", "expenses", "break-even", "cost per member", "budget"] },
  { label: "Staff", path: "staff", icon: "staff", permission: "staff.view", hub: "setup", keywords: ["trainers", "team", "invite"] },
  { label: "Settings", path: "settings", icon: "settings", permission: "settings.manage", hub: "setup", keywords: ["profile", "branding", "hours", "devices", "biometric", "razorpay", "locations"] },
  { label: "Expense setup", path: "expense-setup", icon: "expenseSetup", permission: "expenses.admin", hub: "setup", keywords: ["expense categories", "budgets", "vendors", "approval limit"] },
  { label: "Plan & billing", path: "billing", icon: "billing", permission: "billing.manage", hub: "setup", keywords: ["subscription", "upgrade"] },
  { label: "Audit log", path: "audit", icon: "audit", permission: "audit.view", hub: "setup", keywords: ["history", "activity"] },
  { label: "Notifications", path: "notifications", icon: "notifications", permission: "notifications.view", hub: null },
];
