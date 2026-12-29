/**
 * Marketing: leads, where they came from, and the stages they move through. See docs/MARKETING.md.
 * Stages move by staff action, except Trial visited (a check-in) and Joined (a membership sale).
 */

import type { Permission } from "./permissions";

export const LEAD_SOURCES = ["WALK_IN", "PHONE", "WEBSITE_FORM", "REFERRAL", "INSTAGRAM", "FACEBOOK", "GOOGLE", "OTHER"] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];
export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  WALK_IN: "Walk-in",
  PHONE: "Phone call",
  WEBSITE_FORM: "Website join form",
  REFERRAL: "Member referral",
  INSTAGRAM: "Instagram",
  FACEBOOK: "Facebook",
  GOOGLE: "Google",
  OTHER: "Other",
};

export const LEAD_STAGES = ["NEW", "CONTACTED", "TRIAL_BOOKED", "TRIAL_VISITED", "JOINED", "LOST"] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];
/** Stages of a lead that is still being worked on. */
export const OPEN_STAGES: readonly LeadStage[] = ["NEW", "CONTACTED", "TRIAL_BOOKED", "TRIAL_VISITED"];
export const LEAD_STAGE_LABELS: Record<LeadStage, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  TRIAL_BOOKED: "Trial booked",
  TRIAL_VISITED: "Trial visited",
  JOINED: "Joined",
  LOST: "Lost",
};

export const LOST_REASONS = ["PRICE", "TOO_FAR", "JOINED_ELSEWHERE", "NO_RESPONSE", "NOT_INTERESTED", "OTHER"] as const;
export type LostReason = (typeof LOST_REASONS)[number];
export const LOST_REASON_LABELS: Record<LostReason, string> = {
  PRICE: "Price",
  TOO_FAR: "Too far from home or work",
  JOINED_ELSEWHERE: "Joined another gym",
  NO_RESPONSE: "Stopped responding",
  NOT_INTERESTED: "Not interested any more",
  OTHER: "Other",
};

export const LEAD_GOALS = ["WEIGHT_LOSS", "MUSCLE_GAIN", "GENERAL_FITNESS", "SPORT", "OTHER"] as const;
export type LeadGoal = (typeof LEAD_GOALS)[number];
export const LEAD_GOAL_LABELS: Record<LeadGoal, string> = {
  WEIGHT_LOSS: "Weight loss",
  MUSCLE_GAIN: "Build muscle",
  GENERAL_FITNESS: "General fitness",
  SPORT: "Sport training",
  OTHER: "Other",
};

export const PREFERRED_TIMES = ["MORNING", "AFTERNOON", "EVENING"] as const;
export type PreferredTime = (typeof PREFERRED_TIMES)[number];
export const PREFERRED_TIME_LABELS: Record<PreferredTime, string> = { MORNING: "Morning", AFTERNOON: "Afternoon", EVENING: "Evening" };

export const LEAD_ACTIVITY_KINDS = [
  "CREATED",
  "NOTE",
  "CALL",
  "WHATSAPP",
  "STAGE_CHANGED",
  "ASSIGNED",
  "FOLLOW_UP_SET",
  "TRIAL_BOOKED",
  "TRIAL_VISIT",
  "TRIAL_ENDED",
  "MATCHED_MEMBER",
  "JOINED",
  "JOIN_REVERSED",
  "LOST",
  "REOPENED",
  "FORM_RESUBMITTED",
  "META_RECEIVED",
  "META_REPEAT",
  "WHATSAPP_AUTO",
  "WHATSAPP_REPLY",
  "AUTO_STOPPED",
] as const;
export type LeadActivityKind = (typeof LEAD_ACTIVITY_KINDS)[number];
export const LEAD_ACTIVITY_LABELS: Record<LeadActivityKind, string> = {
  CREATED: "Lead added",
  NOTE: "Note",
  CALL: "Call",
  WHATSAPP: "WhatsApp",
  STAGE_CHANGED: "Stage changed",
  ASSIGNED: "Assigned",
  FOLLOW_UP_SET: "Follow-up set",
  TRIAL_BOOKED: "Free trial booked",
  TRIAL_VISIT: "Trial visit",
  TRIAL_ENDED: "Trial ended",
  MATCHED_MEMBER: "Matched to member",
  JOINED: "Joined",
  JOIN_REVERSED: "Joining undone",
  LOST: "Marked as lost",
  REOPENED: "Reopened",
  FORM_RESUBMITTED: "Filled the form again",
  META_RECEIVED: "Lead ad received",
  META_REPEAT: "Enquired again via Meta ad",
  WHATSAPP_AUTO: "WhatsApp sent automatically",
  WHATSAPP_REPLY: "Replied on WhatsApp",
  AUTO_STOPPED: "Automatic messages stopped",
};

/** Free trial length a gym can choose, in days. */
export const TRIAL_DAYS = { min: 1, max: 14, default: 3 } as const;
/** The same phone on the join page within this many days adds to the open lead instead of a new one. */
export const RESUBMIT_WINDOW_DAYS = 30;

export function isOpenStage(stage: LeadStage): boolean {
  return OPEN_STAGES.includes(stage);
}

/**
 * May staff move a lead from one stage to another by hand? Joined is set only by a sale (so revenue
 * is always real) and is final; Lost needs a reason, so it goes through "mark lost".
 */
export function canStaffMoveStage(from: LeadStage, to: LeadStage): boolean {
  if (from === to) return false;
  if (to === "JOINED" || to === "LOST") return false;
  if (from === "JOINED") return false;
  return true;
}

/** The stage a lead moves to when its person checks in, or null when it shouldn't move. */
export function stageAfterTrialVisit(stage: LeadStage): LeadStage | null {
  return stage === "NEW" || stage === "CONTACTED" || stage === "TRIAL_BOOKED" ? "TRIAL_VISITED" : null;
}

const SOURCE_PARAMS: Record<string, LeadSource> = {
  instagram: "INSTAGRAM",
  ig: "INSTAGRAM",
  facebook: "FACEBOOK",
  fb: "FACEBOOK",
  google: "GOOGLE",
  website: "WEBSITE_FORM",
  web: "WEBSITE_FORM",
  site: "WEBSITE_FORM",
  referral: "REFERRAL",
};

/** The source named by a join link's `?src=` (e.g. the gym's Instagram bio link uses `?src=ig`). */
export function sourceFromParam(src: string | undefined | null): LeadSource | null {
  if (!src) return null;
  return SOURCE_PARAMS[src.trim().toLowerCase()] ?? null;
}

/** Whole-percent share of `part` in `whole` (0 when there is nothing to convert). */
export function conversionRate(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

/** Inbox text for staff (names stay inside the app; the push text is generic). */
export function leadNewText(name: string, source: LeadSource): { title: string; body: string } {
  return { title: "New lead", body: `${name} · ${LEAD_SOURCE_LABELS[source]}` };
}

export function leadFollowUpText(name: string, note: string): { title: string; body: string } {
  return { title: "Follow-up due", body: `${name}: ${note}` };
}

/**
 * The "Add enquiry" shortcut in the top bar (it opens the Add lead form): for staff who can add
 * leads, when the gym's plan has Marketing and the gym can be changed (not read-only, not a
 * support session).
 */
export function showAddEnquiry(permissions: ReadonlySet<Permission>, gym: { marketing: boolean; writable: boolean }): boolean {
  return permissions.has("leads.manage") && gym.marketing && gym.writable;
}
