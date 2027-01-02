import type { GymRole } from "./permissions";
import { formatStartDay } from "./online-pay";

/**
 * Which alerts exist, who receives them, and how they are worded. Generation is idempotent:
 * every alert has a dedupe key per recipient, so running the job again never repeats one.
 */

export type NotificationKind =
  | "MEMBERSHIP_EXPIRING"
  | "PAYMENT_OVERDUE"
  | "PLAN_LIMIT_NEAR"
  | "SUBSCRIPTION_EXPIRING"
  | "SYSTEM"
  | "CLASS_REMINDER"
  | "WAITLIST_PROMOTED"
  | "PAYMENT_DUE"
  | "ANNOUNCEMENT"
  | "CLASS_FULL"
  | "DELETION_REQUEST"
  | "PT_ASSIGNED"
  | "PT_ENDED"
  | "PT_SESSION_BOOKED"
  | "PT_SESSION_CANCELLED"
  | "PT_SESSION_REMINDER"
  | "PT_CREDITS_LOW"
  | "PT_PACKAGE_EXPIRING"
  | "LIVE_CLASS_STARTING"
  | "LIVE_PT_STARTING"
  | "DEVICE_OFFLINE"
  | "DEVICE_REVIEW"
  | "LEAD_NEW"
  | "LEAD_FOLLOW_UP_DUE"
  | "META_RECONNECT"
  | "WHATSAPP_ATTENTION"
  | "SHOP_ORDER_READY"
  | "SHOP_ORDER_CANCELLED"
  | "ONLINE_PAYMENT_RECEIVED"
  | "ONLINE_PAYMENT_ATTENTION"
  | "FREEZE_REQUEST"
  | "FREEZE_APPROVED"
  | "FREEZE_DECLINED"
  | "REFERRAL_REWARD"
  | "EXPENSE_APPROVAL"
  | "BILL_DUE"
  | "BUDGET_NEAR";

/** Marketing alerts to staff about leads (switched by "leads"). */
export const LEAD_KINDS: readonly NotificationKind[] = ["LEAD_NEW", "LEAD_FOLLOW_UP_DUE", "META_RECONNECT", "WHATSAPP_ATTENTION"];

/** Shown when Meta stops accepting a gym's connection (docs/MARKETING_META.md D8). */
export const META_RECONNECT_TEXT = { title: "Meta needs reconnecting", body: "Leads from Facebook and Instagram are paused. Reconnect in Marketing → Meta ads." } as const;

/** Personal training alerts: sent to the member and their trainer (switched by "training"). */
export const PT_KINDS: readonly NotificationKind[] = ["PT_ASSIGNED", "PT_ENDED", "PT_SESSION_BOOKED", "PT_SESSION_CANCELLED", "PT_SESSION_REMINDER", "PT_CREDITS_LOW", "PT_PACKAGE_EXPIRING", "LIVE_PT_STARTING"];

/** "Starts soon, join now" for online sessions: sent when the call opens. */
export const LIVE_KINDS: readonly NotificationKind[] = ["LIVE_CLASS_STARTING", "LIVE_PT_STARTING"];

/** Alerts sent to staff by role (the rest go to a specific member, or everyone for announcements). */
export type StaffAlertKind = "MEMBERSHIP_EXPIRING" | "PAYMENT_OVERDUE" | "PLAN_LIMIT_NEAR" | "SUBSCRIPTION_EXPIRING" | "CLASS_FULL" | "DEVICE_OFFLINE" | "DEVICE_REVIEW" | "FREEZE_REQUEST" | "EXPENSE_APPROVAL" | "BILL_DUE" | "BUDGET_NEAR";

export const EXPIRY_WARNING_DAYS = 7;
export const SUBSCRIPTION_WARNING_DAYS = 7;
/** Warn when a plan limit is this full (percent). */
export const PLAN_LIMIT_WARNING_PERCENT = 90;

export const RECIPIENT_ROLES: Record<StaffAlertKind, readonly GymRole[]> = {
  MEMBERSHIP_EXPIRING: ["OWNER", "MANAGER", "FRONT_DESK"],
  PAYMENT_OVERDUE: ["OWNER", "MANAGER"],
  PLAN_LIMIT_NEAR: ["OWNER"],
  SUBSCRIPTION_EXPIRING: ["OWNER"],
  CLASS_FULL: ["OWNER", "MANAGER", "FRONT_DESK"],
  DEVICE_OFFLINE: ["OWNER", "MANAGER"],
  DEVICE_REVIEW: ["OWNER", "MANAGER"],
  // Only owners and managers can approve a freeze (members.edit).
  FREEZE_REQUEST: ["OWNER", "MANAGER"],
  // Expenses: only owners approve, and bills and budgets are the owner's money.
  EXPENSE_APPROVAL: ["OWNER"],
  BILL_DUE: ["OWNER"],
  BUDGET_NEAR: ["OWNER"],
};

/** Members are reminded this long before a class they booked. */
export const CLASS_REMINDER_MINUTES = 120;
/** Members are reminded of an invoice this many days before it's due (and again once overdue). */
export const PAYMENT_DUE_WARNING_DAYS = 3;

export function dedupeKey(kind: NotificationKind, subject: string, recipientUserId: string): string {
  return `${kind.toLowerCase()}:${subject}:${recipientUserId}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function expiringText(memberName: string, daysLeft: number) {
  return {
    title: "Membership expiring soon",
    body: daysLeft <= 0 ? `${memberName}'s membership ends today.` : `${memberName}'s membership ends in ${plural(daysLeft, "day")}.`,
  };
}

export function overdueText(invoiceNumber: string, memberName: string, daysOverdue: number) {
  return { title: "Payment overdue", body: `Invoice ${invoiceNumber} for ${memberName} is ${plural(daysOverdue, "day")} overdue.` };
}

export function subscriptionText(planName: string, daysLeft: number, trial: boolean) {
  const what = trial ? "Your free trial" : `Your ${planName} subscription`;
  return {
    title: trial ? "Trial ending soon" : "Subscription renewal due",
    body: daysLeft <= 0 ? `${what} ends today. Renew to keep full access.` : `${what} ends in ${plural(daysLeft, "day")}. Renew to keep full access.`,
  };
}

export type LimitName = "members" | "staff" | "locations";

export function isNearLimit(used: number, max: number): boolean {
  return max > 0 && used * 100 >= max * PLAN_LIMIT_WARNING_PERCENT;
}

export function limitText(kind: LimitName, used: number, max: number) {
  return { title: "Plan limit almost reached", body: `You're using ${used} of ${max} ${kind} on your plan. Upgrade before you run out.` };
}

export function classFullText(className: string, when: string) {
  return { title: "Class is full", body: `${className} (${when}) is fully booked.` };
}

export function deviceOfflineText(deviceName: string, since: string) {
  return { title: "Attendance device offline", body: `${deviceName} hasn't been in touch since ${since}. Check its power and internet. Punches are kept on the device and arrive once it reconnects.` };
}

export function deviceReviewText(deviceName: string, count: number) {
  return {
    title: "Confirm door changes on device",
    body: `${count} members are due to be blocked or removed on ${deviceName}. That many at once is held until you confirm it under Settings → Devices.`,
  };
}

export function deletionRequestText() {
  return { title: "Account deletion request", body: "A member asked for their app account and personal data to be deleted. Review it under Members → Deletion requests." };
}

// ─────────────────────────────── Member-facing (in the app's inbox) ───────────────────────────────

export function classReminderText(className: string, time: string) {
  return { title: "Class reminder", body: `${className} starts at ${time}. See you there!` };
}

export function waitlistPromotedText(className: string, when: string) {
  return { title: "You're in!", body: `A spot opened up in ${className} (${when}) and you've been booked in.` };
}

export function memberExpiringText(planName: string, endsOn: string, daysLeft: number) {
  return {
    title: "Your membership ends soon",
    body: daysLeft <= 0 ? `Your ${planName} membership ends today. Renew at the front desk to keep training.` : `Your ${planName} membership ends on ${endsOn}. Renew at the front desk to keep training.`,
  };
}

export function paymentDueText(invoiceNumber: string, dueOn: string, overdue: boolean) {
  return overdue
    ? { title: "Payment overdue", body: `Invoice ${invoiceNumber} was due on ${dueOn}. Please pay at the front desk.` }
    : { title: "Payment due soon", body: `Invoice ${invoiceNumber} is due on ${dueOn}.` };
}

// ─────────────────────────────── Preferences and push ───────────────────────────────

export const PREFERENCE_KEYS = ["classReminders", "waitlist", "membership", "payments", "announcements", "staffAlerts", "training", "leads"] as const;
export type PreferenceKey = (typeof PREFERENCE_KEYS)[number];
export type Preferences = Record<PreferenceKey, boolean>;
export const DEFAULT_PREFERENCES: Preferences = { classReminders: true, waitlist: true, membership: true, payments: true, announcements: true, staffAlerts: true, training: true, leads: true };

export const PREFERENCE_LABELS: Record<PreferenceKey, { label: string; description: string; for: "member" | "staff" | "both" }> = {
  classReminders: { label: "Class reminders", description: "Before a class you booked", for: "member" },
  waitlist: { label: "Waitlist", description: "When a spot opens and you're booked in", for: "member" },
  membership: { label: "Membership", description: "When your membership is about to end", for: "member" },
  payments: { label: "Payments & shop", description: "When a payment is due or overdue, and shop order updates", for: "member" },
  announcements: { label: "Announcements", description: "News from your gym", for: "both" },
  staffAlerts: { label: "Gym alerts", description: "Expiring memberships, overdue payments, full classes", for: "staff" },
  training: { label: "Personal training", description: "Your trainer, PT sessions and reminders, package credits", for: "both" },
  leads: { label: "Leads", description: "New enquiries and follow-ups due", for: "staff" },
};

export type Recipient = "member" | "staff";

/** Which preference switches a notification's push alert. */
export function preferenceFor(kind: NotificationKind, recipient: Recipient): PreferenceKey {
  if (kind === "ANNOUNCEMENT") return "announcements";
  if (PT_KINDS.includes(kind)) return "training";
  if (LEAD_KINDS.includes(kind)) return "leads";
  if (recipient === "staff") return "staffAlerts";
  switch (kind) {
    case "CLASS_REMINDER":
    case "LIVE_CLASS_STARTING":
      return "classReminders";
    case "WAITLIST_PROMOTED":
      return "waitlist";
    case "PAYMENT_DUE":
    case "PAYMENT_OVERDUE":
    case "SHOP_ORDER_READY":
    case "SHOP_ORDER_CANCELLED":
    case "ONLINE_PAYMENT_RECEIVED":
      return "payments";
    default:
      return "membership";
  }
}

/**
 * The words on a lock screen. Push text is deliberately generic: no names, amounts, invoice
 * numbers, class names, measurements or anything else personal — anyone can read a lock screen.
 * Details are in the app's inbox, behind sign-in. The only free text is an announcement's title,
 * which staff write for the whole gym (and are told not to put personal data in).
 */
export function pushText(kind: NotificationKind, recipient: Recipient, gymName: string, announcementTitle?: string): { title: string; body: string } {
  const body = (() => {
    if (kind === "ANNOUNCEMENT") return announcementTitle ? `New announcement: ${truncate(announcementTitle, 80)}` : "New announcement from your gym.";
    if (recipient === "member") {
      switch (kind) {
        case "CLASS_REMINDER":
          return "Your class starts soon. Open the app for details.";
        case "WAITLIST_PROMOTED":
          return "A spot opened up and you've been booked into your class.";
        case "MEMBERSHIP_EXPIRING":
          return "Your membership ends soon. Renew to keep training.";
        case "PAYMENT_DUE":
          return "You have a payment due. Open the app for details.";
        case "PT_ASSIGNED":
          return "You have a new personal trainer. Open the app to see who.";
        case "PT_ENDED":
          return "There's a change to your personal training.";
        case "PT_SESSION_BOOKED":
          return "A personal training session was booked for you.";
        case "PT_SESSION_CANCELLED":
          return "A personal training session was cancelled.";
        case "PT_SESSION_REMINDER":
          return "Your personal training session starts soon.";
        case "PT_CREDITS_LOW":
          return "Your PT package is running low.";
        case "PT_PACKAGE_EXPIRING":
          return "Some of your PT sessions expire soon.";
        case "LIVE_CLASS_STARTING":
          return "Your online class is about to start. Tap to join.";
        case "LIVE_PT_STARTING":
          return "Your online training session is about to start. Tap to join.";
        case "SHOP_ORDER_READY":
          return "Your shop order is ready. Collect it at the front desk.";
        case "SHOP_ORDER_CANCELLED":
          return "Your shop order was cancelled. Open the app for details.";
        case "ONLINE_PAYMENT_RECEIVED":
          return "Your payment was received. Open the app for details.";
        case "FREEZE_APPROVED":
        case "FREEZE_DECLINED":
          return "There's an answer to your freeze request. Open the app for details.";
        case "REFERRAL_REWARD":
          return "A friend you invited joined. Open the app for details.";
        default:
          return "You have a new notification.";
      }
    }
    switch (kind) {
      case "MEMBERSHIP_EXPIRING":
        return "Some memberships end soon. Open GymPilot to see who.";
      case "PAYMENT_OVERDUE":
        return "There are overdue payments. Open GymPilot for details.";
      case "CLASS_FULL":
        return "A class is fully booked.";
      case "DEVICE_OFFLINE":
        return "An attendance device is offline.";
      case "DEVICE_REVIEW":
        return "An attendance device needs your confirmation.";
      case "LEAD_NEW":
        return "You have a new lead.";
      case "LEAD_FOLLOW_UP_DUE":
        return "A lead follow-up is due.";
      case "META_RECONNECT":
        return "Facebook and Instagram leads are paused. Reconnect in GymPilot.";
      case "DELETION_REQUEST":
        return "A member asked to delete their account.";
      case "ONLINE_PAYMENT_ATTENTION":
        return "There's an update on an online payment.";
      case "FREEZE_REQUEST":
        return "A member asked to freeze their plan.";
      case "EXPENSE_APPROVAL":
        return "An expense is waiting for your approval.";
      case "BILL_DUE":
        return "A bill is due soon.";
      case "BUDGET_NEAR":
        return "A spending budget is nearly used up.";
      case "PT_ASSIGNED":
        return "You have a new PT client.";
      case "PT_ENDED":
        return "A PT client was removed from your list.";
      case "PT_SESSION_BOOKED":
        return "A PT session was added to your schedule.";
      case "PT_SESSION_CANCELLED":
        return "A PT session on your schedule was cancelled.";
      case "PT_SESSION_REMINDER":
        return "You have a PT session soon.";
      case "PT_CREDITS_LOW":
        return "A client's PT package is running low.";
      case "LIVE_CLASS_STARTING":
        return "Your online class is about to start. Tap to host it.";
      case "LIVE_PT_STARTING":
        return "Your online PT session is about to start. Tap to join.";
      default:
        return "Open GymPilot for details.";
    }
  })();
  return { title: gymName, body };
}

function truncate(text: string, max: number) {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

// ── Freeze requests and referrals ──

/** Front desk added an expense over the gym's limit (owners approve it). */
export function expenseApprovalText(addedBy: string, amount: string, what: string) {
  return { title: "Expense to approve", body: `${addedBy} added ${amount} for ${what}. Approve or decline it in Expenses.` };
}

/** A repeating bill is due: 3 days before ("soon") and on the day. amount is null when it changes each time. */
export function billDueText(billName: string, amount: string | null, dueDay: string, stage: "soon" | "today") {
  const what = amount ? `${billName} (${amount})` : billName;
  return stage === "today" ? { title: "Bill due today", body: `${what} is due today.` } : { title: "Bill due soon", body: `${what} is due on ${dueDay}.` };
}

/** A category used 80% ("near") or all ("reached") of its monthly budget. */
export function budgetNearText(category: string, budget: string, percent: number, level: "near" | "reached") {
  return level === "reached"
    ? { title: "Budget used up", body: `${category} has used ${percent}% of its ${budget} budget this month.` }
    : { title: "Budget nearly used", body: `${category} has used ${percent}% of its ${budget} budget this month.` };
}

export function freezeRequestText(memberName: string, days: number, fromDay: string) {
  return { title: "Freeze request", body: `${memberName} asked to freeze for ${plural(days, "day")} from ${fromDay}.` };
}

export function freezeApprovedText(from: string, until: string, newEnd: string) {
  return { title: "Freeze approved", body: `Your plan is frozen ${from} to ${until}. It now ends on ${newEnd}.` };
}

export function freezeDeclinedText(note: string) {
  return { title: "Freeze not approved", body: `"${truncate(note, 200)}" Your plan stays active.` };
}

export function referralRewardText(friendFirstName: string, days: number) {
  return { title: "Your friend joined", body: `${friendFirstName} joined. ${plural(days, "day")} were added to your plan.` };
}

// ── Live sessions ──

export function liveClassStartingText(className: string, time: string, host: boolean) {
  return host
    ? { title: "Your online class starts soon", body: `${className} at ${time}. Open the call to host it.` }
    : { title: "Your online class starts soon", body: `${className} at ${time}. Join from the app.` };
}

export function livePtStartingText(otherPerson: string, time: string, trainer: boolean) {
  return trainer
    ? { title: "Your online PT session starts soon", body: `With ${otherPerson} at ${time}. Open the call to join.` }
    : { title: "Your online training session starts soon", body: `With ${otherPerson} at ${time}. Join from the app.` };
}

// ── Gym shop ──

export function shopOrderReadyText(number: number) {
  return { title: `Order #${number} is ready`, body: "Collect it at the front desk." };
}

export function shopOrderCancelledText(number: number, reason: string | null) {
  return { title: `Order #${number} was cancelled`, body: reason || "The gym cancelled your order." };
}

// ── Online plan payments ──

export function onlinePaymentReceivedText(planName: string, start: string) {
  return { title: "Payment received", body: `Your ${planName} plan starts ${formatStartDay(start)}.` };
}

export type OnlinePayAttention = "renewed" | "not_applied" | "paid_twice" | "late";

export function onlinePayAttentionText(reason: OnlinePayAttention, v: { member: string; plan: string; total: string }) {
  switch (reason) {
    case "renewed":
      return { title: `${v.member} renewed online`, body: `${v.plan}, ${v.total}` };
    case "not_applied":
      return { title: "Online payment not applied", body: `${v.member} paid ${v.total}. Open Online purchases to apply it.` };
    case "paid_twice":
      return { title: "Paid twice online", body: `${v.member} paid for two plans. Refund one in Razorpay if needed.` };
    case "late":
      return { title: "Late online payment", body: `${v.member}'s payment arrived after the order expired. It was applied.` };
  }
}
