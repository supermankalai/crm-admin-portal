import type Ionicons from "@expo/vector-icons/Ionicons";
import type { GymRole } from "@fitcrm/shared/api/schemas";
import type { Permission } from "@fitcrm/shared/domain/permissions";
import type { ScheduleItem } from "@/lib/fitness-queries";
import { localDay } from "@/lib/format";
import type { LiveLink } from "@/lib/live";

/**
 * Quick actions: the shortcuts behind the round button in the middle of the bottom bar. Each role
 * gets its own set; tiles the gym hasn't switched on, or the person may not use, are left out.
 * The first tile is the one the role uses most and is drawn in the gym colour.
 */

/** Where a tile goes: a screen, a screen inside More (opened over the More menu), the renew sheet, or a call. */
export type QuickTarget = { kind: "route"; href: string } | { kind: "more"; href: string } | { kind: "renew" } | { kind: "live"; link: LiveLink };

export type QuickAction = {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  to: QuickTarget;
  primary: boolean;
  /** How many are waiting (no badge for none). */
  badge?: number;
};

export type QuickGym = {
  role: GymRole;
  permissions: readonly string[];
  shop?: boolean;
  studio?: boolean;
  followUps?: boolean;
  access: { writable: boolean };
};

/** What the tiles need beyond the gym, taken from screens the app has already loaded. */
export type QuickData = {
  /** Members: days left on the current plan (null without one). */
  daysLeft?: number | null;
  /** Staff: leads to call by the end of today. */
  followUpsToCall?: number;
  /** Owners and managers: freeze requests waiting for a decision. */
  freezeRequests?: number;
  /** Trainers: the next class that hasn't ended, and an online PT session later today. */
  nextClassId?: string | null;
  nextOnlinePt?: LiveLink | null;
};

/**
 * A trainer's tiles from their schedule: the next class that hasn't ended (Take attendance), and an
 * online or hybrid PT session still to come today in the gym's time zone (Join online PT).
 */
export function trainerQuickData(items: readonly ScheduleItem[], now: number, timeZone: string): Pick<QuickData, "nextClassId" | "nextOnlinePt"> {
  const today = localDay(new Date(now).toISOString(), timeZone);
  const open = items
    .filter((i) => i.kind !== "shift" && i.status === "SCHEDULED" && new Date(i.endsAt).getTime() > now)
    .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  const cls = open.find((i) => i.kind === "class");
  const pt = open.find((i) => i.kind === "pt" && i.deliveryMode !== "IN_PERSON" && localDay(i.startsAt, timeZone) === today);
  return { nextClassId: cls?.id ?? null, nextOnlinePt: pt ? { kind: "pt", sessionId: pt.id } : null };
}

/** A member's Renew tile takes the gym-colour spot this many days before the plan ends. */
export const RENEW_SOON_DAYS = 7;

type Tile = Omit<QuickAction, "primary"> & { show: boolean };

const route = (href: string): QuickTarget => ({ kind: "route", href });
const more = (href: string): QuickTarget => ({ kind: "more", href });
const count = (n: number | undefined) => (n && n > 0 ? n : undefined);

export function quickActionsFor(gym: QuickGym, data: QuickData): QuickAction[] {
  const can = (p: Permission) => gym.permissions.includes(p);
  const writable = gym.access.writable;
  const leads = !!gym.followUps && can("leads.manage");

  const staffTiles: Record<string, Tile> = {
    addMember: { key: "addMember", label: "Add member", icon: "person-add-outline", to: route("/members/new"), show: writable && can("members.create") },
    collect: { key: "collect", label: "Collect payment", icon: "cash-outline", to: route("/members?pick=pay"), show: writable && can("payments.record") },
    sell: { key: "sell", label: "Sell a plan", icon: "card-outline", to: route("/members?pick=sell"), show: writable && can("payments.record") },
    enquiry: { key: "enquiry", label: "Add enquiry", icon: "chatbubble-ellipses-outline", to: route("/members/enquiry"), show: writable && leads },
    followUps: { key: "followUps", label: "Follow-ups", icon: "call-outline", to: route("/followups"), show: !!gym.followUps, badge: count(data.followUpsToCall) },
    freeze: { key: "freeze", label: "Freeze requests", icon: "snow-outline", to: route("/alerts"), show: can("members.edit"), badge: count(data.freezeRequests) },
    ending: { key: "ending", label: "Expiring soon", icon: "time-outline", to: route("/members?status=ending"), show: true },
    classes: { key: "classes", label: "Today's classes", icon: "calendar-outline", to: route("/classes"), show: true },
    addExpense: { key: "addExpense", label: "Add expense", icon: "wallet-outline", to: more("/more/expenses/add"), show: writable && can("expenses.add") },
    shopOrders: { key: "shopOrders", label: "Shop orders", icon: "receipt-outline", to: more("/more/shop-orders"), show: !!gym.shop && can("shop.orders") },
  };

  let tiles: Tile[];
  switch (gym.role) {
    case "MEMBER": {
      const soon = data.daysLeft != null && data.daysLeft <= RENEW_SOON_DAYS;
      const book: Tile = { key: "book", label: "Book a class", icon: "calendar-outline", to: route("/classes"), show: true };
      const renew: Tile = { key: "renew", label: "Renew plan", icon: "card-outline", to: { kind: "renew" }, show: true };
      const rest: Tile[] = [
        { key: "workout", label: "Today's workout", icon: "barbell-outline", to: route("/workouts"), show: true },
        { key: "diet", label: "Today's diet", icon: "nutrition-outline", to: route("/diet"), show: true },
        { key: "weight", label: "Log weight", icon: "trending-up-outline", to: route("/progress/log"), show: true },
        renew,
        { key: "studio", label: "Studio videos", icon: "play-circle-outline", to: more("/more/studio"), show: !!gym.studio },
        { key: "shop", label: "Gym shop", icon: "bag-handle-outline", to: route("/shop"), show: !!gym.shop },
        { key: "friend", label: "Bring a friend", icon: "people-outline", to: more("/more/friends"), show: true },
        { key: "freeze", label: "Freeze my plan", icon: "snow-outline", to: more("/more/freeze"), show: true },
        { key: "visits", label: "My visits", icon: "footsteps-outline", to: more("/more/attendance"), show: true },
      ];
      // Renew moves to the front when the plan is about to end; Book a class keeps its place otherwise.
      tiles = soon ? [renew, book, ...rest.filter((t) => t !== renew)] : [book, ...rest];
      break;
    }
    case "OWNER":
    case "MANAGER": {
      const s = staffTiles;
      tiles = [s.addMember, s.collect, s.sell, s.enquiry, s.followUps, s.freeze, s.ending, s.classes, s.addExpense, s.shopOrders];
      break;
    }
    case "FRONT_DESK": {
      const s = staffTiles;
      tiles = [s.enquiry, s.followUps, s.addMember, s.collect, s.classes, s.ending, s.addExpense];
      break;
    }
    case "TRAINER":
      tiles = [
        { key: "attendance", label: "Take attendance", icon: "clipboard-outline", to: route(data.nextClassId ? `/classes/${data.nextClassId}` : "/classes"), show: true },
        { key: "ptSession", label: "Log PT session", icon: "create-outline", to: route("/clients?pick=session"), show: true },
        { key: "onlinePt", label: "Join online PT", icon: "videocam-outline", to: data.nextOnlinePt ? { kind: "live", link: data.nextOnlinePt } : route("/schedule"), show: !!data.nextOnlinePt },
        { key: "assign", label: "Assign a plan", icon: "send-outline", to: route("/plans?pick=assign"), show: true },
        { key: "newPlan", label: "New template", icon: "add-circle-outline", to: route("/plans/edit"), show: true },
        { key: "classes", label: "Classes", icon: "calendar-outline", to: route("/classes"), show: true },
        { key: "dietCheck", label: "Diet check", icon: "nutrition-outline", to: route("/clients/diet-check"), show: true },
      ];
      break;
  }

  // The first tile shown is the one in the gym colour (the role's main job, or the next one allowed).
  return tiles
    .filter((t) => t.show)
    .map(({ show: _show, ...t }, i) => ({ ...t, primary: i === 0, ...(t.badge ? { badge: t.badge } : {}) }));
}
