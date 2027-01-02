/**
 * Gym roles → permissions. The single source of truth for what each role may do inside a gym.
 * Checked on the server for every page, action and API route (UI hiding is cosmetic only).
 */

export type GymRole = "OWNER" | "MANAGER" | "FRONT_DESK" | "TRAINER";

export const PERMISSIONS = [
  "dashboard.view",
  "dashboard.financials",
  "members.view",
  "members.viewAll", // without it (trainers), only assigned clients are visible
  "members.create",
  "members.edit",
  "members.editContact",
  "members.delete",
  "members.notes",
  "members.import", // bulk upload from a CSV or Excel file (owners only)
  "plans.view",
  "plans.manage",
  "payments.view",
  "payments.record",
  "payments.refund",
  "checkin.perform",
  "classes.view",
  "classes.manage",
  "classes.manageOwn",
  "classes.book",
  "workouts.manage", // workout plans, PT sessions, client progress (own clients; managers: all)
  "pt.manage", // assign trainers to clients, end assignments, set goals; PT sessions for any trainer
  "staff.view",
  "staff.manage",
  "staff.invite",
  "schedule.view",
  "reports.view",
  "reports.export",
  "notifications.view",
  "announcements.manage", // publish and delete gym announcements (members' app and staff)
  "settings.manage",
  "billing.manage",
  "audit.view",
  "leads.view", // the lead board, lead details and the marketing overview
  "leads.manage", // add and work leads: assign, move, follow-ups, book trials
  "marketing.manage", // join-page settings, trial length, delete leads, reassign anyone's leads
  "shop.manage", // gym shop: add, edit, hide and archive products
  "banners.manage", // member app home banners: add, edit, schedule, switch off
  "shop.orders", // gym shop: see orders, mark ready, mark collected (records the payment), cancel
  "payments.online.manage", // Razorpay keys and the "Members can pay online" switch (owners only)
  "expenses.add", // add an expense (front desk: up to the gym's limit without approval, and sees only their own)
  "expenses.manage", // every expense, edit, repeating bills, profit, export
  "expenses.admin", // approve or decline, delete, import, categories, budgets, vendors and rules (owners only)
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ALL = new Set<Permission>(PERMISSIONS);

const MANAGER = new Set<Permission>([
  "dashboard.view",
  "dashboard.financials",
  "members.view",
  "members.viewAll",
  "members.create",
  "members.edit",
  "members.editContact",
  "members.delete",
  "members.notes",
  "plans.view",
  "plans.manage",
  "payments.view",
  "payments.record",
  "payments.refund",
  "checkin.perform",
  "classes.view",
  "classes.manage",
  "classes.manageOwn",
  "classes.book",
  "workouts.manage",
  "pt.manage",
  "staff.view",
  "staff.invite",
  "schedule.view",
  "reports.view",
  "reports.export",
  "notifications.view",
  "announcements.manage",
  "leads.view",
  "leads.manage",
  "marketing.manage",
  "shop.manage",
  "shop.orders",
  "banners.manage",
  "expenses.add",
  "expenses.manage",
]);

const FRONT_DESK = new Set<Permission>([
  "dashboard.view",
  "members.view",
  "members.viewAll",
  "members.create",
  "members.editContact",
  "plans.view",
  "payments.view",
  "payments.record",
  "checkin.perform",
  "classes.view",
  "classes.book",
  "schedule.view",
  "notifications.view",
  "leads.view",
  "leads.manage",
  "shop.orders",
  "expenses.add",
]);

const TRAINER = new Set<Permission>([
  "dashboard.view",
  "members.view",
  "members.notes",
  "classes.view",
  "classes.manageOwn",
  "workouts.manage",
  "schedule.view",
  "notifications.view",
]);

const MATRIX: Record<GymRole, ReadonlySet<Permission>> = {
  OWNER: ALL,
  MANAGER,
  FRONT_DESK,
  TRAINER,
};

export function can(role: GymRole, permission: Permission): boolean {
  return MATRIX[role].has(permission);
}

export function permissionsFor(role: GymRole): Permission[] {
  return PERMISSIONS.filter((p) => MATRIX[role].has(p));
}

/** Roles a staff member may invite or assign. Only owners can create managers or owners. */
export function assignableRoles(actor: GymRole): GymRole[] {
  if (actor === "OWNER") return ["OWNER", "MANAGER", "FRONT_DESK", "TRAINER"];
  if (actor === "MANAGER") return ["FRONT_DESK", "TRAINER"];
  return [];
}

export const ROLE_LABELS: Record<GymRole, string> = {
  OWNER: "Owner",
  MANAGER: "Manager",
  FRONT_DESK: "Front desk",
  TRAINER: "Trainer",
};
