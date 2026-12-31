import { dayBounds, type DateString } from "./dates";
import { isAuthError } from "./meta";

/**
 * WhatsApp automatic messages (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md):
 * the kinds, their wording rules, timing and how Meta's errors are treated. The seven lead kinds are
 * lead follow-ups part 2 (docs/superpowers/specs/2026-12-29-lead-follow-ups-part-2-design.md).
 */

export const WA_MEMBER_KINDS = ["WELCOME", "EXPIRING", "EXPIRED", "PAYMENT", "APP_INVITE"] as const;
export const WA_ENQUIRY_KINDS = ["LEAD_FIRST", "LEAD_REMINDER_1", "LEAD_REMINDER_2"] as const;
export const WA_TRIAL_KINDS = ["TRIAL_BOOKED", "TRIAL_TOMORROW", "TRIAL_AFTER", "TRIAL_MISSED"] as const;
export const WA_LEAD_KINDS = [...WA_ENQUIRY_KINDS, ...WA_TRIAL_KINDS] as const;
export const WA_KINDS = [...WA_MEMBER_KINDS, ...WA_LEAD_KINDS] as const;
export type WaKind = (typeof WA_KINDS)[number];
export type WaLeadKind = (typeof WA_LEAD_KINDS)[number];
export type WaEnquiryKind = (typeof WA_ENQUIRY_KINDS)[number];
export type WaTrialKind = (typeof WA_TRIAL_KINDS)[number];

export function isLeadKind(kind: WaKind): kind is WaLeadKind {
  return (WA_LEAD_KINDS as readonly string[]).includes(kind);
}
export function isEnquiryKind(kind: WaKind): kind is WaEnquiryKind {
  return (WA_ENQUIRY_KINDS as readonly string[]).includes(kind);
}

export const WA_KIND_LABEL: Record<WaKind, string> = {
  WELCOME: "Welcome",
  EXPIRING: "Membership expiring",
  EXPIRED: "Membership expired",
  PAYMENT: "Payment received",
  APP_INVITE: "App invite",
  LEAD_FIRST: "First reply",
  LEAD_REMINDER_1: "Reminder 1",
  LEAD_REMINDER_2: "Reminder 2",
  TRIAL_BOOKED: "Trial booked",
  TRIAL_TOMORROW: "Trial is tomorrow",
  TRIAL_AFTER: "After the trial",
  TRIAL_MISSED: "Missed the trial",
};

/** How each message is submitted to Meta: confirmations as UTILITY, anything that sells as MARKETING. */
export const WA_CATEGORY: Record<WaKind, "UTILITY" | "MARKETING"> = {
  WELCOME: "UTILITY",
  EXPIRING: "UTILITY",
  EXPIRED: "UTILITY",
  PAYMENT: "UTILITY",
  APP_INVITE: "UTILITY",
  LEAD_FIRST: "MARKETING",
  LEAD_REMINDER_1: "MARKETING",
  LEAD_REMINDER_2: "MARKETING",
  TRIAL_BOOKED: "UTILITY",
  TRIAL_TOMORROW: "UTILITY",
  TRIAL_AFTER: "MARKETING",
  TRIAL_MISSED: "MARKETING",
};

/** When each lead message goes, as the WhatsApp page says it. */
export const WA_TIMING: Record<WaLeadKind, string> = {
  LEAD_FIRST: "Right away when a lead is added. After 9 pm it waits until 8 am.",
  LEAD_REMINDER_1: "Next day, 10 AM, if nothing has happened.",
  LEAD_REMINDER_2: "Day 3, 10 AM. The last message before the call task.",
  TRIAL_BOOKED: "Right away when a trial is booked.",
  TRIAL_TOMORROW: "The evening before, 6 PM.",
  TRIAL_AFTER: "2 hours after their first trial check-in.",
  TRIAL_MISSED: "The day after the trial ends with no visit, 10 AM.",
};

/** The details each message may use, in the order Meta receives them. */
export const WA_PLACEHOLDERS: Record<WaKind, readonly string[]> = {
  WELCOME: ["name", "gym"],
  EXPIRING: ["name", "gym", "plan", "end_date"],
  EXPIRED: ["name", "gym", "plan", "end_date"],
  PAYMENT: ["name", "gym", "amount", "paid_on"],
  APP_INVITE: ["name", "gym", "link"],
  LEAD_FIRST: ["name", "gym"],
  LEAD_REMINDER_1: ["name", "gym"],
  LEAD_REMINDER_2: ["name", "gym"],
  TRIAL_BOOKED: ["name", "gym", "date"],
  TRIAL_TOMORROW: ["name", "gym"],
  TRIAL_AFTER: ["name", "gym"],
  TRIAL_MISSED: ["name", "gym"],
};

export const WA_DEFAULT_BODY: Record<WaKind, string> = {
  WELCOME: "Hi {name}, welcome to {gym}! We're glad to have you. See you at the gym!",
  EXPIRING: "Hi {name}, your {plan} membership at {gym} ends on {end_date}. Please renew at the front desk to keep training without a break.",
  EXPIRED: "Hi {name}, your {plan} membership at {gym} ended on {end_date}. We'd love to see you back, renew at the front desk anytime.",
  PAYMENT: "Hi {name}, thank you for your payment. We received {amount} at {gym} on {paid_on}. Please keep this message as your receipt.",
  APP_INVITE: "Hi {name}, {gym} has invited you to the GymPilot member app: your membership card, class bookings and workouts in one place. Set up your account with this link: {link} The link works for 7 days.",
  LEAD_FIRST: "Hi {name}, thanks for asking about {gym}! Your first workout here is free. Reply to this message and we will help you pick a day.",
  LEAD_REMINDER_1: "Hi {name}, still thinking about joining {gym}? Reply here with a day that suits you for your free trial.",
  LEAD_REMINDER_2: "Hi {name}, your free trial at {gym} is still waiting. Reply YES and our team will call you.",
  TRIAL_BOOKED: "Hi {name}, your free trial at {gym} starts on {date}. Bring sports shoes, a towel and water. See you soon!",
  TRIAL_TOMORROW: "Hi {name}, your free trial at {gym} is tomorrow. Just tell the front desk your name when you arrive.",
  TRIAL_AFTER: "Thanks for training with us today, {name}! Want to keep going at {gym}? Reply here and we will share the plans.",
  TRIAL_MISSED: "We missed you at {gym}, {name}. No problem! Reply here and we will book a new day for your free trial.",
};

/** Sample values for previews and for Meta's template review. */
export const WA_SAMPLE_VALUES: Record<string, string> = {
  name: "Priya",
  gym: "RunAndFit Gym",
  plan: "Monthly",
  end_date: "10 Jan 2027",
  amount: "₹3,000.00",
  paid_on: "5 Jan 2027",
  date: "Wed 31 Dec",
  link: "https://gympilot.aatralx.com/app/invite/Ab12Cd34",
};

export const WA_BODY_MIN = 10;
export const WA_BODY_MAX = 1024;
export const WA_DAYS_BEFORE = { min: 1, max: 14, default: 3 } as const;

const OFFER_WORDS = /\b(offer|offers|discount|discounts|free|sale|cashback)\b|%/i;
const PLACEHOLDER = /\{([a-z_]+)\}/g;

export function templateName(kind: WaKind, version: number): string {
  return `gp_${kind.toLowerCase()}_${version}`;
}

/** The owner's `{name}` becomes Meta's named parameter `{{name}}`. */
export function toMetaBody(body: string): string {
  return body.replace(PLACEHOLDER, "{{$1}}");
}

/** Meta's `{{name}}` form back to GymPilot's `{name}`; null when Meta returned no body. */
export function fromMetaBody(body: string | null): string | null {
  return body == null ? null : body.replace(/\{\{([a-z_]+)\}\}/g, "{$1}");
}

export function checkBody(kind: WaKind, body: string): { errors: string[]; offerWarning: boolean } {
  const errors: string[] = [];
  const text = body.trim();
  if (text.length < WA_BODY_MIN) errors.push(`Write at least ${WA_BODY_MIN} characters.`);
  if (text.length > WA_BODY_MAX) errors.push(`Keep it under ${WA_BODY_MAX} characters.`);
  const allowed = new Set(WA_PLACEHOLDERS[kind]);
  const unknown = [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]).filter((name) => !allowed.has(name)))];
  if (unknown.length) errors.push(`This message can't use ${unknown.map((n) => `{${n}}`).join(", ")}.`);
  if (/[{}]/.test(text.replace(PLACEHOLDER, ""))) errors.push("Use the detail buttons for { } placeholders.");
  if (/^\{[a-z_]+\}/.test(text)) errors.push("Start with a word, not a detail like {name}.");
  if (/\{[a-z_]+\}[.!?]*$/.test(text)) errors.push("End with a word, not a detail like {name}.");
  // Meta refuses wording with too many details for its length ("Parameters words ratio exceeds limit").
  const details = [...text.matchAll(PLACEHOLDER)].length;
  const words = text.replace(PLACEHOLDER, " ").split(/\s+/).filter((x) => /\w/.test(x)).length;
  if (details > 0 && words <= details * 2) errors.push("Add more words: Meta refuses short messages with many details.");
  return { errors, offerWarning: OFFER_WORDS.test(text) };
}

/** Meta's named parameters for one message: every placeholder of the kind, `-` when empty. */
export function fillParams(kind: WaKind, values: Partial<Record<string, string>>): { name: string; value: string }[] {
  return WA_PLACEHOLDERS[kind].map((name) => ({ name, value: clean(values[name], name === "link" ? 300 : 60) }));
}

/** The app invite link opens an account: staff see the message without it. */
export function hideInviteLink<T extends Partial<Record<string, string>>>(values: T): T {
  return values.link === undefined ? values : { ...values, link: "(invite link)" };
}

/** The wording with the details filled in (previews and the member's message history). */
export function renderBody(body: string, values: Partial<Record<string, string>>): string {
  return body.replace(PLACEHOLDER, (_, name: string) => clean(values[name], name === "link" ? 300 : 60));
}

function clean(value: string | undefined, max: number): string {
  const v = (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  return v || "-";
}

/** Reminders go out 09:00–20:00 gym time; welcome, payment and every lead message 08:00–21:00. */
export function inQuietHours(kind: WaKind, localHour: number): boolean {
  const [from, to] = kind === "EXPIRING" || kind === "EXPIRED" ? [9, 20] : [8, 21];
  return localHour < from || localHour >= to;
}

/** After this, a message still waiting is dropped (a late "welcome" is pointless). */
export function notAfterFor(kind: WaKind, createdAt: Date, endDate: DateString | null, timeZone: string): Date {
  if (kind === "EXPIRING" && endDate) return new Date(dayBounds(endDate, timeZone).end.getTime() - 1);
  const hours = kind === "EXPIRED" ? 72 : 48;
  return new Date(createdAt.getTime() + hours * 3_600_000);
}

const RETRY_MINUTES = [1, 5, 30, 120, 360];

export function waRetryAt(attempts: number, now: Date): Date {
  const minutes = RETRY_MINUTES[Math.min(attempts, RETRY_MINUTES.length - 1)];
  return new Date(now.getTime() + minutes * 60_000);
}

export type WaErrorClass = "payment" | "auth" | "rate" | "permanent" | "template" | "retry";

const RATE = new Set([4, 80007, 130429, 131056]);
const PERMANENT = new Set([100, 131008, 131009, 131021, 131026]);

/** How a failed send is treated, from Meta's error code (null: no answer). */
export function classifyWaError(code: number | null): WaErrorClass {
  if (code === null) return "retry";
  if (code === 131042) return "payment";
  if (isAuthError(code)) return "auth";
  if (RATE.has(code)) return "rate";
  if (PERMANENT.has(code)) return "permanent";
  if (code >= 132000 && code <= 132069) return "template";
  return "retry";
}

const ERROR_TEXT: Record<number, string> = {
  131026: "The number isn't on WhatsApp, or can't receive messages right now.",
  131042: "No payment method in Meta's WhatsApp Manager.",
  131021: "The client's number is the gym's own WhatsApp number.",
  131047: "WhatsApp only allows this within 24 hours of the client's last message.",
};

const REASON_TEXT: Record<string, string> = {
  unknown_result: "GymPilot couldn't tell whether Meta received it, so it wasn't sent again.",
  internal: "GymPilot couldn't prepare this message.",
  template: "Meta paused or removed this message's wording.",
  opted_out: "The client replied STOP.",
  no_consent: "The client hasn't agreed to WhatsApp messages.",
  no_phone: "The client has no valid phone number.",
  switched_off: "This message was switched off.",
  no_wording: "Meta hasn't approved this message's wording.",
  not_connected: "WhatsApp isn't connected.",
  disconnected: "WhatsApp was disconnected.",
  reconnected: "WhatsApp was connected to a different account.",
  renewed: "The membership was renewed.",
  refunded: "The payment was refunded.",
  voided: "The invoice was voided.",
  cancelled: "The membership was cancelled.",
  member_removed: "The member was removed.",
  trial_visitor: "Trial visitors don't get this message.",
  too_late: "It couldn't go out in time, so it was dropped.",
  replaced: "A newer app invite replaced it.",
  upgraded: "The membership was upgraded.",
  transferred: "The membership was transferred to someone else.",
};

/** Plain words for why a message failed, was cancelled or was dropped (null while it's on its way or delivered). */
export function waMessageReason(status: string, reason: string | null, errorCode: number | null): string | null {
  if (status !== "FAILED" && status !== "CANCELLED" && status !== "EXPIRED") return null;
  if (status === "FAILED" && errorCode !== null && ERROR_TEXT[errorCode]) return ERROR_TEXT[errorCode];
  if (reason && REASON_TEXT[reason]) return REASON_TEXT[reason];
  if (status === "FAILED" && errorCode !== null) {
    return reason === "rate" || reason === "retry" ? `Meta didn't accept it after several tries (error ${errorCode}).` : `Meta refused it (error ${errorCode}).`;
  }
  return null;
}

/** A reply that is exactly STOP, UNSUBSCRIBE or STOP ALL. */
export function isStopWord(text: string): boolean {
  return /^(stop|unsubscribe|stop all)$/i.test(text.trim().replace(/\s+/g, " "));
}

export const WA_ATTENTION_TEXT = {
  payment: { title: "WhatsApp messages are paused", body: "Add a payment method in Meta's WhatsApp Manager, then they resume." },
  reconnect: { title: "WhatsApp needs reconnecting", body: "Reconnect in Marketing → WhatsApp." },
  rejected: { title: "Meta rejected a WhatsApp message", body: "Open Marketing → WhatsApp to see why." },
  paused: { title: "Meta stopped a WhatsApp message", body: "Meta paused or removed its wording, so it isn't being sent. Change the wording in Marketing → WhatsApp." },
} as const;
