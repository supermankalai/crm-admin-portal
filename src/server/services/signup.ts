import { gymUrl } from "@/lib/gym-url";
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { recordPlatformAudit } from "@/server/audit/platform-audit";
import { hashPassword } from "@/server/auth/password";
import { withAnonymous, withPlatformAdmin, withUser, type Tx } from "@/server/db/context";
import type { OwnerClient } from "@/server/db/owner";
import { getEmailProvider } from "@/server/email";
import { BRAND, renderEmail, type EmailContent } from "@/server/email/layout";
import { getEnv } from "@/server/env";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import type { RequestMeta } from "@/server/security/request-meta";

/**
 * Starting a free trial needs a platform admin's approval.
 *
 *   1. Request (trial_request_create). Nothing else is created; the web address is reserved.
 *      A signed-out requester first confirms their email (a 24-hour link); a signed-in user's
 *      request goes straight to review. Confirmed requests are announced to the team
 *      (TRIAL_REQUEST_NOTIFY_EMAIL, optional).
 *   2. Review. A platform admin approves (emails a single-use sign-up link, TRIAL_LINK_DAYS) or
 *      rejects (with an optional reason) and keeps private notes. An approved request that isn't
 *      set up after REMINDER_AFTER_DAYS gets one reminder with a fresh link (scheduled jobs).
 *   3. Set up (signup_create_gym, which refuses anything without a live approved link): the owner
 *      account (or the signed-in requester's), the gym and its 14-day trial. A welcome email follows.
 *
 * Only hashes of links are stored. Tokens never appear in logs or audit metadata.
 */

export const TRIAL_LINK_DAYS = 7;
export const CONFIRM_LINK_HOURS = 24;
export const REMINDER_AFTER_DAYS = 3;

export type TrialRequestInput = {
  gymName: string;
  slug: string;
  timezone: string;
  currency: string;
  planCode: string;
  city: string;
  membersRange: string;
  locations: number;
  heardFrom: string | null;
  message: string | null;
};
export type Requester = { ownerName: string; email: string; phone: string };

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");
const appUrl = () => getEnv().APP_URL;

const FRIENDLY: Record<string, [field: string, message: string]> = {
  "signup:slug_taken": ["slug", "This address is already taken. Try another."],
  "trial:already_pending": ["email", "There's already a request waiting for review for this email. We'll be in touch soon."],
  "signup:invalid_plan": ["planCode", "Choose one of the available plans."],
  "signup:missing_owner": ["email", "Enter your details."],
  "signup:unknown_user": ["email", "Your session has expired. Sign in again."],
  "signup:email_taken": ["email", "An account with this email already exists. Sign in to finish setting up your gym."],
  "signup:wrong_account": ["email", "You're signed in with a different account. Sign out, then open the link again."],
  "signup:link_invalid": ["token", "This sign-up link isn't valid any more. It may have been used already or expired."],
  "trial:confirm_invalid": ["token", "This confirmation link isn't valid any more. It may have expired: send your request again."],
  "trial:too_many_sends": ["requestId", "We've sent this link several times already. Check your spam folder, or send your request again."],
};

function friendly(error: unknown): never {
  const message = error instanceof Error ? error.message : "";
  for (const [key, [field, text]] of Object.entries(FRIENDLY)) {
    if (message.includes(key)) throw new ValidationError(text, { [field]: [text] });
  }
  if (/Gym_slug_key/.test(message)) throw new ValidationError(FRIENDLY["signup:slug_taken"][1], { slug: [FRIENDLY["signup:slug_taken"][1]] });
  if (/User_email_key/.test(message)) throw new ValidationError(FRIENDLY["signup:email_taken"][1], { email: [FRIENDLY["signup:email_taken"][1]] });
  throw error;
}

/** Email is best effort: the change is saved either way, and admins can resend. Returns whether it went. */
async function sendEmail(to: string, subject: string, content: EmailContent): Promise<boolean> {
  try {
    await getEmailProvider().send({ to, subject, ...renderEmail(content) });
    return true;
  } catch (error) {
    logger.error("trial request email failed", { subject, error: (error as Error).message });
    return false;
  }
}

// ─────────────────────────────── Emails ───────────────────────────────

function emailConfirm(to: string, name: string, gymName: string, token: string) {
  return sendEmail(to, `Confirm your email to request a ${BRAND} trial`, {
    preview: `One click and your request for ${gymName} goes to our team.`,
    heading: "Confirm your email",
    paragraphs: [`Hi ${name},`, `Thanks for asking to try ${BRAND} with ${gymName}. Please confirm this is your email address, and your request goes to our team for review.`],
    button: { label: "Confirm my email", url: `${appUrl()}/signup/confirm/${token}` },
    note: `This link works for ${CONFIRM_LINK_HOURS} hours. If you didn't ask for a trial, ignore this email and nothing will happen.`,
  });
}

function emailReceived(to: string, name: string, gymName: string) {
  return sendEmail(to, `We've received your request for ${gymName}`, {
    preview: "We review every request, usually within one working day.",
    heading: "Your request is with our team",
    paragraphs: [
      `Hi ${name},`,
      `Thanks for your interest in ${BRAND}. We review every request, usually within one working day, and may give you a quick call to understand your gym.`,
      `Once it's approved, you'll get an email with a link to set up ${gymName} and start your 14-day free trial.`,
    ],
  });
}

async function notifyTeam(r: { requestId: string; gymName: string; slug: string; planName: string; contactName: string; email: string }) {
  const to = getEnv().TRIAL_REQUEST_NOTIFY_EMAIL;
  if (!to) return;
  await sendEmail(to, `New trial request: ${r.gymName}`, {
    preview: `${r.contactName} asked for a ${r.planName} trial.`,
    heading: "New trial request",
    paragraphs: ["A new free trial request has been confirmed and is waiting for review."],
    details: [
      ["Gym", `${r.gymName} (/g/${r.slug})`],
      ["Plan", r.planName],
      ["Contact", `${r.contactName}, ${r.email}`],
    ],
    button: { label: "Review the request", url: `${appUrl()}/admin/trial-requests/${r.requestId}` },
  });
}

function emailApproved(to: string, name: string, gymName: string, planName: string, link: string, reminder = false) {
  return sendEmail(to, reminder ? `Reminder: set up ${gymName} on ${BRAND}` : `Your free trial for ${gymName} is approved`, {
    preview: reminder ? "Your approved trial is waiting. It takes two minutes to set up." : "Set up your gym and start your 14-day free trial.",
    heading: reminder ? "Your trial is waiting" : "You're approved!",
    paragraphs: reminder
      ? [`Hi ${name},`, `Your free trial for ${gymName} was approved a few days ago, but your gym isn't set up yet. It takes about two minutes: choose your password and you're in.`]
      : [`Hi ${name},`, `Good news: your request to try ${BRAND} with ${gymName} has been approved. Choose your password, and your gym and 14-day free trial are ready.`],
    details: [
      ["Gym", gymName],
      ["Plan", `${planName}, 14-day free trial`],
    ],
    button: { label: `Set up ${gymName}`, url: link },
    note: `This link works once and expires in ${TRIAL_LINK_DAYS} days${reminder ? " (it replaces the earlier one)" : ""}. Questions? Just reply to this email.`,
  });
}

function emailRejected(to: string, name: string, gymName: string, note: string | null) {
  return sendEmail(to, `About your ${BRAND} trial request for ${gymName}`, {
    preview: "An update on your free trial request.",
    heading: "About your trial request",
    paragraphs: [`Hi ${name},`, `Thank you for your interest in ${BRAND}. We're unable to approve the free trial for ${gymName} at the moment.`, ...(note ? [note] : []), "If you have questions, just reply to this email."],
  });
}

function emailWelcome(to: string, name: string, gymName: string, slug: string) {
  return sendEmail(to, `Welcome to ${BRAND}: ${gymName} is ready`, {
    preview: "Your 14-day free trial has started. Here's how to get going.",
    heading: `${gymName} is ready`,
    paragraphs: [
      `Hi ${name},`,
      "Your 14-day free trial has started. A few things to do first:",
      "1. Add your membership plans and prices.  2. Import or add your members.  3. Invite your staff (front desk, trainers).  4. Set your opening hours and classes.",
    ],
    button: { label: "Open your dashboard", url: gymUrl(slug, "/dashboard", appUrl()) },
    note: "Questions or want a walkthrough? Just reply to this email.",
  });
}

// ─────────────────────────────── 1. Asking ───────────────────────────────

type Created = { request_id: string; status: "UNCONFIRMED" | "PENDING"; email: string };

/**
 * A visitor (requester details) or a signed-in user (userId; their account's email is used).
 * Visitors get a "confirm your email" link; a signed-in request goes straight to review.
 */
export async function requestTrial(input: TrialRequestInput, who: { requester: Requester } | { userId: string; requester: Omit<Requester, "email"> }, meta: RequestMeta) {
  const userId = "userId" in who ? who.userId : null;
  const r = who.requester;
  const email = "email" in r ? r.email : null;
  const confirmToken = userId ? null : newToken();
  const confirmExpires = userId ? null : new Date(Date.now() + CONFIRM_LINK_HOURS * 3_600_000);
  const run = async (tx: Tx) => {
    const [row] = await tx.$queryRaw<Created[]>`
      SELECT * FROM trial_request_create(${input.gymName}, ${input.slug}, ${input.timezone}, ${input.currency}, ${input.planCode},
        ${r.ownerName}, ${email}, ${r.phone}, ${input.message},
        ${input.city}, ${input.membersRange}, ${input.locations}::int, ${input.heardFrom},
        ${confirmToken ? hashToken(confirmToken) : null}, ${confirmExpires}::timestamptz, ${meta.ip ?? null})`;
    await recordPlatformAudit(tx, { action: "trial_request.create", actorUserId: userId, targetType: "TrialRequest", targetId: row.request_id, metadata: { slug: input.slug, plan: input.planCode }, meta });
    return row;
  };
  let row: Created;
  try {
    row = userId ? await withUser(userId, run) : await withAnonymous(run);
  } catch (error) {
    friendly(error);
  }
  if (confirmToken) {
    await emailConfirm(row.email, r.ownerName, input.gymName, confirmToken);
  } else {
    await emailReceived(row.email, r.ownerName, input.gymName);
    const plan = await withUser(userId!, (tx) => tx.platformPlan.findFirst({ where: { code: input.planCode.toUpperCase() }, select: { name: true } }));
    await notifyTeam({ requestId: row.request_id, gymName: input.gymName, slug: input.slug, planName: plan?.name ?? input.planCode, contactName: r.ownerName, email: row.email });
  }
  return { requestId: row.request_id, email: row.email, needsConfirmation: row.status === "UNCONFIRMED" };
}

/** "Didn't get the email?": a fresh confirmation link (the old one stops working). */
export async function resendConfirmation(requestId: string) {
  const token = newToken();
  let row: { email: string; gym_name: string; contact_name: string };
  try {
    [row] = await withAnonymous((tx) =>
      tx.$queryRaw<(typeof row)[]>`
        SELECT * FROM trial_request_resend_confirm(${requestId}, ${hashToken(token)}, ${new Date(Date.now() + CONFIRM_LINK_HOURS * 3_600_000)}::timestamptz)`
    );
  } catch (error) {
    friendly(error);
  }
  await emailConfirm(row.email, row.contact_name, row.gym_name, token);
  return { email: row.email };
}

/** The requester confirmed their email: the request goes to review, and the team is told. */
export async function confirmTrialRequest(token: string, meta: RequestMeta) {
  if (token.length < 20 || token.length > 200) throw new ValidationError(FRIENDLY["trial:confirm_invalid"][1]);
  let row: { request_id: string; gym_name: string; slug: string; plan_name: string; contact_name: string; email: string };
  try {
    [row] = await withAnonymous(async (tx) => {
      const rows = await tx.$queryRaw<(typeof row)[]>`SELECT * FROM trial_request_confirm(${hashToken(token)})`;
      await recordPlatformAudit(tx, { action: "trial_request.confirm", targetType: "TrialRequest", targetId: rows[0].request_id, meta });
      return rows;
    });
  } catch (error) {
    friendly(error);
  }
  await emailReceived(row.email, row.contact_name, row.gym_name);
  await notifyTeam({ requestId: row.request_id, gymName: row.gym_name, slug: row.slug, planName: row.plan_name, contactName: row.contact_name, email: row.email });
  return { gymName: row.gym_name, email: row.email };
}

// ─────────────────────────────── 2. Reviewing (platform admins) ───────────────────────────────

export type TrialRequestStatus = "UNCONFIRMED" | "PENDING" | "APPROVED" | "REJECTED" | "COMPLETED";

const LIST_SELECT = {
  id: true,
  gymName: true,
  slug: true,
  contactName: true,
  email: true,
  phone: true,
  city: true,
  membersRange: true,
  locations: true,
  message: true,
  status: true,
  tokenExpiresAt: true,
  confirmExpiresAt: true,
  gymId: true,
  createdAt: true,
  confirmedAt: true,
  completedAt: true,
  requestedByUserId: true,
  internalNote: true,
  plan: { select: { code: true, name: true } },
} as const;

export function listTrialRequests(adminId: string, status: TrialRequestStatus) {
  return withPlatformAdmin(adminId, async (tx) => {
    const [rows, counts] = await Promise.all([
      tx.trialRequest.findMany({ where: { status }, orderBy: status === "PENDING" ? { confirmedAt: "asc" } : { updatedAt: "desc" }, take: 200, select: LIST_SELECT }),
      tx.trialRequest.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);
    return { rows, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) as Partial<Record<TrialRequestStatus, number>> };
  });
}

export function pendingTrialRequestCount(adminId: string) {
  return withPlatformAdmin(adminId, (tx) => tx.trialRequest.count({ where: { status: "PENDING" } }));
}

/** One request with everything about it, and its history from the platform audit log. */
export function getTrialRequest(adminId: string, requestId: string) {
  return withPlatformAdmin(adminId, async (tx) => {
    const request = await tx.trialRequest.findUnique({
      where: { id: requestId },
      select: {
        ...LIST_SELECT,
        timezone: true,
        currency: true,
        heardFrom: true,
        ip: true,
        decisionNote: true,
        reviewedAt: true,
        reminderSentAt: true,
        confirmSends: true,
        reviewedBy: { select: { name: true } },
        requestedBy: { select: { name: true, email: true } },
      },
    });
    if (!request) throw new NotFoundError("Trial request not found.");
    const history = await tx.platformAuditLog.findMany({
      where: { OR: [{ targetType: "TrialRequest", targetId: requestId }, ...(request.gymId ? [{ gymId: request.gymId, action: "gym.signup" }] : [])] },
      orderBy: { createdAt: "asc" },
      take: 50,
      select: { id: true, action: true, createdAt: true, actorUserId: true },
    });
    const actorIds = [...new Set(history.map((h) => h.actorUserId).filter((v): v is string => !!v))];
    const actors = actorIds.length ? await tx.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } }) : [];
    const nameOf = new Map(actors.map((a) => [a.id, a.name]));
    return { request, history: history.map((h) => ({ id: h.id, action: h.action, at: h.createdAt, by: h.actorUserId ? (nameOf.get(h.actorUserId) ?? null) : null })) };
  });
}

/** Private notes for the team (e.g. "called on Monday, wants a demo first"). Never emailed. */
export function saveTrialNote(adminId: string, requestId: string, note: string | null, meta: RequestMeta) {
  return withPlatformAdmin(adminId, async (tx) => {
    const { count } = await tx.trialRequest.updateMany({ where: { id: requestId }, data: { internalNote: note } });
    if (!count) throw new NotFoundError("Trial request not found.");
    await recordPlatformAudit(tx, { action: "trial_request.note", actorUserId: adminId, targetType: "TrialRequest", targetId: requestId, meta });
    return { saved: true as const };
  });
}

/**
 * Approve (or, for an approved request, send a fresh link): a new single-use link replaces any
 * earlier one. Returns the link (to copy and share another way too) and whether the email went.
 */
export async function approveTrialRequest(adminId: string, requestId: string, meta: RequestMeta) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + TRIAL_LINK_DAYS * 86_400_000);
  const req = await withPlatformAdmin(adminId, async (tx) => {
    const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "TrialRequest" WHERE id = ${requestId} FOR UPDATE`;
    if (!locked) throw new NotFoundError("Trial request not found.");
    const r = await tx.trialRequest.findUniqueOrThrow({ where: { id: requestId }, select: { status: true, email: true, gymName: true, contactName: true, plan: { select: { name: true } } } });
    if (r.status === "UNCONFIRMED") throw new ConflictError("The requester hasn't confirmed their email yet.");
    if (r.status !== "PENDING" && r.status !== "APPROVED") throw new ConflictError(r.status === "COMPLETED" ? "This gym has already been set up." : "This request was rejected.");
    const resend = r.status === "APPROVED";
    await tx.trialRequest.update({
      where: { id: requestId },
      data: { status: "APPROVED", tokenHash: hashToken(token), tokenExpiresAt: expiresAt, reminderSentAt: null, ...(resend ? {} : { reviewedById: adminId, reviewedAt: new Date() }) },
      select: { id: true },
    });
    await recordPlatformAudit(tx, { action: resend ? "trial_request.resend" : "trial_request.approve", actorUserId: adminId, targetType: "TrialRequest", targetId: requestId, metadata: { expiresAt: expiresAt.toISOString() }, meta });
    return { ...r, resend };
  });
  const link = `${appUrl()}/signup/complete/${token}`;
  const emailed = await emailApproved(req.email, req.contactName, req.gymName, req.plan.name, link);
  return { link, expiresAt, resend: req.resend, emailed, email: req.email };
}

export async function rejectTrialRequest(adminId: string, requestId: string, note: string | null, meta: RequestMeta) {
  const req = await withPlatformAdmin(adminId, async (tx) => {
    const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "TrialRequest" WHERE id = ${requestId} FOR UPDATE`;
    if (!locked) throw new NotFoundError("Trial request not found.");
    const r = await tx.trialRequest.findUniqueOrThrow({ where: { id: requestId }, select: { status: true, email: true, gymName: true, contactName: true } });
    if (r.status !== "PENDING" && r.status !== "APPROVED") {
      throw new ConflictError(r.status === "COMPLETED" ? "This gym has already been set up." : r.status === "REJECTED" ? "This request was already rejected." : "The requester hasn't confirmed their email yet.");
    }
    await tx.trialRequest.update({
      where: { id: requestId },
      data: { status: "REJECTED", decisionNote: note, tokenHash: null, tokenExpiresAt: null, reviewedById: adminId, reviewedAt: new Date() },
      select: { id: true },
    });
    await recordPlatformAudit(tx, { action: "trial_request.reject", actorUserId: adminId, targetType: "TrialRequest", targetId: requestId, metadata: { withNote: note !== null }, meta });
    return r;
  });
  const emailed = await emailRejected(req.email, req.contactName, req.gymName, note);
  return { emailed };
}

/**
 * Scheduled jobs: approved requests still not set up after REMINDER_AFTER_DAYS get one reminder
 * with a fresh link (the old one is replaced, so the plain token never needs storing).
 */
export async function sendSetupReminders(db: OwnerClient, now = new Date()) {
  const due = await db.trialRequest.findMany({
    where: { status: "APPROVED", reminderSentAt: null, reviewedAt: { lte: new Date(now.getTime() - REMINDER_AFTER_DAYS * 86_400_000) } },
    take: 100,
    select: { id: true, email: true, contactName: true, gymName: true, plan: { select: { name: true } } },
  });
  let sent = 0;
  for (const r of due) {
    const token = newToken();
    const { count } = await db.trialRequest.updateMany({
      where: { id: r.id, status: "APPROVED", reminderSentAt: null },
      data: { tokenHash: hashToken(token), tokenExpiresAt: new Date(now.getTime() + TRIAL_LINK_DAYS * 86_400_000), reminderSentAt: now },
    });
    if (!count) continue;
    await db.platformAuditLog.create({ data: { action: "trial_request.reminder", targetType: "TrialRequest", targetId: r.id } });
    if (await emailApproved(r.email, r.contactName, r.gymName, r.plan.name, `${appUrl()}/signup/complete/${token}`, true)) sent++;
  }
  return { due: due.length, sent };
}

// ─────────────────────────────── 3. Setting up ───────────────────────────────

export type SignupLink = { requestId: string; gymName: string; slug: string; timezone: string; currency: string; planName: string; contactName: string; email: string; hasAccount: boolean; expiresAt: Date };

/** What a sign-up link is for, or null if it isn't a live approved link. */
export async function getSignupLink(token: string): Promise<SignupLink | null> {
  if (token.length < 20 || token.length > 200) return null;
  const [row] = await withAnonymous((tx) =>
    tx.$queryRaw<{ id: string; gym_name: string; slug: string; timezone: string; currency: string; plan_name: string; contact_name: string; email: string; has_account: boolean; expires_at: Date }[]>`
      SELECT * FROM trial_request_for_token(${hashToken(token)})`
  );
  return row
    ? { requestId: row.id, gymName: row.gym_name, slug: row.slug, timezone: row.timezone, currency: row.currency, planName: row.plan_name, contactName: row.contact_name, email: row.email, hasAccount: row.has_account, expiresAt: row.expires_at }
    : null;
}

type GymCreated = { gym_id: string; user_id: string; trial_ends_at: Date; gym_slug: string; request_id: string };

async function complete(tx: Tx, token: string, owner: { name: string; passwordHash: string } | null, meta: RequestMeta) {
  const [row] = await tx.$queryRaw<GymCreated[]>`SELECT * FROM signup_create_gym(${hashToken(token)}, ${owner?.name ?? null}, ${owner?.passwordHash ?? null})`;
  await recordPlatformAudit(tx, {
    action: "gym.signup",
    actorUserId: row.user_id,
    gymId: row.gym_id,
    targetType: "Gym",
    targetId: row.gym_id,
    metadata: { slug: row.gym_slug, trialRequestId: row.request_id, newUser: owner !== null },
    meta,
  });
  return { gymId: row.gym_id, userId: row.user_id, slug: row.gym_slug, trialEndsAt: row.trial_ends_at };
}

async function welcome(link: SignupLink | null, created: { slug: string }) {
  if (link) await emailWelcome(link.email, link.contactName, link.gymName, created.slug);
}

/** A new owner follows the link: their account, the gym and the trial are created together. */
export async function completeSignupNewOwner(token: string, owner: { ownerName: string; password: string }, meta: RequestMeta) {
  const link = await getSignupLink(token);
  const passwordHash = await hashPassword(owner.password);
  let created: Awaited<ReturnType<typeof complete>>;
  try {
    created = await withAnonymous((tx) => complete(tx, token, { name: owner.ownerName, passwordHash }, meta));
  } catch (error) {
    friendly(error);
  }
  await welcome(link, created);
  return created;
}

/** The requester already has an account and is signed in with it. */
export async function completeSignupExistingUser(userId: string, token: string, meta: RequestMeta) {
  const link = await getSignupLink(token);
  let created: Awaited<ReturnType<typeof complete>>;
  try {
    created = await withUser(userId, (tx) => complete(tx, token, null, meta));
  } catch (error) {
    friendly(error);
  }
  await welcome(link, created);
  return created;
}
