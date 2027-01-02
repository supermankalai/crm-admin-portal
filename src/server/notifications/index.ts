import "server-only";
import { TZDate } from "@date-fns/tz";
import { OFFLINE_ALERT_AFTER_MS } from "@/domain/biometric";
import { addDays, diffDays, formatDate, formatDateTime, fromDateString, localDate, localDateTime, toDateString, type DateString } from "@/domain/dates";
import { LEAD_NOTES } from "@/domain/lead-automation";
import { formatInvoiceNumber } from "@/domain/billing";
import { billReminderStage, budgetLevel, budgetPercent, monthFirstDay, monthLastDay, monthOf } from "@/domain/expenses";
import { formatMoneyFigure } from "@/domain/money";
import {
  billDueText,
  budgetNearText,
  CLASS_REMINDER_MINUTES,
  expenseApprovalText,
  classFullText,
  classReminderText,
  dedupeKey,
  deviceOfflineText,
  deviceReviewText,
  EXPIRY_WARNING_DAYS,
  expiringText,
  freezeRequestText,
  isNearLimit,
  limitText,
  META_RECONNECT_TEXT,
  liveClassStartingText,
  livePtStartingText,
  memberExpiringText,
  overdueText,
  PAYMENT_DUE_WARNING_DAYS,
  paymentDueText,
  RECIPIENT_ROLES,
  SUBSCRIPTION_WARNING_DAYS,
  subscriptionText,
  type LimitName,
  type NotificationKind,
  type StaffAlertKind,
} from "@/domain/notifications";
import { LIVE_OPENS_MINUTES_BEFORE } from "@/domain/live";
import { leadFollowUpText, leadNewText } from "@/domain/marketing";
import type { GymRole } from "@/domain/permissions";
import {
  packageState,
  PT_LOW_CREDIT_LEVELS,
  PT_PACKAGE_EXPIRY_WARNING_DAYS,
  PT_REMINDER_MINUTES,
  ptCreditsLowMemberText,
  ptCreditsLowTrainerText,
  ptPackageExpiringText,
  ptReminderMemberText,
  ptReminderTrainerText,
} from "@/domain/pt";
import type { Tx } from "@/server/db/context";
import { followUpNow } from "@/server/services/whatsapp/lead-automation";

/**
 * Alert generation and delivery.
 *
 * generateGymNotifications() finds what needs attention in one gym: alerts for staff (by role) and
 * reminders for members with the member app (class reminders, membership ending, payment due).
 * It is idempotent — each message has a dedupe key that is unique per gym — so the scheduled job
 * and on-demand refreshes can both run it safely.
 *
 * Messages land in the in-app inbox (Notification). Push alerts are sent from those rows by the
 * push job (src/server/push), with generic lock-screen text and the recipient's preferences.
 *
 * It is written against the Prisma API with explicit gymId filters, so it works both inside
 * the app's RLS tenant context and from the jobs script (owner role, which bypasses RLS).
 */

export type OutgoingNotification = {
  gymId: string;
  recipientUserId: string;
  type: NotificationKind;
  title: string;
  body: string;
  entityType: string | null;
  entityId: string | null;
  dedupeKey: string;
};

/** A delivery channel. Push is delivered from the inbox rows by the push job. */
export interface NotificationChannel {
  readonly name: string;
  /** Deliver messages; returns how many were new (already-delivered dedupe keys are skipped). */
  send(tx: Tx, messages: OutgoingNotification[]): Promise<number>;
}

export const inAppChannel: NotificationChannel = {
  name: "in-app",
  async send(tx, messages) {
    if (messages.length === 0) return 0;
    // ON CONFLICT (gymId, dedupeKey) DO NOTHING; no RETURNING, so staff may create alerts for
    // colleagues (and members) without being able to read them back.
    const result = await tx.notification.createMany({ data: messages, skipDuplicates: true });
    return result.count;
  },
};

export function notificationChannels(): NotificationChannel[] {
  return [inAppChannel];
}

type Subject = { kind: StaffAlertKind; key: string; title: string; body: string; entityType: string | null; entityId: string | null };

const timeIn = (instant: Date, timeZone: string) => new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone }).format(instant);

export async function generateGymNotifications(tx: Tx, gymId: string, now = new Date()): Promise<{ created: number; subjects: number }> {
  const gym = await tx.gym.findUnique({
    where: { id: gymId },
    select: {
      timezone: true,
      currency: true,
      status: true,
      subscription: { select: { status: true, trialEndsAt: true, currentPeriodEnd: true, plan: { select: { name: true, maxMembers: true, maxStaff: true, maxLocations: true, featureLiveSessions: true, featureBiometricDevices: true, featureMarketing: true } } } },
    },
  });
  if (!gym || gym.status === "SUSPENDED" || gym.status === "CANCELLED") return { created: 0, subjects: 0 };
  const today = localDate(now, gym.timezone);
  const subjects: Subject[] = [];
  const direct: OutgoingNotification[] = [];

  // Member-app users, by member: only they get member reminders.
  const accounts = new Map(
    (await tx.memberAccount.findMany({ where: { gymId, status: "ACTIVE", member: { deletedAt: null } }, select: { memberId: true, userId: true } })).map((a) => [a.memberId, a.userId])
  );
  const toMember = (memberId: string, kind: NotificationKind, key: string, text: { title: string; body: string }, entityType: string, entityId: string) => {
    const userId = accounts.get(memberId);
    if (userId) direct.push({ gymId, recipientUserId: userId, type: kind, ...text, entityType, entityId, dedupeKey: dedupeKey(kind, `member:${key}`, userId) });
  };

  // Memberships ending within the warning window that have not been renewed.
  const ending = await tx.membership.findMany({
    where: {
      gymId,
      status: { in: ["ACTIVE", "FROZEN"] },
      cancelledAt: null,
      endDate: { gte: fromDateString(today), lte: fromDateString(addDays(today, EXPIRY_WARNING_DAYS)) },
      // A free trial ending is a marketing follow-up (docs/MARKETING.md), not an expiring membership.
      plan: { type: { not: "TRIAL" } },
      member: { deletedAt: null, prospect: false },
    },
    select: { id: true, memberId: true, startDate: true, endDate: true, plan: { select: { name: true } }, member: { select: { firstName: true, lastName: true } } },
    orderBy: { endDate: "asc" },
  });
  if (ending.length) {
    const later = await tx.membership.findMany({
      where: { gymId, memberId: { in: ending.map((m) => m.memberId) }, status: { not: "CANCELLED" } },
      select: { memberId: true, startDate: true },
    });
    for (const ms of ending) {
      const renewed = later.some((l) => l.memberId === ms.memberId && l.startDate > ms.startDate);
      if (renewed) continue;
      const endsOn = toDateString(ms.endDate);
      const daysLeft = diffDays(today, endsOn);
      const text = expiringText(`${ms.member.firstName} ${ms.member.lastName}`, daysLeft);
      subjects.push({ kind: "MEMBERSHIP_EXPIRING", key: ms.id, ...text, entityType: "Membership", entityId: ms.id });
      toMember(ms.memberId, "MEMBERSHIP_EXPIRING", ms.id, memberExpiringText(ms.plan.name, formatDate(endsOn), daysLeft), "Membership", ms.id);
    }
  }

  // Open invoices past their due date (staff), and due soon or overdue (the member).
  const overdue = await tx.invoice.findMany({
    where: { gymId, status: "OPEN", deletedAt: null, dueDate: { lt: fromDateString(today) }, member: { deletedAt: null } },
    select: { id: true, number: true, dueDate: true, member: { select: { firstName: true, lastName: true } } },
    orderBy: { dueDate: "asc" },
    take: 200,
  });
  for (const inv of overdue) {
    const text = overdueText(formatInvoiceNumber(inv.number), `${inv.member.firstName} ${inv.member.lastName}`, diffDays(toDateString(inv.dueDate), today));
    subjects.push({ kind: "PAYMENT_OVERDUE", key: inv.id, ...text, entityType: "Invoice", entityId: inv.id });
  }
  if (accounts.size) {
    const due = await tx.invoice.findMany({
      where: { gymId, status: "OPEN", deletedAt: null, dueDate: { lte: fromDateString(addDays(today, PAYMENT_DUE_WARNING_DAYS)) }, memberId: { in: [...accounts.keys()] } },
      select: { id: true, number: true, dueDate: true, memberId: true },
      orderBy: { dueDate: "asc" },
      take: 500,
    });
    for (const inv of due) {
      const dueOn = toDateString(inv.dueDate);
      const isOverdue = dueOn < today;
      toMember(inv.memberId, "PAYMENT_DUE", `${isOverdue ? "overdue" : "due"}:${inv.id}`, paymentDueText(formatInvoiceNumber(inv.number), formatDate(dueOn), isOverdue), "Invoice", inv.id);
    }

    // Class reminders, a couple of hours before a booked class.
    const soon = await tx.booking.findMany({
      where: {
        gymId,
        status: "BOOKED",
        memberId: { in: [...accounts.keys()] },
        session: { status: "SCHEDULED", startsAt: { gt: now, lte: new Date(now.getTime() + CLASS_REMINDER_MINUTES * 60_000) } },
      },
      select: { id: true, memberId: true, session: { select: { startsAt: true, classType: { select: { name: true } } } } },
      take: 1000,
    });
    for (const b of soon) {
      toMember(b.memberId, "CLASS_REMINDER", b.id, classReminderText(b.session.classType.name, timeIn(b.session.startsAt, gym.timezone)), "Booking", b.id);
    }
  }

  // Classes in the next 24 hours that are fully booked.
  const upcoming = await tx.classSession.findMany({
    where: { gymId, status: "SCHEDULED", startsAt: { gt: now, lte: new Date(now.getTime() + 24 * 3_600_000) } },
    select: { id: true, startsAt: true, capacity: true, classType: { select: { name: true } }, _count: { select: { bookings: { where: { status: "BOOKED" } } } } },
  });
  for (const s of upcoming) {
    if (s._count.bookings >= s.capacity) {
      subjects.push({ kind: "CLASS_FULL", key: s.id, ...classFullText(s.classType.name, formatDateTime(s.startsAt, gym.timezone)), entityType: "ClassSession", entityId: s.id });
    }
  }

  await personalTraining(tx, gymId, gym.timezone, today, now, toMember, direct);
  if (gym.subscription?.plan.featureLiveSessions) await liveStarting(tx, gymId, gym.timezone, now, toMember, direct);
  if (gym.subscription?.plan.featureBiometricDevices) await deviceAlerts(tx, gymId, gym.timezone, now, subjects);
  await freezeRequestAlerts(tx, gymId, subjects);
  await expenseAlerts(tx, gymId, today, gym.currency, subjects);
  if (gym.subscription?.plan.featureMarketing) {
    await leadAlerts(tx, gymId, gym.timezone, today, now, direct);
    await metaAlerts(tx, gymId, direct);
  }

  // The gym's own platform subscription or trial ending soon.
  const sub = gym.subscription;
  if (sub && (sub.status === "TRIALING" || sub.status === "ACTIVE")) {
    const trial = sub.status === "TRIALING";
    const endsOn = localDate(trial && sub.trialEndsAt ? sub.trialEndsAt : sub.currentPeriodEnd, gym.timezone);
    const daysLeft = diffDays(today, endsOn);
    if (daysLeft >= 0 && daysLeft <= SUBSCRIPTION_WARNING_DAYS) {
      subjects.push({ kind: "SUBSCRIPTION_EXPIRING", key: `${sub.status}:${endsOn}`, ...subscriptionText(sub.plan.name, daysLeft, trial), entityType: "GymSubscription", entityId: null });
    }
  }

  // Plan limits nearly used up (one alert per limit, level and month).
  if (sub) {
    const usage: [LimitName, number, number][] = [
      ["members", await tx.member.count({ where: { gymId, deletedAt: null, prospect: false } }), sub.plan.maxMembers],
      ["staff", await tx.staffMember.count({ where: { gymId, status: "ACTIVE" } }), sub.plan.maxStaff],
      ["locations", await tx.location.count({ where: { gymId, isActive: true } }), sub.plan.maxLocations],
    ];
    for (const [kind, used, max] of usage) {
      if (isNearLimit(used, max)) subjects.push({ kind: "PLAN_LIMIT_NEAR", key: `${kind}:${max}:${today.slice(0, 7)}`, ...limitText(kind, used, max), entityType: "PlatformPlan", entityId: null });
    }
  }

  if (subjects.length === 0 && direct.length === 0) return { created: 0, subjects: 0 };

  const staff = subjects.length ? await tx.staffMember.findMany({ where: { gymId, status: "ACTIVE" }, select: { userId: true, role: true } }) : [];
  const messages: OutgoingNotification[] = [...direct];
  for (const s of subjects) {
    const roles: readonly GymRole[] = RECIPIENT_ROLES[s.kind];
    for (const person of staff.filter((p) => roles.includes(p.role))) {
      messages.push({
        gymId,
        recipientUserId: person.userId,
        type: s.kind,
        title: s.title,
        body: s.body,
        entityType: s.entityType,
        entityId: s.entityId,
        dedupeKey: dedupeKey(s.kind, s.key, person.userId),
      });
    }
  }

  let created = 0;
  for (const channel of notificationChannels()) {
    const n = await channel.send(tx, messages);
    if (channel === inAppChannel) created = n;
  }
  return { created, subjects: subjects.length + direct.length };
}

type ToMember = (memberId: string, kind: NotificationKind, key: string, text: { title: string; body: string }, entityType: string, entityId: string) => void;

/**
 * Online classes and PT sessions whose call has just opened (10 minutes before the start): the
 * booked members, the PT client and the trainer are told to join. Once per person per session.
 */
async function liveStarting(tx: Tx, gymId: string, timezone: string, now: Date, toMember: ToMember, direct: OutgoingNotification[]) {
  const toStaff = (userId: string, kind: NotificationKind, key: string, text: { title: string; body: string }, entityType: string, entityId: string) =>
    direct.push({ gymId, recipientUserId: userId, type: kind, ...text, entityType, entityId, dedupeKey: dedupeKey(kind, `staff:${key}`, userId) });
  const opening = { status: "SCHEDULED" as const, deliveryMode: { not: "IN_PERSON" as const }, startsAt: { gt: now, lte: new Date(now.getTime() + LIVE_OPENS_MINUTES_BEFORE * 60_000) } };

  const classes = await tx.classSession.findMany({
    where: { gymId, ...opening },
    select: { id: true, startsAt: true, classType: { select: { name: true } }, trainer: { select: { userId: true, status: true } }, bookings: { where: { status: "BOOKED" }, select: { memberId: true } } },
    take: 200,
  });
  for (const c of classes) {
    const time = timeIn(c.startsAt, timezone);
    for (const b of c.bookings) toMember(b.memberId, "LIVE_CLASS_STARTING", c.id, liveClassStartingText(c.classType.name, time, false), "ClassSession", c.id);
    if (c.trainer.status === "ACTIVE") toStaff(c.trainer.userId, "LIVE_CLASS_STARTING", c.id, liveClassStartingText(c.classType.name, time, true), "ClassSession", c.id);
  }

  const pts = await tx.trainingSession.findMany({
    where: { gymId, ...opening, member: { deletedAt: null } },
    select: { id: true, memberId: true, startsAt: true, member: { select: { firstName: true, lastName: true } }, trainer: { select: { userId: true, status: true, user: { select: { name: true } } } } },
    take: 500,
  });
  for (const s of pts) {
    const time = timeIn(s.startsAt, timezone);
    toMember(s.memberId, "LIVE_PT_STARTING", s.id, livePtStartingText(s.trainer.user.name, time, false), "TrainingSession", s.id);
    if (s.trainer.status === "ACTIVE") toStaff(s.trainer.userId, "LIVE_PT_STARTING", s.id, livePtStartingText(`${s.member.firstName} ${s.member.lastName}`, time, true), "TrainingSession", s.id);
  }
}

/**
 * Personal training: a reminder before each PT session (to the member and the trainer), and
 * packages running low or about to expire (to the member, and the trainer so they can talk
 * about renewing). Each alert once per session, package and level.
 */
async function personalTraining(tx: Tx, gymId: string, timezone: string, today: DateString, now: Date, toMember: ToMember, direct: OutgoingNotification[]) {
  const toStaff = (userId: string, kind: NotificationKind, key: string, text: { title: string; body: string }, entityType: string, entityId: string) =>
    direct.push({ gymId, recipientUserId: userId, type: kind, ...text, entityType, entityId, dedupeKey: dedupeKey(kind, `staff:${key}`, userId) });
  const name = (m: { firstName: string; lastName: string }) => `${m.firstName} ${m.lastName}`;

  const soon = await tx.trainingSession.findMany({
    where: { gymId, status: "SCHEDULED", startsAt: { gt: now, lte: new Date(now.getTime() + PT_REMINDER_MINUTES * 60_000) }, member: { deletedAt: null } },
    select: { id: true, memberId: true, startsAt: true, member: { select: { firstName: true, lastName: true } }, trainer: { select: { userId: true, status: true, user: { select: { name: true } } } } },
    take: 1000,
  });
  for (const s of soon) {
    const time = timeIn(s.startsAt, timezone);
    toMember(s.memberId, "PT_SESSION_REMINDER", s.id, ptReminderMemberText(s.trainer.user.name, time), "TrainingSession", s.id);
    if (s.trainer.status === "ACTIVE") toStaff(s.trainer.userId, "PT_SESSION_REMINDER", s.id, ptReminderTrainerText(name(s.member), time), "TrainingSession", s.id);
  }

  // Live packages (not cancelled, not expired) with their credits.
  const live = await tx.ptPackagePurchase.findMany({
    where: { gymId, cancelledAt: null, expiresOn: { gte: fromDateString(today) }, member: { deletedAt: null } },
    select: { id: true, name: true, memberId: true, trainerId: true, sessionsTotal: true, startsOn: true, expiresOn: true, member: { select: { firstName: true, lastName: true } } },
    take: 2000,
  });
  if (!live.length) return;
  const used = new Map(
    (
      await tx.trainingSession.groupBy({ by: ["purchaseId"], where: { purchaseId: { in: live.map((p) => p.id) }, status: { in: ["SCHEDULED", "COMPLETED", "NO_SHOW"] } }, _count: { _all: true } })
    ).map((r) => [r.purchaseId as string, r._count._all])
  );
  // Who coaches whom (for the trainer's copy): the package's own trainer, or the member's trainers.
  const links = await tx.trainerClient.findMany({
    where: { gymId, memberId: { in: [...new Set(live.map((p) => p.memberId))] }, trainer: { status: "ACTIVE" } },
    select: { memberId: true, trainerId: true, trainer: { select: { userId: true } } },
  });
  const trainerUsers = new Map<string, string>(links.map((l) => [l.trainerId, l.trainer.userId]));
  for (const p of live) {
    const { state, remaining } = packageState({ sessionsTotal: p.sessionsTotal, startsOn: toDateString(p.startsOn), expiresOn: toDateString(p.expiresOn), cancelledAt: null }, used.get(p.id) ?? 0, today);
    if (state === "upcoming") continue;
    const coaches = p.trainerId ? [p.trainerId] : links.filter((l) => l.memberId === p.memberId).map((l) => l.trainerId);
    if ((PT_LOW_CREDIT_LEVELS as readonly number[]).includes(remaining)) {
      toMember(p.memberId, "PT_CREDITS_LOW", `${p.id}:${remaining}`, ptCreditsLowMemberText(p.name, remaining), "PtPackagePurchase", p.id);
      for (const t of coaches) {
        const userId = trainerUsers.get(t);
        if (userId) toStaff(userId, "PT_CREDITS_LOW", `${p.id}:${remaining}`, ptCreditsLowTrainerText(name(p.member), remaining), "PtPackagePurchase", p.id);
      }
    }
    const endsOn = toDateString(p.expiresOn);
    if (remaining > 0 && diffDays(today, endsOn) <= PT_PACKAGE_EXPIRY_WARNING_DAYS) {
      toMember(p.memberId, "PT_PACKAGE_EXPIRING", `${p.id}:expiring`, ptPackageExpiringText(p.name, remaining, formatDate(endsOn)), "PtPackagePurchase", p.id);
    }
  }
}

/**
 * Attendance devices: one silent for 30 minutes while its location has been open at least that long
 * (once per outage), and a large batch of removals waiting for an owner to confirm it.
 */
async function deviceAlerts(tx: Tx, gymId: string, timeZone: string, now: Date, subjects: Subject[]) {
  const devices = await tx.accessDevice.findMany({
    where: { gymId, isActive: true },
    select: { id: true, name: true, lastSeenAt: true, removalHeldAt: true, removalHeldCount: true, location: { select: { openingHours: { select: { dayOfWeek: true, openMinute: true, closeMinute: true, isClosed: true } } } } },
  });
  const local = new TZDate(now.getTime(), timeZone);
  const minute = local.getHours() * 60 + local.getMinutes();
  const settle = OFFLINE_ALERT_AFTER_MS / 60_000;
  for (const d of devices) {
    const hours = d.location.openingHours.find((h) => h.dayOfWeek === local.getDay());
    const open = !!hours && !hours.isClosed && minute >= hours.openMinute + settle && minute < hours.closeMinute;
    if (open && d.lastSeenAt && now.getTime() - d.lastSeenAt.getTime() > OFFLINE_ALERT_AFTER_MS) {
      subjects.push({ kind: "DEVICE_OFFLINE", key: `${d.id}:${d.lastSeenAt.toISOString()}`, ...deviceOfflineText(d.name, formatDateTime(d.lastSeenAt, timeZone)), entityType: "AccessDevice", entityId: d.id });
    }
    if (d.removalHeldAt) {
      subjects.push({ kind: "DEVICE_REVIEW", key: `${d.id}:${d.removalHeldAt.toISOString()}`, ...deviceReviewText(d.name, d.removalHeldCount ?? 0), entityType: "AccessDevice", entityId: d.id });
    }
  }
}

/**
 * Leads (docs/MARKETING.md D7, D16): a new lead to whoever it's assigned to (owners and managers
 * when nobody is), a follow-up when it falls due, and a follow-up set automatically when a free
 * trial ends: "Missed trial" if they never came, "ask about joining" if they did. Each once.
 */
/** Meta stopped accepting the gym's token: tell owners and managers once per status change. */
/** A member asked to freeze: owners and managers, once per request, until someone answers it. */
async function freezeRequestAlerts(tx: Tx, gymId: string, subjects: Subject[]) {
  const waiting = await tx.freezeRequest.findMany({
    where: { gymId, status: "PENDING", member: { deletedAt: null } },
    orderBy: { createdAt: "asc" },
    take: 50,
    select: { id: true, startDate: true, days: true, member: { select: { firstName: true, lastName: true } } },
  });
  for (const r of waiting) {
    const name = `${r.member.firstName} ${r.member.lastName}`.trim();
    subjects.push({ kind: "FREEZE_REQUEST", key: r.id, ...freezeRequestText(name, r.days, formatDate(toDateString(r.startDate))), entityType: "FreezeRequest", entityId: r.id });
  }
}

/**
 * Expenses, to owners (docs/superpowers/plans/2027-01-02-expenses.md): an expense waiting for approval
 * (once each), a bill due in the next 3 days and on the day (each stage once), and a category at 80%
 * and 100% of its monthly budget (each level once a month). The last two follow the gym's switches.
 */
async function expenseAlerts(tx: Tx, gymId: string, today: DateString, currency: string, subjects: Subject[]) {
  const money = (minor: number) => formatMoneyFigure(minor, currency);
  const waiting = await tx.expense.findMany({
    where: { gymId, status: "PENDING" },
    orderBy: { createdAt: "asc" },
    take: 50,
    select: { id: true, title: true, amountMinor: true, category: { select: { name: true } }, addedBy: { select: { user: { select: { name: true } } } } },
  });
  for (const e of waiting) subjects.push({ kind: "EXPENSE_APPROVAL", key: e.id, ...expenseApprovalText(e.addedBy?.user.name ?? "Someone", money(e.amountMinor), e.title ?? e.category.name), entityType: "Expense", entityId: e.id });

  const rules = await tx.expenseSettings.findUnique({ where: { gymId }, select: { billReminders: true, budgetAlerts: true } });
  if (rules?.billReminders ?? true) {
    const dues = await tx.expenseBillDue.findMany({
      where: { gymId, status: "OPEN", dueOn: { gte: fromDateString(today), lte: fromDateString(addDays(today, 3)) }, bill: { stoppedAt: null } },
      take: 50,
      select: { id: true, dueOn: true, amountMinor: true, paidMinor: true, bill: { select: { name: true, amountMinor: true } } },
    });
    for (const d of dues) {
      const dueOn = toDateString(d.dueOn);
      const stage = billReminderStage(dueOn, today);
      if (!stage) continue;
      const amount = d.amountMinor ?? d.bill.amountMinor;
      subjects.push({ kind: "BILL_DUE", key: `${d.id}:${stage}`, ...billDueText(d.bill.name, amount === null ? null : money(amount - d.paidMinor), formatDate(dueOn), stage), entityType: "ExpenseBillDue", entityId: d.id });
    }
  }
  if (rules?.budgetAlerts ?? true) {
    const month = monthOf(today);
    const cats = await tx.expenseCategory.findMany({ where: { gymId, archivedAt: null, countsAs: "RUNNING", monthlyBudgetMinor: { gt: 0 } }, select: { id: true, name: true, monthlyBudgetMinor: true } });
    if (cats.length) {
      const spent = await tx.expense.groupBy({
        by: ["categoryId"],
        where: { gymId, status: "APPROVED", categoryId: { in: cats.map((c) => c.id) }, spentOn: { gte: fromDateString(monthFirstDay(month)), lte: fromDateString(monthLastDay(month)) } },
        _sum: { amountMinor: true },
      });
      const by = new Map(spent.map((s) => [s.categoryId, s._sum.amountMinor ?? 0]));
      for (const c of cats) {
        const used = by.get(c.id) ?? 0;
        const level = budgetLevel(used, c.monthlyBudgetMinor);
        if (!level) continue;
        subjects.push({ kind: "BUDGET_NEAR", key: `${c.id}:${month}:${level}`, ...budgetNearText(c.name, money(c.monthlyBudgetMinor!), budgetPercent(used, c.monthlyBudgetMinor) ?? 0, level), entityType: "ExpenseCategory", entityId: c.id });
      }
    }
  }
}

async function metaAlerts(tx: Tx, gymId: string, direct: OutgoingNotification[]) {
  const conn = await tx.metaConnection.findUnique({ where: { gymId }, select: { id: true, status: true, statusChangedAt: true } });
  if (conn?.status !== "NEEDS_RECONNECT") return;
  const staff = await tx.staffMember.findMany({ where: { gymId, status: "ACTIVE", role: { in: ["OWNER", "MANAGER"] } }, select: { userId: true } });
  for (const { userId } of staff) {
    direct.push({
      gymId,
      recipientUserId: userId,
      type: "META_RECONNECT",
      ...META_RECONNECT_TEXT,
      entityType: "MetaConnection",
      entityId: conn.id,
      dedupeKey: dedupeKey("META_RECONNECT", `meta-reconnect:${conn.id}:${conn.statusChangedAt.getTime()}`, userId),
    });
  }
}

/**
 * Came for the trial but hasn't joined: two days after the visit, from 10:00, a call task while the trial
 * still runs (follow-ups part 2). Once per trial membership: staff clearing it doesn't bring it back, and a
 * lead with a follow-up already set is left alone.
 */
async function cameForTrialTasks(tx: Tx, gymId: string, timeZone: string, today: DateString, now: Date) {
  if (now < localDateTime(today, "10:00", timeZone)) return;
  const visited = await tx.lead.findMany({
    where: { gymId, stage: "TRIAL_VISITED", nextFollowUpAt: null, trialMembershipId: { not: null }, trialVisitedAt: { lt: new Date(now.getTime() - 24 * 3_600_000) } },
    select: { id: true, trialMembershipId: true, trialVisitedAt: true },
    take: 2000,
  });
  const due = visited.filter((l) => addDays(localDate(l.trialVisitedAt!, timeZone), 2) <= today);
  if (!due.length) return;
  const running = new Set(
    (
      await tx.membership.findMany({
        where: { gymId, id: { in: due.map((l) => l.trialMembershipId!) }, status: { not: "CANCELLED" }, endDate: { gte: fromDateString(today) } },
        select: { id: true },
      })
    ).map((m) => m.id)
  );
  const candidates = due.filter((l) => running.has(l.trialMembershipId!));
  if (!candidates.length) return;
  const done = await tx.leadActivity.findMany({ where: { gymId, leadId: { in: candidates.map((l) => l.id) }, kind: "FOLLOW_UP_SET", automatic: true }, select: { leadId: true, data: true } });
  for (const l of candidates) {
    const data = { task: "came_for_trial", membershipId: l.trialMembershipId };
    if (done.some((a) => a.leadId === l.id && (a.data as typeof data | null)?.task === data.task && (a.data as typeof data | null)?.membershipId === data.membershipId)) continue;
    await followUpNow(tx, gymId, l.id, LEAD_NOTES.cameForTrial, now, { onlyIfNone: true, data });
  }
}

async function leadAlerts(tx: Tx, gymId: string, timeZone: string, today: DateString, now: Date, direct: OutgoingNotification[]) {
  const OPEN_TRIAL = ["TRIAL_BOOKED", "TRIAL_VISITED"] as const;
  // Trials that have ended: set the follow-up (once per trial membership).
  const ended = await tx.lead.findMany({
    where: { gymId, stage: { in: [...OPEN_TRIAL] }, trialMembershipId: { not: null } },
    select: { id: true, stage: true, trialMembershipId: true },
    take: 2000,
  });
  if (ended.length) {
    const finished = new Set(
      (
        await tx.membership.findMany({
          where: { gymId, id: { in: ended.map((l) => l.trialMembershipId!) }, status: { not: "CANCELLED" }, endDate: { lt: fromDateString(today) } },
          select: { id: true },
        })
      ).map((m) => m.id)
    );
    const candidates = ended.filter((l) => finished.has(l.trialMembershipId!));
    if (candidates.length) {
      const noted = await tx.leadActivity.findMany({ where: { gymId, leadId: { in: candidates.map((l) => l.id) }, kind: "TRIAL_ENDED" }, select: { leadId: true, data: true } });
      for (const l of candidates) {
        if (noted.some((a) => a.leadId === l.id && (a.data as { membershipId?: string } | null)?.membershipId === l.trialMembershipId)) continue;
        const missed = l.stage === "TRIAL_BOOKED";
        const note = missed ? "Missed trial — call them" : "Trial ended — ask about joining";
        await tx.lead.updateMany({ where: { id: l.id, gymId }, data: { nextFollowUpAt: now, nextFollowUpNote: note, followUpNotifiedAt: null } });
        await tx.leadActivity.createMany({
          data: [{ gymId, leadId: l.id, kind: "TRIAL_ENDED", automatic: true, body: missed ? "Free trial ended without a visit" : "Free trial ended", data: { membershipId: l.trialMembershipId } }],
        });
      }
    }
  }

  await cameForTrialTasks(tx, gymId, timeZone, today, now);

  const fresh = await tx.lead.findMany({
    where: { gymId, newNotifiedAt: null, stage: { in: ["NEW", "CONTACTED", ...OPEN_TRIAL] } },
    select: { id: true, firstName: true, lastName: true, source: true, assignedToStaffId: true },
    take: 500,
  });
  const due = await tx.lead.findMany({
    where: { gymId, followUpNotifiedAt: null, nextFollowUpAt: { lte: now }, stage: { in: ["NEW", "CONTACTED", ...OPEN_TRIAL] } },
    select: { id: true, firstName: true, lastName: true, nextFollowUpAt: true, nextFollowUpNote: true, assignedToStaffId: true },
    take: 500,
  });
  if (!fresh.length && !due.length) return;

  const staff = await tx.staffMember.findMany({ where: { gymId, status: "ACTIVE" }, select: { id: true, userId: true, role: true } });
  const recipients = (assignedTo: string | null) => {
    const assignee = assignedTo ? staff.find((p) => p.id === assignedTo) : undefined;
    return assignee ? [assignee.userId] : staff.filter((p) => p.role === "OWNER" || p.role === "MANAGER").map((p) => p.userId);
  };
  const name = (l: { firstName: string; lastName: string }) => `${l.firstName} ${l.lastName}`.trim();
  for (const l of fresh) {
    for (const userId of recipients(l.assignedToStaffId)) {
      direct.push({ gymId, recipientUserId: userId, type: "LEAD_NEW", ...leadNewText(name(l), l.source), entityType: "Lead", entityId: l.id, dedupeKey: dedupeKey("LEAD_NEW", `lead:${l.id}`, userId) });
    }
  }
  for (const l of due) {
    for (const userId of recipients(l.assignedToStaffId)) {
      direct.push({
        gymId,
        recipientUserId: userId,
        type: "LEAD_FOLLOW_UP_DUE",
        ...leadFollowUpText(name(l), l.nextFollowUpNote ?? "Follow up"),
        entityType: "Lead",
        entityId: l.id,
        dedupeKey: dedupeKey("LEAD_FOLLOW_UP_DUE", `lead:${l.id}:${l.nextFollowUpAt!.toISOString()}`, userId),
      });
    }
  }
  if (fresh.length) await tx.lead.updateMany({ where: { gymId, id: { in: fresh.map((l) => l.id) } }, data: { newNotifiedAt: now } });
  if (due.length) await tx.lead.updateMany({ where: { gymId, id: { in: due.map((l) => l.id) } }, data: { followUpNotifiedAt: now } });
}
