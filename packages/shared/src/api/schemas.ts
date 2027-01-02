import { z } from "zod";
import { changePasswordSchema } from "../validation/auth";
import { BANNER_ACTIONS, BANNER_KINDS, BANNER_THEMES } from "../domain/banners";
import { CALL_OUTCOMES } from "../domain/follow-ups";
import { DUES_VIEWS } from "../domain/dues";
import { DOOR_RESULTS } from "../domain/door-log";
import { COUNTS_AS, EXPENSE_METHODS, EXPENSE_STATUSES, isMonthString } from "../domain/expenses";
import { DAY_TYPES, DIET_CATEGORIES, DIET_GOALS, FOOD_TYPES, MEAL_LOG_STATUSES } from "../domain/diet";
import { UPGRADE_CREDITS } from "../domain/plan-change";
import { EXTRA_UNITS, OFFER_AUDIENCES } from "../domain/offers";
import { GENDERS } from "../domain/gender";
import { LEAD_STAGES } from "../domain/marketing";
import { PURCHASE_STATUSES } from "../domain/online-pay";
import { SHOP_CATEGORIES, SHOP_ORDER_STATUSES } from "../domain/shop";
import { STUDIO_GROUPS, STUDIO_SETS } from "../domain/studio";

/**
 * Request and response shapes of the mobile API (/api/mobile/v1). Shared by the server (which
 * validates requests and filters responses through them) and the mobile app (which validates
 * responses). Responses are z.object()s, so unknown fields are stripped before anything leaves
 * the server.
 */

const isoDateTime = z.string().datetime({ offset: true });

// ─────────────────────────────── Errors ───────────────────────────────

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    fieldErrors: z.record(z.string(), z.array(z.string())).optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof apiErrorSchema>;

export const okSchema = z.object({ ok: z.literal(true) });

// ─────────────────────────────── Auth ───────────────────────────────

export const devicePlatformSchema = z.enum(["ios", "android", "web"]);

export const deviceInfoSchema = z.object({
  name: z.string().trim().min(1).max(100),
  platform: devicePlatformSchema,
  appVersion: z.string().trim().max(40).optional(),
});

/** An email address or a phone number; the server works out which. */
export const identifierSchema = z.string().trim().min(3, "Enter your email or phone number").max(254);

export const loginRequestSchema = z.object({
  identifier: identifierSchema,
  password: z.string().min(1, "Enter your password").max(128),
  device: deviceInfoSchema,
});

export const otpRequestSchema = z.object({ identifier: identifierSchema });

export const otpVerifySchema = z.object({
  identifier: identifierSchema,
  code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code"),
  device: deviceInfoSchema,
});

/** An emailed/SMS link token (43 chars) or a front-desk code (8 chars, any case, dashes ignored). */
export const inviteTokenSchema = z.string().trim().min(8).max(100);

export const inviteLookupRequestSchema = z.object({ token: inviteTokenSchema });

export const inviteRedeemRequestSchema = z.object({
  token: inviteTokenSchema,
  /** For a new account: the name to use. Ignored when linking an existing account. */
  name: z.string().trim().min(2).max(80).optional(),
  /** New account: the password to set. Existing account: its current password. */
  password: z.string().min(1).max(128),
  /** Front-desk code invites for a new account: the 6-digit code sent to the invited email/phone. */
  verificationCode: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code").optional(),
  device: deviceInfoSchema,
});

export const inviteSendCodeRequestSchema = z.object({ token: inviteTokenSchema });
export const inviteSendCodeResponseSchema = z.object({ sent: z.literal(true), destination: z.string() });

export const refreshRequestSchema = z.object({
  refreshToken: z.string().min(20).max(200),
  /** Re-scope the new access token to this gym (membership is checked again). */
  gymSlug: z.string().max(48).optional(),
});

export const selectGymRequestSchema = z.object({ gymSlug: z.string().min(3).max(48) });

export const changePasswordRequestSchema = changePasswordSchema;

export const gymRoleSchema = z.enum(["OWNER", "MANAGER", "FRONT_DESK", "TRAINER", "MEMBER"]);
export type GymRole = z.infer<typeof gymRoleSchema>;

/** Logo as a short-lived signed path ("/api/mobile/v1/files/…"); prefix it with the API host. */
const logoUrlSchema = z.string().nullable();

export const gymSummarySchema = z.object({
  slug: z.string(),
  name: z.string(),
  brandColor: z.string(),
  logoUrl: logoUrlSchema,
  role: gymRoleSchema,
  /** Whether the gym's plan allows this kind of user in the app. */
  appAccess: z.object({ allowed: z.boolean(), reason: z.enum(["feature_not_in_plan"]).nullable() }),
});

export const tokenPairSchema = z.object({
  accessToken: z.string(),
  accessTokenExpiresAt: isoDateTime,
  refreshToken: z.string(),
  refreshTokenExpiresAt: isoDateTime,
  sessionId: z.string(),
});

export const loginResponseSchema = tokenPairSchema.extend({
  user: z.object({ id: z.string(), name: z.string() }),
  gyms: z.array(gymSummarySchema),
});

export const accessStateSchema = z.object({
  writable: z.boolean(),
  reason: z.string().nullable(),
  isTrial: z.boolean(),
  endsAt: isoDateTime.nullable(),
});

export const currentGymSchema = z.object({
  slug: z.string(),
  name: z.string(),
  brandColor: z.string(),
  logoUrl: logoUrlSchema,
  timezone: z.string(),
  currency: z.string(),
  role: gymRoleSchema,
  /** Staff permissions (empty for members). The server re-checks every one. */
  permissions: z.array(z.string()),
  access: accessStateSchema,
  /** Online classes and PT sessions can be booked (the plan includes them and the server is set up). Absent from older servers. */
  liveSessions: z.boolean().optional(),
  /** Gym shop: in the plan (members: and at least one product on show). Absent from older servers. */
  shop: z.boolean().optional(),
  /** Members: GymPilot Studio is on at this gym and has clips. Absent from older servers. */
  studio: z.boolean().optional(),
  /** Members: the plan has the shop, so "My orders" stays reachable even with nothing on show. */
  shopOrders: z.boolean().optional(),
  /** Staff: lead follow-ups (the plan has Marketing and the role works leads). Absent from older servers. */
  followUps: z.boolean().optional(),
  /** Members: the gym's front desk phone and address, for "Renew" on the home screen. Absent from older servers. */
  phone: z.string().nullable().optional(),
  address: z.string().nullable().optional(),
});

export const selectGymResponseSchema = z.object({
  accessToken: z.string(),
  accessTokenExpiresAt: isoDateTime,
  gym: currentGymSchema,
});

export const refreshResponseSchema = tokenPairSchema.extend({
  gym: currentGymSchema.nullable(),
  /**
   * Set when gymSlug was given but that gym can't be used any more (removed, plan changed).
   * The refresh itself still succeeded — keep the new refresh token and show the gym picker.
   */
  gymError: z.object({ code: z.string(), message: z.string() }).nullable(),
});

export const otpRequestResponseSchema = z.object({ sent: z.literal(true) });

export const inviteLookupResponseSchema = z.object({
  state: z.enum(["valid", "expired", "used", "revoked"]),
  gym: z.object({ name: z.string(), brandColor: z.string() }),
  firstName: z.string(),
  /** An account already exists for the invited email/phone: sign in with its password to link it. */
  hasAccount: z.boolean(),
  /** Masked destination, e.g. "a•••@example.com" or "•••• 4321". */
  destination: z.string(),
  /**
   * A front-desk code creating a new account must be confirmed with a code sent to that
   * email/phone first (POST /auth/invite/send-code), so nobody can claim someone else's address.
   */
  needsVerification: z.boolean(),
});

// ─────────────────────────────── Me ───────────────────────────────

export const meResponseSchema = z.object({
  user: z.object({ id: z.string(), name: z.string(), email: z.string().nullable(), phone: z.string().nullable() }),
  gyms: z.array(gymSummarySchema),
});

export const deviceSchema = z.object({
  id: z.string(),
  name: z.string(),
  platform: z.string(),
  appVersion: z.string().nullable(),
  createdAt: isoDateTime,
  lastSeenAt: isoDateTime,
  current: z.boolean(),
});
export const devicesResponseSchema = z.object({ devices: z.array(deviceSchema) });
export const deviceIdParamsSchema = z.object({ deviceId: z.string().min(1).max(64) });

// ─────────────────────────────── Staff ───────────────────────────────

export const memberIdParamsSchema = z.object({ memberId: z.string().min(1).max(64) });

export const createMemberInviteRequestSchema = z.object({ channel: z.enum(["EMAIL", "SMS", "CODE"]) });

export const createMemberInviteResponseSchema = z.object({
  inviteId: z.string(),
  channel: z.enum(["EMAIL", "SMS", "CODE", "WHATSAPP", "WHATSAPP_AUTO"]),
  expiresAt: isoDateTime,
  /** Front-desk code to read out or show — returned only for CODE invites, only this once. */
  code: z.string().nullable(),
  /** Masked email/phone the link was sent to (EMAIL/SMS), or is for (WHATSAPP). */
  sentTo: z.string().nullable(),
  /** WHATSAPP only: a wa.me link that opens WhatsApp with the invite typed in, for staff to send. */
  whatsappUrl: z.string().nullable().optional(),
});

// ─────────────────────────────── Pagination ───────────────────────────────

/** Cursor pagination for every list endpoint. */
export const pageQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export function pageOf<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}

// ─────────────────────────────── Member app ───────────────────────────────

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const membershipViewSchema = z.object({
  id: z.string(),
  planName: z.string(),
  planType: z.enum(["MONTHLY", "QUARTERLY", "YEARLY", "CLASS_PACK"]),
  state: z.enum(["upcoming", "active", "frozen", "expired", "cancelled"]),
  startDate: dateOnly,
  endDate: dateOnly,
  daysRemaining: z.number().int(),
  classCreditsRemaining: z.number().int().nullable(),
  /** Extra days on top of the plan (an offer, or extended). */
  bonusDays: z.number().int().default(0),
  frozen: z.object({ from: dateOnly, to: dateOnly }).nullable(),
  cancelledAt: isoDateTime.nullable(),
});

export const genderSchema = z.enum(GENDERS);
/** Who the member is: name, number, profile photo (signed, 5-minute link) and gender (for the default avatar). */
export const memberSummarySchema = z.object({ name: z.string(), memberNumber: z.string(), photoUrl: z.string().nullable(), gender: genderSchema.nullable() });
export const memberPhotoResponseSchema = z.object({ photoUrl: z.string() });
export const memberGenderSchema = z.object({ gender: genderSchema.nullable() });

export const memberCardResponseSchema = z.object({
  member: memberSummarySchema,
  membership: membershipViewSchema.nullable(),
});

export const memberMembershipResponseSchema = z.object({
  member: memberSummarySchema,
  current: membershipViewSchema.nullable(),
  upcoming: z.array(membershipViewSchema),
  past: z.array(membershipViewSchema),
  renewal: z.object({ daysLeft: z.number().int(), message: z.string() }).nullable(),
  rules: z.object({ bookingDaysAhead: z.number().int(), cancelHoursBefore: z.number().int() }),
});

export const classesQuerySchema = z.object({ from: dateOnly.optional(), to: dateOnly.optional() });

/** How a class or PT session is delivered (docs/LIVE_SESSIONS.md). */
export const deliveryModeSchema = z.enum(["IN_PERSON", "ONLINE", "HYBRID"]);

export const memberClassSchema = z.object({
  id: z.string(),
  startsAt: isoDateTime,
  endsAt: isoDateTime,
  status: z.enum(["SCHEDULED", "CANCELLED", "COMPLETED"]),
  className: z.string(),
  classColor: z.string(),
  description: z.string().nullable(),
  room: z.string(),
  location: z.string(),
  trainer: z.string(),
  capacity: z.number().int(),
  booked: z.number().int(),
  waitlisted: z.number().int(),
  deliveryMode: deliveryModeSchema,
  spotsLeft: z.number().int(),
  my: z.object({ bookingId: z.string(), status: z.enum(["BOOKED", "WAITLISTED", "ATTENDED", "NO_SHOW"]), waitlistPosition: z.number().int().nullable() }).nullable(),
  canBook: z.boolean(),
  canCancel: z.boolean(),
  /** After this moment a booked spot can't be cancelled in the app. */
  cancelDeadline: isoDateTime,
});

export const memberClassesResponseSchema = z.object({
  from: dateOnly,
  to: dateOnly,
  classes: z.array(memberClassSchema),
  rules: z.object({ bookingDaysAhead: z.number().int(), cancelHoursBefore: z.number().int() }),
});

export const sessionIdParamsSchema = z.object({ sessionId: z.string().min(1).max(64) });
export const bookingIdParamsSchema = z.object({ bookingId: z.string().min(1).max(64) });
export const invoiceIdParamsSchema = z.object({ invoiceId: z.string().min(1).max(64) });

export const memberBookResponseSchema = z.object({ bookingId: z.string(), status: z.enum(["BOOKED", "WAITLISTED"]), waitlistPosition: z.number().int().nullable() });
export const memberCancelResponseSchema = z.object({ ok: z.literal(true), creditReturned: z.boolean() });

export const attendanceItemSchema = z.object({
  id: z.string(),
  checkedInAt: isoDateTime,
  location: z.string(),
  allowed: z.boolean(),
  reason: z.string().nullable(),
});

export const paymentItemSchema = z.object({
  id: z.string(),
  receivedAt: isoDateTime,
  amountMinor: z.number().int(),
  refundedMinor: z.number().int(),
  currency: z.string(),
  method: z.enum(["CASH", "CARD", "TRANSFER", "ONLINE"]),
  status: z.enum(["COMPLETED", "PARTIALLY_REFUNDED", "REFUNDED", "VOID"]),
  invoice: z.object({ id: z.string(), number: z.string() }).nullable(),
});

export const invoiceItemSchema = z.object({
  id: z.string(),
  number: z.string(),
  description: z.string().nullable(),
  issuedAt: isoDateTime,
  dueDate: dateOnly,
  currency: z.string(),
  totalMinor: z.number().int(),
  amountPaidMinor: z.number().int(),
  status: z.enum(["OPEN", "PAID", "VOID", "OVERDUE"]),
});

export const invoiceDetailSchema = invoiceItemSchema.extend({
  subtotalMinor: z.number().int(),
  taxMinor: z.number().int(),
  gym: z.object({ name: z.string(), address: z.string().nullable(), email: z.string().nullable(), phone: z.string().nullable() }),
  payments: z.array(paymentItemSchema.omit({ invoice: true })),
});

export const attendancePageSchema = pageOf(attendanceItemSchema);
export const paymentsPageSchema = pageOf(paymentItemSchema);
export const invoicesPageSchema = pageOf(invoiceItemSchema);

// ─────────────────────────────── Staff app ───────────────────────────────

// ── Lead follow-ups (staff) ──

export const followUpsQuerySchema = z.object({
  scope: z.enum(["mine", "everyone"]).optional(),
  day: z.enum(["overdue", "today", "tomorrow"]).optional(),
});
export const leadIdParamsSchema = z.object({ leadId: z.string().min(1).max(64) });
const callOutcomeEnum = z.enum(CALL_OUTCOMES);
const followUpLeadSchema = z.object({
  id: z.string(),
  name: z.string(),
  firstName: z.string(),
  phone: z.string(),
  stage: z.enum(LEAD_STAGES),
  /** The source's label ("Walk-in", "Instagram"). */
  source: z.string(),
  dueAt: isoDateTime,
  /** A follow-up date was set; otherwise a New lead, due from when it came in. */
  dated: z.boolean(),
  note: z.string(),
  unassigned: z.boolean(),
  /** Staff contact only; automatic messages aren't counted (since follow-ups part 2). */
  lastContact: z.object({ kind: z.enum(["CALL", "WHATSAPP", "NOTE"]), at: isoDateTime, outcome: callOutcomeEnum.nullable() }).nullable(),
  /**
   * Follow-ups part 2 (absent from older servers): the latest automatic WhatsApp sent to the lead. kind is a
   * WhatsApp message kind (LEAD_FIRST, TRIAL_AFTER…); step and of ("2 of 3") are set for enquiry messages only.
   */
  autoWhatsApp: z.object({ at: isoDateTime, kind: z.string(), step: z.number().int().nullable(), of: z.number().int().nullable() }).nullable().optional(),
  /** They replied on WhatsApp since staff last saved an outcome. */
  repliedAt: isoDateTime.nullable().optional(),
  /** Staff can read replies in the gym's WhatsApp Business app (coexistence). */
  canReadReplies: z.boolean().optional(),
  /** A member gave them a guest pass (absent from older servers). */
  guestOf: z.object({ memberName: z.string(), memberNumber: z.string(), visitDate: dateOnly, sentAt: isoDateTime }).nullable().optional(),
});
const nextStepSchema = z
  .discriminatedUnion("kind", [z.object({ kind: z.literal("followUp"), at: isoDateTime }), z.object({ kind: z.literal("trial"), date: dateOnly }), z.object({ kind: z.literal("lost") })])
  .nullable();
export const staffFollowUpsResponseSchema = z.object({
  scope: z.enum(["mine", "everyone"]),
  day: z.enum(["overdue", "today", "tomorrow"]),
  today: dateOnly,
  counts: z.object({ overdue: z.number().int(), today: z.number().int(), tomorrow: z.number().int() }),
  progress: z.object({ done: z.number().int(), total: z.number().int() }),
  /** The day's leads, due first (at most 200; the counts are exact). */
  leads: z.array(followUpLeadSchema),
  /** Today only: leads with an outcome saved today that aren't due again today. */
  doneToday: z.array(z.object({ id: z.string(), name: z.string(), outcome: callOutcomeEnum, at: isoDateTime, next: nextStepSchema })),
});
/** Add enquiry: the lead, and whether it was an open enquiry already (the same number again). */
export const staffLeadCreatedSchema = z.object({ leadId: z.string(), existing: z.boolean() });

export const callOutcomeResponseSchema = z.object({ outcome: callOutcomeEnum, nextFollowUpAt: isoDateTime.nullable(), trialStartDate: dateOnly.nullable(), lost: z.boolean() });
export const leadWhatsappResponseSchema = z.object({ waUrl: z.string().nullable() });
export const followUpSummarySchema = z.object({
  scope: z.enum(["mine", "everyone"]),
  /** Open leads due by the end of today (overdue included). */
  toCall: z.number().int(),
  overdue: z.number().int(),
  done: z.number().int(),
  total: z.number().int(),
  /** firstName, stage and dated let the app ask "How did the call go?" after a call from the card (absent from older servers). */
  next: z.object({ id: z.string(), name: z.string(), firstName: z.string().optional(), stage: z.enum(LEAD_STAGES).optional(), dated: z.boolean().optional(), phone: z.string(), dueAt: isoDateTime }).nullable(),
  /** Gym-wide automatic WhatsApp to leads today, and leads who replied today (follow-ups part 2; absent from older servers). */
  autoWhatsApp: z.object({ sentToday: z.number().int(), repliedToday: z.number().int() }).optional(),
});

export const staffDashboardResponseSchema = z.object({
  today: dateOnly,
  checkInsToday: z.number().int(),
  activeMembers: z.number().int(),
  newThisMonth: z.number().int(),
  currency: z.string(),
  /** Null when your role can't see money (front desk, trainers). */
  revenue: z.object({ todayMinor: z.number().int(), monthMinor: z.number().int() }).nullable(),
  expiring: z.array(z.object({ memberId: z.string(), name: z.string(), plan: z.string(), endDate: dateOnly })),
  overdue: z.object({ count: z.number().int(), totalMinor: z.number().int() }).nullable(),
  /** Lead follow-ups for the Dashboard card: null when not available, absent from older servers. */
  followUps: followUpSummarySchema.nullable().optional(),
  /** Today's latest arrivals (one per member, newest first) for staff who check members in; null otherwise, absent from older servers. */
  atTheDoor: z
    .array(z.object({ memberId: z.string(), name: z.string(), at: isoDateTime, note: z.object({ text: z.string(), tone: z.enum(["warn", "muted"]) }) }))
    .nullable()
    .optional(),
  todaysClasses: z.array(
    z.object({
      id: z.string(),
      startsAt: isoDateTime,
      className: z.string(),
      classColor: z.string(),
      trainer: z.string(),
      room: z.string(),
      capacity: z.number().int(),
      booked: z.number().int(),
      waitlisted: z.number().int(),
      status: z.string(),
    })
  ),
});

export const memberStatusSchema = z.enum(["active", "frozen", "expired", "none"]);

/** The Members list filters: a member's status, or "ending" (active, plan ends within 7 days, nothing after it). */
export const memberListFilterSchema = z.enum(["active", "frozen", "expired", "none", "ending"]);

export const staffMembersQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: memberListFilterSchema.optional(),
  cursor: z.string().regex(/^[1-9]\d{0,4}$/).optional(),
});

export const staffMemberRowSchema = z.object({
  id: z.string(),
  memberNumber: z.string(),
  name: z.string(),
  phone: z.string().nullable(),
  status: memberStatusSchema,
  planName: z.string().nullable(),
  endDate: dateOnly.nullable(),
  lastVisit: isoDateTime.nullable(),
});

export const staffMembersResponseSchema = z.object({ items: z.array(staffMemberRowSchema), nextCursor: z.string().nullable(), total: z.number().int() });

export const staffMemberProfileSchema = z.object({
  member: z.object({
    id: z.string(),
    memberNumber: z.string(),
    name: z.string(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    address: z.string().nullable(),
    emergencyContact: z.object({ name: z.string(), phone: z.string().nullable(), relation: z.string().nullable() }).nullable(),
    joinedAt: isoDateTime,
  }),
  status: memberStatusSchema,
  memberships: z.array(
    z.object({
      id: z.string(),
      planName: z.string(),
      state: z.string(),
      startDate: dateOnly,
      endDate: dateOnly,
      classCreditsRemaining: z.number().int().nullable(),
      /** Ended early because it was upgraded or its days were given to someone else. */
      endReason: z.enum(["UPGRADED", "TRANSFERRED"]).nullable(),
      /** The caller may open Upgrade / Transfer for it now (the page says why if it's blocked). */
      canUpgrade: z.boolean(),
      canTransfer: z.boolean(),
      /** Extra days on top of the plan, and whether the caller may add more now. */
      bonusDays: z.number().int().default(0),
      canExtend: z.boolean().default(false),
    })
  ),
  visits: z.object({ last30Days: z.number().int(), total: z.number().int() }),
  recentCheckIns: z.array(z.object({ id: z.string(), checkedInAt: isoDateTime, allowed: z.boolean(), location: z.string() })),
  payments: z
    .array(z.object({ id: z.string(), receivedAt: isoDateTime, amountMinor: z.number().int(), refundedMinor: z.number().int(), method: z.string(), invoiceNumber: z.string().nullable() }))
    .nullable(),
  openInvoices: z
    .array(z.object({ id: z.string(), number: z.string(), description: z.string().nullable(), dueDate: dateOnly, totalMinor: z.number().int(), amountPaidMinor: z.number().int(), overdue: z.boolean() }))
    .nullable(),
  appAccount: z.object({ status: z.enum(["ACTIVE", "DISABLED"]) }).nullable(),
  currency: z.string(),
  can: z.object({ recordPayment: z.boolean(), sellMembership: z.boolean(), inviteToApp: z.boolean() }),
});

export const createMemberResponseSchema = z.object({ memberId: z.string(), memberNumber: z.string() });
export const recordPaymentResponseSchema = z.object({ paymentId: z.string(), invoiceStatus: z.enum(["OPEN", "PAID", "VOID"]), amountPaidMinor: z.number().int() });

export const staffPlansQuerySchema = z.object({ memberId: z.string().min(1).max(64).optional() });

/** An offer staff can pick now: extra time, free or for an extra price. */
export const staffOfferSchema = z.object({
  id: z.string(),
  planId: z.string(),
  name: z.string(),
  extraCount: z.number().int(),
  extraUnit: z.enum(EXTRA_UNITS),
  extraPriceMinor: z.number().int(),
  audiences: z.array(z.enum(OFFER_AUDIENCES)),
  endsOn: dateOnly.nullable(),
});

export const staffPlansResponseSchema = z.object({
  currency: z.string(),
  taxRateBps: z.number().int(),
  plans: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      type: z.string(),
      priceMinor: z.number().int(),
      durationDays: z.number().int(),
      classCredits: z.number().int().nullable(),
      maxDiscountPct: z.number().int(),
      allowCustomExtend: z.boolean().default(false),
      extendMinMonthMinor: z.number().int().default(0),
    })
  ),
  /** Owners and managers may give more than a plan's discount limit (and go below the lowest price for extra time). */
  canExceedDiscount: z.boolean(),
  /** Offers on now for new members or renewals. */
  offers: z.array(staffOfferSchema).default([]),
  /** With ?memberId: new member or renewal, which decides the offers they can get. */
  audience: z.enum(OFFER_AUDIENCES).nullable().default(null),
});

export const sellResponseSchema = z.object({
  membershipId: z.string(),
  invoiceId: z.string(),
  invoiceNumber: z.string(),
  totalMinor: z.number().int(),
  paidMinor: z.number().int(),
  startDate: dateOnly,
  endDate: dateOnly,
  bonusDays: z.number().int().default(0),
});

export const staffAlertsResponseSchema = z.object({
  expiring: z.array(z.object({ memberId: z.string(), name: z.string(), plan: z.string(), endDate: dateOnly })),
  overdue: z
    .array(z.object({ invoiceId: z.string(), number: z.string(), memberId: z.string(), memberName: z.string(), dueDate: dateOnly, outstandingMinor: z.number().int() }))
    .nullable(),
  fullClasses: z.array(z.object({ sessionId: z.string(), className: z.string(), startsAt: isoDateTime, capacity: z.number().int(), waitlisted: z.number().int() })),
  currency: z.string(),
  /** Freeze requests waiting for an answer; null without members.edit, absent from older servers. */
  freezeRequests: z.array(z.lazy(() => staffFreezeRequestSchema)).nullable().optional(),
});

export const staffClassSchema = z.object({
  id: z.string(),
  startsAt: isoDateTime,
  endsAt: isoDateTime,
  status: z.enum(["SCHEDULED", "CANCELLED", "COMPLETED"]),
  className: z.string(),
  classColor: z.string(),
  trainer: z.string(),
  room: z.string(),
  location: z.string(),
  capacity: z.number().int(),
  booked: z.number().int(),
  waitlisted: z.number().int(),
});

export const staffClassesResponseSchema = z.object({ from: dateOnly, to: dateOnly, classes: z.array(staffClassSchema) });

export const staffClassDetailSchema = staffClassSchema.extend({
  /** You teach it (or manage classes) and attendance is open (30 min before until a day after). */
  canMarkAttendance: z.boolean(),
  bookings: z.array(
    z.object({
      bookingId: z.string(),
      memberId: z.string(),
      name: z.string(),
      memberNumber: z.string(),
      status: z.enum(["BOOKED", "WAITLISTED", "CANCELLED", "ATTENDED", "NO_SHOW"]),
      waitlistPosition: z.number().int().nullable(),
    })
  ),
});

// ─────────────────────────────── Trainer & fitness ───────────────────────────────

export const planIdParamsSchema = z.object({ planId: z.string().min(1).max(64) });
export const dayIdParamsSchema = z.object({ dayId: z.string().min(1).max(64) });
export const entryIdParamsSchema = z.object({ entryId: z.string().min(1).max(64) });
export const photoIdParamsSchema = z.object({ photoId: z.string().min(1).max(64) });
export const trainingSessionIdParamsSchema = z.object({ trainingSessionId: z.string().min(1).max(64) });

const measurementsSchema = z.object({
  weightKg: z.number().optional(),
  bodyFatPct: z.number().optional(),
  chestCm: z.number().optional(),
  waistCm: z.number().optional(),
  hipsCm: z.number().optional(),
  armCm: z.number().optional(),
  thighCm: z.number().optional(),
});

export const progressEntryItemSchema = z.object({ id: z.string(), recordedOn: dateOnly, values: measurementsSchema });
/** A photo with a short-lived signed path (prefix it with the API host). */
export const progressPhotoItemSchema = z.object({ id: z.string(), takenOn: dateOnly, url: z.string() });

export const exerciseItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  sets: z.number().int().nullable(),
  reps: z.string().nullable(),
  restSeconds: z.number().int().nullable(),
  notes: z.string().nullable(),
});

export const planDayItemSchema = z.object({ id: z.string(), title: z.string(), exercises: z.array(exerciseItemSchema) });

export const planStatusSchema = z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]);

export const workoutPlanDetailSchema = z.object({
  id: z.string(),
  title: z.string(),
  notes: z.string().nullable(),
  status: planStatusSchema,
  member: z.object({ id: z.string(), name: z.string() }).nullable(),
  trainer: z.string(),
  canEdit: z.boolean(),
  updatedAt: isoDateTime,
  days: z.array(planDayItemSchema),
});

export const workoutPlanRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: planStatusSchema,
  member: z.object({ id: z.string(), name: z.string() }).nullable(),
  dayCount: z.number().int(),
  updatedAt: isoDateTime,
});

export const workoutPlansResponseSchema = z.object({ plans: z.array(workoutPlanRowSchema) });
export const planSavedResponseSchema = z.object({ planId: z.string() });

export const trainingSessionItemSchema = z.object({
  id: z.string(),
  startsAt: isoDateTime,
  endsAt: isoDateTime,
  status: z.enum(["SCHEDULED", "COMPLETED", "CANCELLED", "NO_SHOW"]),
  focus: z.string().nullable(),
  trainer: z.string(),
  member: z.object({ id: z.string(), name: z.string() }),
  deliveryMode: deliveryModeSchema,
});

export const scheduleItemSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("class"), id: z.string(), startsAt: isoDateTime, endsAt: isoDateTime, title: z.string(), color: z.string(), room: z.string(), booked: z.number().int(), capacity: z.number().int(), status: z.string(), deliveryMode: deliveryModeSchema }),
  z.object({ kind: z.literal("pt"), id: z.string(), startsAt: isoDateTime, endsAt: isoDateTime, member: z.object({ id: z.string(), name: z.string() }), focus: z.string().nullable(), status: z.string(), deliveryMode: deliveryModeSchema }),
  z.object({ kind: z.literal("shift"), id: z.string(), startsAt: isoDateTime, endsAt: isoDateTime, location: z.string() }),
]);

export const trainerScheduleResponseSchema = z.object({ from: dateOnly, to: dateOnly, items: z.array(scheduleItemSchema) });

export const trainerClientRowSchema = z.object({
  memberId: z.string(),
  name: z.string(),
  memberNumber: z.string(),
  status: z.enum(["active", "frozen", "expired", "none"]),
  lastVisit: isoDateTime.nullable(),
  activePlan: z.string().nullable(),
  nextSession: isoDateTime.nullable(),
});

export const trainerClientsResponseSchema = z.object({ clients: z.array(trainerClientRowSchema) });

export const trainerNoteItemSchema = z.object({ id: z.string(), body: z.string(), author: z.string(), mine: z.boolean(), createdAt: isoDateTime });

export const trainerClientDetailSchema = z.object({
  member: z.object({ id: z.string(), name: z.string(), memberNumber: z.string(), phone: z.string().nullable(), joinedAt: isoDateTime }),
  status: z.enum(["active", "frozen", "expired", "none"]),
  membership: z.object({ planName: z.string(), endDate: dateOnly }).nullable(),
  visits: z.object({ last30Days: z.number().int(), total: z.number().int(), lastVisit: isoDateTime.nullable() }),
  plans: z.array(workoutPlanRowSchema),
  completions: z.array(z.object({ id: z.string(), completedAt: isoDateTime, plan: z.string(), day: z.string(), note: z.string().nullable() })),
  progress: z.array(progressEntryItemSchema),
  /** Null when you aren't one of the member's assigned trainers (photos are private to them). */
  photos: z.array(progressPhotoItemSchema).nullable(),
  notes: z.array(trainerNoteItemSchema),
  sessions: z.array(trainingSessionItemSchema),
  isMyClient: z.boolean(),
});

export const memberWorkoutsResponseSchema = z.object({
  plans: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      notes: z.string().nullable(),
      trainer: z.string(),
      days: z.array(planDayItemSchema.extend({ lastCompletedAt: isoDateTime.nullable(), timesCompleted: z.number().int() })),
    })
  ),
  recent: z.array(z.object({ id: z.string(), completedAt: isoDateTime, plan: z.string(), day: z.string() })),
  thisWeek: z.number().int(),
});

export const completeWorkoutResponseSchema = z.object({ completionId: z.string(), completedAt: isoDateTime });

export const memberProgressResponseSchema = z.object({ entries: z.array(progressEntryItemSchema), photos: z.array(progressPhotoItemSchema) });
export const progressSavedResponseSchema = z.object({ id: z.string(), recordedOn: dateOnly });
export const photoUploadedResponseSchema = progressPhotoItemSchema;

export const memberTrainingSessionsResponseSchema = z.object({ sessions: z.array(trainingSessionItemSchema) });
export const trainingSessionCreatedResponseSchema = z.object({ id: z.string() });
export const attendanceResponseSchema = z.object({ status: z.enum(["ATTENDED", "NO_SHOW"]) });

// ─────────────────────────────── Notifications, announcements, profile ───────────────────────────────

export const notificationTypeSchema = z.enum([
  "MEMBERSHIP_EXPIRING",
  "PAYMENT_OVERDUE",
  "PLAN_LIMIT_NEAR",
  "SUBSCRIPTION_EXPIRING",
  "SYSTEM",
  "CLASS_REMINDER",
  "WAITLIST_PROMOTED",
  "PAYMENT_DUE",
  "ANNOUNCEMENT",
  "CLASS_FULL",
  "DEVICE_OFFLINE",
  "DEVICE_REVIEW",
  "LEAD_NEW",
  "LEAD_FOLLOW_UP_DUE",
  "META_RECONNECT",
  "WHATSAPP_ATTENTION",
  "DELETION_REQUEST",
  "PT_ASSIGNED",
  "PT_ENDED",
  "PT_SESSION_BOOKED",
  "PT_SESSION_CANCELLED",
  "PT_SESSION_REMINDER",
  "PT_CREDITS_LOW",
  "PT_PACKAGE_EXPIRING",
  "LIVE_CLASS_STARTING",
  "LIVE_PT_STARTING",
  "SHOP_ORDER_READY",
  "SHOP_ORDER_CANCELLED",
  "ONLINE_PAYMENT_RECEIVED",
  "ONLINE_PAYMENT_ATTENTION",
]);

/** Fixed for older APKs: newer kinds are sent as SYSTEM (src/server/services/app-inbox.ts). */
export type AppNotificationType = z.infer<typeof notificationTypeSchema>;

export const notificationIdParamsSchema = z.object({ notificationId: z.string().min(1).max(64) });

export const notificationItemSchema = z.object({
  id: z.string(),
  type: notificationTypeSchema,
  title: z.string(),
  body: z.string(),
  /** Where tapping it should go in the app (screen key), if anywhere. */
  target: z.enum(["classes", "membership", "payments", "announcements", "alerts", "members"]).nullable(),
  /** A live session's call (its "starts soon" alert): open the pre-join screen. */
  live: z.object({ kind: z.enum(["class", "pt"]), sessionId: z.string() }).nullable(),
  readAt: isoDateTime.nullable(),
  createdAt: isoDateTime,
});

export const notificationsResponseSchema = z.object({ items: z.array(notificationItemSchema), nextCursor: z.string().nullable(), unread: z.number().int() });
export const markedResponseSchema = z.object({ marked: z.number().int() });

export const preferencesSchema = z.object({
  classReminders: z.boolean(),
  waitlist: z.boolean(),
  membership: z.boolean(),
  payments: z.boolean(),
  announcements: z.boolean(),
  staffAlerts: z.boolean(),
  training: z.boolean(),
  leads: z.boolean(),
});
export const preferencesResponseSchema = z.object({ preferences: preferencesSchema, available: z.array(preferencesSchema.keyof()) });
export const updatePreferencesSchema = preferencesSchema.partial();

/** Expo tokens look like ExponentPushToken[…]; native FCM registration tokens are long URL-safe strings. */
export const EXPO_PUSH_TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,}\]$/;
export const FCM_PUSH_TOKEN = /^[A-Za-z0-9_:-]{100,4096}$/;

export const pushTokenRequestSchema = z
  .object({
    token: z.string().max(4096),
    platform: z.enum(["ios", "android"]),
    /** expo (default): Expo's push service. fcm: Firebase Cloud Messaging directly (Android builds with Firebase). */
    provider: z.enum(["expo", "fcm"]).default("expo"),
  })
  .superRefine((v, ctx) => {
    if (v.provider === "expo" && !EXPO_PUSH_TOKEN.test(v.token)) ctx.addIssue({ code: "custom", path: ["token"], message: "Not an Expo push token" });
    if (v.provider === "fcm" && (!FCM_PUSH_TOKEN.test(v.token) || v.platform !== "android")) ctx.addIssue({ code: "custom", path: ["token"], message: "Not an Android FCM token" });
  });

export const announcementItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  audience: z.enum(["EVERYONE", "MEMBERS", "STAFF"]),
  publishedAt: isoDateTime,
});
export const announcementsResponseSchema = z.object({ items: z.array(announcementItemSchema) });

export const memberProfileResponseSchema = z.object({
  name: z.string(),
  memberNumber: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  emergencyContact: z.object({ name: z.string().nullable(), phone: z.string().nullable(), relation: z.string().nullable() }).nullable(),
  deletionRequest: z.object({ status: z.enum(["REQUESTED", "COMPLETED", "REJECTED"]), requestedAt: isoDateTime, note: z.string().nullable() }).nullable(),
});

export const deletionRequestSchema = z.object({ reason: z.string().trim().max(500).transform((v) => (v === "" ? null : v)), confirm: z.literal(true, "Please confirm you understand") });
export const deletionRequestResponseSchema = z.object({ status: z.literal("REQUESTED"), requestedAt: isoDateTime });

// ─────────────────────────────── Live sessions (LiveKit) ───────────────────────────────

export const liveJoinParamsSchema = z.object({ kind: z.enum(["class", "pt"]), sessionId: z.string().min(1).max(64) });
/** Connect to `url` with `token` (LiveKit). The token works for this room only, until `expiresAt`. */
export const liveJoinResponseSchema = z.object({
  url: z.string(),
  token: z.string(),
  roomName: z.string(),
  identity: z.string(),
  role: z.enum(["host", "coach", "member"]),
  expiresAt: isoDateTime,
  session: z.object({
    kind: z.enum(["class", "pt"]),
    id: z.string(),
    title: z.string(),
    startsAt: isoDateTime,
    endsAt: isoDateTime,
    deliveryMode: z.enum(["IN_PERSON", "ONLINE", "HYBRID"]),
  }),
});

// ── Gym shop ──

export const productIdParamsSchema = z.object({ productId: z.string().min(1).max(64) });
export const shopOrderIdParamsSchema = z.object({ orderId: z.string().min(1).max(64) });

export const shopProductItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  category: z.enum(SHOP_CATEGORIES),
  priceMinor: z.number().int(),
  currency: z.string(),
  options: z.array(z.string()),
  inStock: z.boolean(),
  /** Signed 5-minute link, or null for a product without a photo. */
  photoUrl: z.string().nullable(),
});
export const shopCatalogResponseSchema = z.object({ products: z.array(shopProductItemSchema) });

export const staffShopProductItemSchema = shopProductItemSchema.extend({ isVisible: z.boolean(), sortOrder: z.number().int() });
export const staffShopProductsResponseSchema = z.object({ products: z.array(staffShopProductItemSchema) });
export const shopProductSavedResponseSchema = z.object({ id: z.string() });
export const shopPhotoSavedResponseSchema = z.object({ photoId: z.string() });

export const shopLineProblemSchema = z.enum(["gone", "hidden", "out_of_stock", "option_needed", "option_invalid"]);
export const shopCartCheckResponseSchema = z.object({
  lines: z.array(
    z.object({
      productId: z.string(),
      option: z.string().nullable(),
      quantity: z.number().int(),
      name: z.string().nullable(),
      unitPriceMinor: z.number().int().nullable(),
      problem: shopLineProblemSchema.nullable(),
    }),
  ),
  /** Sum of the lines without a problem. */
  totalMinor: z.number().int(),
});

export const shopOrderSchema = z.object({
  id: z.string(),
  number: z.number().int(),
  status: z.enum(SHOP_ORDER_STATUSES),
  note: z.string().nullable(),
  totalMinor: z.number().int(),
  currency: z.string(),
  placedAt: isoDateTime,
  readyAt: isoDateTime.nullable(),
  collectedAt: isoDateTime.nullable(),
  cancelledAt: isoDateTime.nullable(),
  cancelledBy: z.enum(["MEMBER", "STAFF"]).nullable(),
  cancelReason: z.string().nullable(),
  member: z.object({ id: z.string(), name: z.string() }),
  items: z.array(z.object({ name: z.string(), option: z.string().nullable(), unitPriceMinor: z.number().int(), quantity: z.number().int(), lineTotalMinor: z.number().int() })),
});
export const shopOrdersResponseSchema = z.object({ orders: z.array(shopOrderSchema) });
export const shopPageQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(1000).default(1) });
export const staffShopOrdersQuerySchema = shopPageQuerySchema.extend({
  status: z.enum(SHOP_ORDER_STATUSES).optional(),
  q: z.string().trim().max(60).optional(),
});
export const staffShopOrdersResponseSchema = z.object({
  orders: z.array(shopOrderSchema),
  counts: z.object({ PLACED: z.number().int(), READY: z.number().int(), COLLECTED: z.number().int(), CANCELLED: z.number().int() }),
});

// ─────────────────────────────── Home screen (member) ───────────────────────────────

export const memberHomeBannerSchema = z.object({
  id: z.string(),
  kind: z.enum(BANNER_KINDS),
  theme: z.enum(BANNER_THEMES).nullable(),
  label: z.string().nullable(),
  title: z.string().nullable(),
  subtitle: z.string().nullable(),
  /** IMAGE banners: what the picture shows, for screen readers. */
  altText: z.string().nullable(),
  /** Signed 5-minute link for IMAGE banners. */
  imageUrl: z.string().nullable(),
  /** Stable id of the picture, for caching across signed links. */
  imageKey: z.string().nullable(),
  action: z.enum(BANNER_ACTIONS),
  /** Empty when the banner doesn't open anything. */
  buttonText: z.string(),
  product: z
    .object({ id: z.string(), name: z.string(), priceMinor: z.number().int(), currency: z.string(), photoUrl: z.string().nullable(), options: z.array(z.string()), inStock: z.boolean() })
    .nullable(),
  announcementId: z.string().nullable(),
});
export const memberHomeBannersResponseSchema = z.object({ banners: z.array(memberHomeBannerSchema) });

export const memberHomeSummaryResponseSchema = z.object({
  planName: z.string().nullable(),
  state: z.enum(["active", "frozen", "none"]),
  /** Null when frozen or without a plan. */
  daysLeft: z.number().int().nullable(),
  visitsThisMonth: z.number().int(),
  nextClass: z.object({ name: z.string(), startsAt: isoDateTime }).nullable(),
  /** A freeze the member asked for that is waiting for the gym (absent from older servers). */
  freezeRequest: z.object({ id: z.string(), startDate: dateOnly, days: z.number().int(), newEndDate: dateOnly }).nullable().optional(),
});

// ─────────────────────────────── Freeze requests and guest passes ───────────────────────────────

const freezeReasonEnum = z.enum(["TRAVEL", "MEDICAL", "WORK", "OTHER"]);

export const pendingFreezeRequestSchema = z.object({
  id: z.string(),
  startDate: dateOnly,
  days: z.number().int(),
  reason: freezeReasonEnum,
  note: z.string().nullable(),
  newEndDate: dateOnly,
  createdAt: isoDateTime,
});

export const memberFreezeInfoSchema = z.object({
  membership: z.object({ id: z.string(), planName: z.string(), endDate: dateOnly, maxDays: z.number().int(), usedDays: z.number().int() }).nullable(),
  /** Why a request can't be sent now (null: it can). */
  blocked: z.string().nullable(),
  pending: pendingFreezeRequestSchema.nullable(),
  frozen: z.object({ from: dateOnly, to: dateOnly }).nullable(),
});

export const freezeRequestIdParamsSchema = z.object({ requestId: z.string().min(1).max(64) });
export const okResponseSchema = z.object({ ok: z.literal(true) });

export const staffFreezeRequestSchema = z.object({
  id: z.string(),
  memberId: z.string(),
  memberName: z.string(),
  memberNumber: z.string(),
  planName: z.string(),
  startDate: dateOnly,
  days: z.number().int(),
  reason: freezeReasonEnum,
  reasonLabel: z.string(),
  note: z.string().nullable(),
  createdAt: isoDateTime,
  endDate: dateOnly,
  newEndDate: dateOnly,
  maxDays: z.number().int(),
  usedDays: z.number().int(),
  overLimit: z.boolean(),
  problem: z.string().nullable(),
});

export const freezeApprovedResponseSchema = z.object({ freezeStart: dateOnly, freezeEnd: dateOnly, newEndDate: dateOnly, overLimit: z.boolean() });

export const memberReferralsSchema = z.object({
  enabled: z.boolean(),
  gymName: z.string(),
  passesPerMonth: z.number().int(),
  passesLeft: z.number().int(),
  rewardDays: z.number().int(),
  earnedDays: z.number().int(),
  code: z.string(),
  shareUrl: z.string().nullable(),
  blocked: z.string().nullable(),
  invites: z.array(
    z.object({
      name: z.string(),
      status: z.enum(["visiting", "joined", "enquired", "closed"]),
      createdAt: isoDateTime,
      visitDate: dateOnly.nullable(),
      joinedAt: isoDateTime.nullable(),
      rewardDays: z.number().int().nullable(),
    })
  ),
});

export const guestPassSentSchema = z.object({ visitDate: dateOnly, message: z.string(), whatsappUrl: z.string() });

// ─────────────────────────────── Online plan payments ───────────────────────────────

export const onlinePlanItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  durationDays: z.number().int(),
  /** Price with tax, in minor units. */
  totalMinor: z.number().int(),
  currency: z.string(),
  /** The day the plan would start: the day after the current plan ends, or today. */
  startDate: dateOnly,
  /** The member's current plan (listed first). */
  current: z.boolean(),
});
export const onlinePlansResponseSchema = z.object({
  /** False when the gym doesn't sell online (switch off, not connected, plan feature off, read-only). */
  available: z.boolean(),
  testMode: z.boolean(),
  plans: z.array(onlinePlanItemSchema),
});
export const startPurchaseResponseSchema = z.object({ purchaseId: z.string(), payUrl: z.string().url() });
// ── GymPilot Studio ──
export const studioClipSchema = z.object({
  id: z.string(),
  set: z.enum(STUDIO_SETS),
  group: z.enum(STUDIO_GROUPS),
  name: z.string(),
  durationMs: z.number().int(),
  /** The group's free clip (playable without Studio). */
  free: z.boolean(),
  /** Needs a plan that includes Studio. */
  locked: z.boolean(),
  /** Path on the API host; not secret. */
  thumbUrl: z.string(),
});
export const studioCatalogSchema = z.object({
  unlocked: z.boolean(),
  /** The last day Studio stays unlocked (latest end among the memberships that unlock it). */
  until: dateOnly.nullable(),
  planName: z.string().nullable(),
  gymName: z.string(),
  clips: z.array(studioClipSchema),
});
export const studioClipParamsSchema = z.object({ clipId: z.string().min(1).max(64) });
/** A 5-minute play link (path on the API host). */
export const studioPlaySchema = z.object({ url: z.string() });

export const purchaseIdParamsSchema = z.object({ purchaseId: z.string().min(1).max(64) });
export const purchaseStatusSchema = z.object({
  status: z.enum(PURCHASE_STATUSES),
  planName: z.string(),
  startDate: dateOnly,
  totalMinor: z.number().int(),
  /** "Paid. Your … plan starts …", "Payment not finished", or null while waiting. */
  message: z.string().nullable(),
});

// ─────────────────────────────── Check-ins log (staff) ───────────────────────────────

export const staffCheckInsQuerySchema = z.object({
  /** The gym-local day to show; today when left out. */
  date: dateOnly.optional(),
  result: z.enum(DOOR_RESULTS).optional(),
  cursor: z.string().regex(/^[a-z0-9]{10,40}$/).optional(),
});

export const staffCheckInsResponseSchema = z.object({
  date: dateOnly,
  today: dateOnly,
  summary: z.object({ visits: z.number().int(), allowed: z.number().int(), denied: z.number().int() }),
  items: z.array(
    z.object({
      id: z.string(),
      at: isoDateTime,
      allowed: z.boolean(),
      /** "Let in", or why the door stayed shut: "Expired", "Frozen", "No membership". */
      result: z.string(),
      /** "Fingerprint", "QR code", "Desk · by Divya". */
      how: z.string(),
      location: z.string(),
      member: z.object({ id: z.string(), name: z.string() }),
      note: z.object({ text: z.string(), tone: z.enum(["warn", "muted"]) }),
    })
  ),
  nextCursor: z.string().nullable(),
});

// ─────────────────────────────── Pending payments, upgrade, transfer (staff) ───────────────────────────────

export const staffDuesQuerySchema = z.object({ view: z.enum(DUES_VIEWS).optional() });

const dueInvoiceSchema = z.object({
  id: z.string(),
  number: z.string(),
  description: z.string().nullable(),
  dueDate: dateOnly,
  totalMinor: z.number().int(),
  amountPaidMinor: z.number().int(),
  pendingMinor: z.number().int(),
  overdue: z.boolean(),
});

export const staffDuesResponseSchema = z.object({
  currency: z.string(),
  totals: z.object({ pendingMinor: z.number().int(), overdueMinor: z.number().int(), dueSoonMinor: z.number().int(), members: z.number().int(), overdueMembers: z.number().int() }),
  counts: z.object({ all: z.number().int(), overdue: z.number().int(), soon: z.number().int() }),
  rows: z.array(
    z.object({
      memberId: z.string(),
      name: z.string(),
      memberNumber: z.string(),
      totalMinor: z.number().int(),
      paidMinor: z.number().int(),
      pendingMinor: z.number().int(),
      overdue: z.boolean(),
      due: z.object({ text: z.string(), tone: z.enum(["bad", "warn", "muted"]) }),
      /** wa.me link with a polite reminder, when the member has a phone number. */
      reminderUrl: z.string().nullable(),
      invoices: z.array(dueInvoiceSchema),
    })
  ),
  canRecord: z.boolean(),
});

export const membershipIdParamsSchema = z.object({ membershipId: z.string().min(1).max(64) });

const upgradeWayPreviewSchema = z.object({ way: z.enum(UPGRADE_CREDITS), creditMinor: z.number().int(), startDate: dateOnly, endDate: dateOnly, classCredits: z.number().int().nullable(), problem: z.string().nullable() });

export const staffUpgradeOptionsSchema = z.object({
  currency: z.string(),
  taxRateBps: z.number().int(),
  today: dateOnly,
  member: z.object({ id: z.string(), name: z.string() }),
  current: z.object({ id: z.string(), planName: z.string(), paidMinor: z.number().int(), startDate: dateOnly, endDate: dateOnly, paidDays: z.number().int(), daysLeft: z.number().int() }),
  ways: z.array(z.object({ way: z.enum(UPGRADE_CREDITS), label: z.string(), managersOnly: z.boolean() })),
  defaultWay: z.enum(UPGRADE_CREDITS),
  plans: z.array(z.object({ id: z.string(), name: z.string(), priceMinor: z.number().int(), durationDays: z.number().int(), maxDiscountPct: z.number().int(), ways: z.array(upgradeWayPreviewSchema) })),
  /** Why no upgrade is possible now (money due, a renewal booked, frozen…), or null. */
  blocked: z.string().nullable(),
  canExceedDiscount: z.boolean(),
});

export const staffUpgradeResponseSchema = sellResponseSchema.extend({ creditMinor: z.number().int() });

export const staffExtendOptionsSchema = z.object({
  currency: z.string(),
  taxRateBps: z.number().int(),
  today: dateOnly,
  member: z.object({ id: z.string(), name: z.string() }),
  membership: z.object({ id: z.string(), planName: z.string(), startDate: dateOnly, endDate: dateOnly, state: z.string(), bonusDays: z.number().int() }),
  plan: z.object({ priceMinor: z.number().int(), durationDays: z.number().int(), allowCustomExtend: z.boolean(), extendMinMonthMinor: z.number().int() }),
  offers: z.array(staffOfferSchema.omit({ planId: true, audiences: true })),
  canGoBelowMinimum: z.boolean(),
  /** Why it can't be extended now, or null. */
  blocked: z.string().nullable(),
});

export const staffExtendResponseSchema = z.object({
  membershipId: z.string(),
  days: z.number().int(),
  endDate: dateOnly,
  invoiceId: z.string().nullable(),
  totalMinor: z.number().int(),
  paidMinor: z.number().int(),
});

export const staffTransferOptionsSchema = z.object({
  currency: z.string(),
  taxRateBps: z.number().int(),
  today: dateOnly,
  member: z.object({ id: z.string(), name: z.string() }),
  current: z.object({ id: z.string(), planName: z.string(), startDate: dateOnly, endDate: dateOnly, daysLeft: z.number().int().nullable(), classCredits: z.number().int().nullable() }),
  rules: z.object({ feeMinor: z.number().int(), minDaysLeft: z.number().int(), maxTransfers: z.number().int(), transfersSoFar: z.number().int() }),
  blocked: z.string().nullable(),
});

export const staffTransferResponseSchema = z.object({
  receiverId: z.string(),
  receiverName: z.string(),
  daysLeft: z.number().int(),
  endDate: dateOnly,
  fee: z.object({ invoiceNumber: z.string(), totalMinor: z.number().int(), paidMinor: z.number().int() }).nullable(),
});

// ─────────────────────────────── Diet plans ───────────────────────────────

const dietTotalsSchema = z.object({ kcal: z.number(), protein: z.number(), carbs: z.number(), fat: z.number() });

export const dietFoodItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.enum(DIET_CATEGORIES),
  foodType: z.enum(FOOD_TYPES),
  portion: z.string(),
  kcal: z.number().int(),
  /** Tenths of a gram. */
  proteinDg: z.number().int(),
  carbsDg: z.number().int(),
  fatDg: z.number().int(),
  /** A signed link (the gym's own photo) or a path to a built-in photo, relative to the API host. */
  photoUrl: z.string().nullable(),
});

export const memberDietMealSchema = z.object({
  id: z.string(),
  dayType: z.enum(DAY_TYPES),
  name: z.string(),
  /** Minutes after midnight, gym time. */
  atMinute: z.number().int().nullable(),
  /** qtyTenths: portions in tenths (15 = 1.5 portions). Swap items are what the member may eat instead. */
  items: z.array(z.object({ qtyTenths: z.number().int(), isSwap: z.boolean(), food: dietFoodItemSchema })),
  log: z.object({ status: z.enum(MEAL_LOG_STATUSES), swapFoodId: z.string().nullable(), photoUrl: z.string().nullable() }).nullable(),
});

export const memberDietQuerySchema = z.object({ date: dateOnly.optional() });

export const memberDietResponseSchema = z.union([
  z.object({ plan: z.null() }),
  z.object({
    plan: z.object({ id: z.string(), title: z.string(), goal: z.enum(DIET_GOALS), foodType: z.enum(FOOD_TYPES), trainer: z.string(), notes: z.string().nullable(), hasRestDay: z.boolean(), reviewOn: dateOnly.nullable() }),
    date: dateOnly,
    today: dateOnly,
    dayType: z.enum(DAY_TYPES),
    targets: dietTotalsSchema,
    planned: dietTotalsSchema,
    eaten: dietTotalsSchema,
    water: z.object({ glasses: z.number().int(), goal: z.number().int() }),
    meals: z.array(memberDietMealSchema),
    week: z.object({ pct: z.number().int().nullable(), followed: z.number().int(), counted: z.number().int() }),
  }),
]);

export const mealIdParamsSchema = z.object({ mealId: z.string().min(1).max(64) });
export const mealPhotoBodySchema = z.object({ onDate: dateOnly });

export const shoppingQuerySchema = z.object({ days: z.enum(["3", "7"]).default("7") });
export const memberShoppingResponseSchema = z.object({
  plan: z.object({ id: z.string(), title: z.string() }).nullable(),
  days: z.number().int(),
  from: dateOnly,
  to: dateOnly.optional(),
  groups: z.array(z.object({ category: z.enum(DIET_CATEGORIES), label: z.string(), rows: z.array(z.object({ food: dietFoodItemSchema, tenths: z.number().int(), label: z.string() })) })),
});

export const trainerDietCheckResponseSchema = z.object({
  weekStart: dateOnly,
  weekEnd: dateOnly,
  needHelp: z.number().int(),
  rows: z.array(
    z.object({
      memberId: z.string(),
      name: z.string(),
      planId: z.string(),
      planTitle: z.string(),
      /** Null until a meal is due this week. */
      pct: z.number().int().nullable(),
      followed: z.number().int(),
      counted: z.number().int(),
      mostMissed: z.object({ name: z.string(), times: z.number().int() }).nullable(),
      lastLoggedAt: isoDateTime.nullable(),
    })
  ),
});

// ── Expenses (staff: add, list, approve; owners and managers: profit) ──

export const expenseIdParamsSchema = z.object({ expenseId: z.string().min(1).max(64) });
export const staffExpensesQuerySchema = z.object({ month: z.string().refine(isMonthString, "Month like 2027-01").optional() });

const idName = z.object({ id: z.string(), name: z.string() });

export const staffExpenseFormSchema = z.object({
  today: z.string(),
  currency: z.string(),
  /** Owners and managers: nothing waits for approval. */
  canManage: z.boolean(),
  categories: z.array(z.object({ id: z.string(), name: z.string(), countsAs: z.enum(COUNTS_AS) })),
  vendors: z.array(idName),
  /** Empty when the gym has one location. */
  locations: z.array(idName),
  /** Front desk: more than this waits for the owner. */
  deskLimitMinor: z.number().int(),
  /** A bill photo is needed over ₹500. */
  receiptRequired: z.boolean(),
});

export const staffExpenseRowSchema = z.object({
  id: z.string(),
  spentOn: z.string(),
  title: z.string().nullable(),
  amountMinor: z.number().int(),
  method: z.enum(EXPENSE_METHODS),
  status: z.enum(EXPENSE_STATUSES),
  declineReason: z.string().nullable(),
  category: idName,
  vendor: idName.nullable(),
  addedBy: z.string(),
  /** A bill photo: open it with GET /files/{id}. */
  receipt: z.object({ id: z.string(), pdf: z.boolean() }).nullable(),
  fromBill: z.boolean(),
});

export const staffExpensesResponseSchema = z.object({
  month: z.string(),
  today: z.string(),
  currency: z.string(),
  canManage: z.boolean(),
  /** Owners: approve or decline what front desk added over the limit. */
  canApprove: z.boolean(),
  rows: z.array(staffExpenseRowSchema),
  approvedTotalMinor: z.number().int(),
  approvedCount: z.number().int(),
  pending: z.array(staffExpenseRowSchema),
  /** Owners and managers: the month against the one before, budgets and bills due this week. */
  summary: z
    .object({
      spentMinor: z.number().int(),
      previousMinor: z.number().int(),
      budgetMinor: z.number().int(),
      budgetSpentMinor: z.number().int(),
      billsDue: z.object({ count: z.number().int(), totalMinor: z.number().int(), next: z.object({ name: z.string(), dueOn: z.string() }).nullable() }),
    })
    .nullable(),
});

export const staffExpenseSavedSchema = z.object({ expenseId: z.string(), status: z.enum(EXPENSE_STATUSES) });
export const staffExpenseReceiptSavedSchema = z.object({ receiptId: z.string() });

const profitFigures = z.object({ month: z.string(), collectedMinor: z.number().int(), runningMinor: z.number().int(), bigMinor: z.number().int(), spentMinor: z.number().int(), profitMinor: z.number().int() });

export const staffProfitResponseSchema = z.object({
  today: z.string(),
  currency: z.string(),
  previous: profitFigures,
  current: profitFigures,
  billsDue: z.array(z.object({ id: z.string(), name: z.string(), dueOn: z.string(), leftMinor: z.number().int().nullable() })),
  latest: z.array(z.object({ id: z.string(), title: z.string(), category: z.string(), spentOn: z.string(), amountMinor: z.number().int(), method: z.enum(EXPENSE_METHODS), by: z.string().nullable() })),
  pendingApprovals: z.number().int(),
});
