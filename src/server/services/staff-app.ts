import "server-only";
import { canExceedDiscountLimit, formatInvoiceNumber } from "@/domain/billing";
import { duesReminder, type DuesView } from "@/domain/dues";
import { addDays, dayBounds, fromDateString, isDateString, toDateString } from "@/domain/dates";
import { formatMemberNumber } from "@/domain/member-search";
import type { MemberInput } from "@/lib/validation/members";
import type { ExtendMembershipInput, SellMembershipInput, TransferMembershipInput, UpgradeMembershipInput } from "@/lib/validation/payments";
import { NotFoundError, ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, assertWritable, hasPermission, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { recordPayment } from "./billing/payments";
import { listInvoices } from "./billing/queries";
import { saleAudience, sellMembership } from "./billing/sell";
import { extendMembership, extendOptions } from "./members/extend";
import { listPlanOffers } from "./plan-offers";
import { listDues } from "./billing/dues";
import { transferMembership, transferOptions, upgradeMembership, upgradeOptions } from "./members/plan-change";
import { canMarkAttendance } from "@/domain/classes";
import { getSession, ownSessionsOnly } from "./classes/sessions";
import { getDashboard } from "./dashboard";
import { followUpSummary } from "./marketing/follow-ups";
import { listMembershipPlans } from "./membership-plans";
import { createMember } from "./members/commands";
import { listMembers } from "./members/list";
import { getMemberProfile } from "./members/profile";
import { todayFor } from "./members/shared";
import { pendingFreezeRequests } from "./members/freeze-requests";
import { doorRange } from "@/domain/door-log";
import { formatMoneyWhole } from "@/domain/money";
import { doorSummary, listDoorLog } from "./door-log";

/**
 * The staff side of the mobile app: thin adapters over the same services the web portal uses
 * (permissions, plan limits, encryption, audit all happen there). Writes also check that the gym
 * isn't read-only, as the web's action wrapper does.
 */

const iso = (d: Date) => d.toISOString();

// ─────────────────────────────── Dashboard & alerts ───────────────────────────────

async function sessionsBetween(ctx: TenantContext, from: Date, to: Date) {
  return inTenant(ctx, async (tx) => {
    const rows = await tx.classSession.findMany({
      where: { startsAt: { gte: from, lt: to }, ...(ownSessionsOnly(ctx) ? { trainerId: ctx.staffId ?? "__none__" } : {}) },
      orderBy: { startsAt: "asc" },
      select: {
        id: true,
        startsAt: true,
        endsAt: true,
        status: true,
        capacity: true,
        classType: { select: { name: true, color: true } },
        room: { select: { name: true, location: { select: { name: true } } } },
        trainer: { select: { user: { select: { name: true } } } },
        bookings: { where: { status: { in: ["BOOKED", "ATTENDED", "NO_SHOW", "WAITLISTED"] } }, select: { status: true } },
      },
    });
    return rows.map((s) => ({
      id: s.id,
      startsAt: iso(s.startsAt),
      endsAt: iso(s.endsAt),
      status: s.status,
      className: s.classType.name,
      classColor: s.classType.color,
      trainer: s.trainer.user.name,
      room: s.room?.name ?? "Online",
      location: s.room?.location.name ?? "Online",
      capacity: s.capacity,
      booked: s.bookings.filter((b) => b.status !== "WAITLISTED").length,
      waitlisted: s.bookings.filter((b) => b.status === "WAITLISTED").length,
    }));
  });
}

async function overdueSummary(ctx: TenantContext) {
  if (!hasPermission(ctx, "payments.view")) return null;
  const today = todayFor(ctx);
  return inTenant(ctx, async (tx) => {
    const agg = await tx.invoice.aggregate({
      where: { status: "OPEN", deletedAt: null, dueDate: { lt: fromDateString(today) } },
      _count: { _all: true },
      _sum: { totalMinor: true, amountPaidMinor: true },
    });
    return { count: agg._count._all, totalMinor: (agg._sum.totalMinor ?? 0) - (agg._sum.amountPaidMinor ?? 0) };
  });
}

type DoorArrival = Awaited<ReturnType<typeof getDashboard>>["atTheDoor"][number];

/** The one thing to say at the counter, as on the web's At the door card. */
function arrivalNote(a: DoorArrival, currency: string): { text: string; tone: "warn" | "muted" } {
  if (a.flag === "trial") return { text: "Trial visit", tone: "muted" };
  if (a.flag === "overdue" && a.amountDue !== null) return { text: `Owes ${formatMoneyWhole(a.amountDue, currency)}`, tone: "warn" };
  if (a.flag === "ending" && a.daysLeft !== null) return { text: a.daysLeft <= 0 ? "Ends today" : a.daysLeft === 1 ? "Ends tomorrow" : `Ends in ${a.daysLeft} days`, tone: "warn" };
  if (a.plan !== null && a.daysLeft !== null) return { text: a.renewed ? "Renewed" : `${a.daysLeft} ${a.daysLeft === 1 ? "day" : "days"} left`, tone: "muted" };
  return { text: "No paid plan today", tone: "warn" };
}

export async function staffDashboard(ctx: TenantContext) {
  const d = await getDashboard(ctx);
  const day = dayBounds(d.today, ctx.gym.timezone);
  const classes = await sessionsBetween(ctx, day.start, day.end);
  return {
    today: d.today,
    checkInsToday: d.checkInsToday,
    activeMembers: d.activeMembers,
    newThisMonth: d.newThisMonth,
    currency: ctx.gym.currency,
    revenue: d.revenue ? { todayMinor: d.revenue.today, monthMinor: d.revenue.month } : null,
    expiring: d.expiring.map((e) => ({ memberId: e.memberId, name: e.name, plan: e.plan, endDate: e.endDate })),
    overdue: await overdueSummary(ctx),
    followUps: await followUpSummary(ctx),
    atTheDoor: hasPermission(ctx, "checkin.perform") ? d.atTheDoor.map((a) => ({ memberId: a.memberId, name: a.name, at: iso(a.at), note: arrivalNote(a, ctx.gym.currency) })) : null,
    todaysClasses: classes.map((c) => ({ id: c.id, startsAt: c.startsAt, className: c.className, classColor: c.classColor, trainer: c.trainer, room: c.room, capacity: c.capacity, booked: c.booked, waitlisted: c.waitlisted, status: c.status })),
  };
}

export async function staffAlerts(ctx: TenantContext) {
  const freezeRequests = hasPermission(ctx, "members.edit") ? await pendingFreezeRequests(ctx) : null;
  assertCan(ctx, "dashboard.view");
  const d = await getDashboard(ctx);
  let overdue: { invoiceId: string; number: string; memberId: string; memberName: string; dueDate: string; outstandingMinor: number }[] | null = null;
  if (hasPermission(ctx, "payments.view")) {
    const r = await listInvoices(ctx, { status: "overdue", page: 1 });
    overdue = r.rows.map((i) => ({
      invoiceId: i.id,
      number: formatInvoiceNumber(i.number),
      memberId: i.member.id,
      memberName: `${i.member.firstName} ${i.member.lastName}`,
      dueDate: typeof i.dueDate === "string" ? i.dueDate : toDateString(i.dueDate),
      outstandingMinor: i.totalMinor - i.amountPaidMinor,
    }));
  }
  const now = new Date();
  const week = await sessionsBetween(ctx, now, new Date(now.getTime() + 7 * 86_400_000));
  return {
    currency: ctx.gym.currency,
    expiring: d.expiring.map((e) => ({ memberId: e.memberId, name: e.name, plan: e.plan, endDate: e.endDate })),
    overdue,
    fullClasses: week
      .filter((c) => c.status === "SCHEDULED" && c.booked >= c.capacity)
      .map((c) => ({ sessionId: c.id, className: c.className, startsAt: c.startsAt, capacity: c.capacity, waitlisted: c.waitlisted })),
    freezeRequests,
  };
}

// ─────────────────────────────── Members ───────────────────────────────

export async function staffMembers(ctx: TenantContext, query: { q?: string; status?: "active" | "frozen" | "expired" | "none" | "ending"; cursor?: string }) {
  const page = query.cursor ? Number(query.cursor) : 1;
  const r = await listMembers(ctx, { q: query.q || undefined, status: query.status, page });
  return {
    total: r.total,
    nextCursor: r.page < r.pageCount ? String(r.page + 1) : null,
    items: r.rows.map((m) => ({
      id: m.id,
      memberNumber: formatMemberNumber(m.memberNumber),
      name: m.name,
      phone: m.phone,
      status: m.status,
      planName: m.planName,
      endDate: m.endDate,
      lastVisit: m.lastVisit ? iso(m.lastVisit) : null,
    })),
  };
}

export async function staffMemberProfile(ctx: TenantContext, memberId: string) {
  const p = await getMemberProfile(ctx, memberId);
  const account = await inTenant(ctx, (tx) => tx.memberAccount.findUnique({ where: { memberId }, select: { status: true } }));
  const writable = ctx.access.writable && !ctx.supportSessionId;
  const today = todayFor(ctx);
  return {
    member: {
      id: p.member.id,
      memberNumber: formatMemberNumber(p.member.memberNumber),
      name: `${p.member.firstName} ${p.member.lastName}`,
      email: p.member.email,
      phone: p.member.phone,
      address: p.member.address,
      emergencyContact: p.member.emergencyContact?.name ? { name: p.member.emergencyContact.name, phone: p.member.emergencyContact.phone ?? null, relation: p.member.emergencyContact.relation ?? null } : null,
      joinedAt: iso(p.member.joinedAt),
    },
    status: p.status,
    memberships: p.memberships.map((m) => {
      // Same rule as the web: only the membership in use today (not frozen, not being cancelled).
      const changeable = writable && m.state === "active" && !m.cancelledAt && hasPermission(ctx, "payments.record");
      return {
        id: m.id,
        planName: m.planName,
        state: m.state,
        startDate: m.startDate,
        endDate: m.endDate,
        classCreditsRemaining: m.classCreditsRemaining,
        endReason: m.endReason,
        canUpgrade: changeable && m.canUpgrade,
        canTransfer: changeable && m.canTransfer && hasPermission(ctx, "members.edit"),
        bonusDays: m.bonusDays,
        canExtend: writable && m.canExtend && hasPermission(ctx, "payments.record"),
      };
    }),
    visits: p.visits,
    recentCheckIns: p.checkIns.slice(0, 10).map((c) => ({ id: c.id, checkedInAt: iso(c.checkedInAt), allowed: c.result === "ALLOWED", location: c.location.name })),
    payments: p.permissions.canSeePayments
      ? p.payments.slice(0, 20).map((x) => ({ id: x.id, receivedAt: iso(x.receivedAt), amountMinor: x.amountMinor, refundedMinor: x.refundedMinor, method: x.method, invoiceNumber: x.invoice ? formatInvoiceNumber(x.invoice.number) : null }))
      : null,
    openInvoices: p.permissions.canSeePayments
      ? p.openInvoices.map((i) => {
          const dueDate = toDateString(i.dueDate);
          return { id: i.id, number: formatInvoiceNumber(i.number), description: null, dueDate, totalMinor: i.totalMinor, amountPaidMinor: i.amountPaidMinor, overdue: dueDate < today && i.amountPaidMinor < i.totalMinor };
        })
      : null,
    appAccount: account ? { status: account.status } : null,
    currency: ctx.gym.currency,
    can: {
      recordPayment: writable && hasPermission(ctx, "payments.record"),
      sellMembership: writable && hasPermission(ctx, "payments.record"),
      inviteToApp: writable && hasPermission(ctx, "members.editContact") && !!ctx.plan?.features.memberApp && account?.status !== "ACTIVE",
    },
  };
}

export async function staffCreateMember(ctx: TenantContext, input: MemberInput, meta: RequestMeta) {
  assertWritable(ctx);
  const r = await createMember(ctx, input, meta);
  return { memberId: r.id, memberNumber: formatMemberNumber(r.memberNumber) };
}

// ─────────────────────────────── Payments ───────────────────────────────

export async function staffPlans(ctx: TenantContext, query: { memberId?: string } = {}) {
  const [plans, offers, audience] = await Promise.all([
    listMembershipPlans(ctx),
    listPlanOffers(ctx),
    query.memberId && hasPermission(ctx, "payments.record") ? saleAudience(ctx, query.memberId).catch(() => null) : Promise.resolve(null),
  ]);
  const active = plans.filter((p) => p.isActive);
  return {
    currency: ctx.gym.currency,
    taxRateBps: ctx.gym.taxRateBps,
    plans: active.map((p) => ({
      id: p.id,
      name: p.name,
      type: p.type,
      priceMinor: p.priceMinor,
      durationDays: p.durationDays,
      classCredits: p.classCredits,
      maxDiscountPct: p.maxDiscountPct,
      allowCustomExtend: p.allowCustomExtend,
      extendMinMonthMinor: p.extendMinMonthMinor,
    })),
    canExceedDiscount: canExceedDiscountLimit(ctx.role),
    offers: offers
      .filter((o) => o.status === "on" && active.some((p) => p.id === o.planId) && o.audiences.some((a) => a !== "EXTENDING"))
      .map((o) => ({ id: o.id, planId: o.planId, name: o.name, extraCount: o.extraCount, extraUnit: o.extraUnit, extraPriceMinor: o.extraPriceMinor, audiences: o.audiences, endsOn: o.endsOn })),
    audience,
  };
}

export async function staffExtendOptions(ctx: TenantContext, membershipId: string) {
  const o = await extendOptions(ctx, membershipId);
  return {
    currency: ctx.gym.currency,
    taxRateBps: o.taxRateBps,
    today: o.today,
    member: { id: o.member.id, name: o.member.name },
    membership: o.membership,
    plan: o.plan,
    offers: o.offers,
    canGoBelowMinimum: o.canGoBelowMinimum,
    blocked: o.blocked,
  };
}

export async function staffExtend(ctx: TenantContext, input: ExtendMembershipInput, meta: RequestMeta) {
  assertWritable(ctx);
  const r = await extendMembership(ctx, input, meta);
  return { membershipId: r.membershipId, days: r.days, endDate: r.endDate, invoiceId: r.invoiceId, totalMinor: r.totalMinor, paidMinor: r.paidMinor };
}

export async function staffSell(ctx: TenantContext, input: SellMembershipInput, meta: RequestMeta) {
  assertWritable(ctx);
  const r = await sellMembership(ctx, input, meta);
  return { membershipId: r.membershipId, invoiceId: r.invoiceId, invoiceNumber: formatInvoiceNumber(r.invoiceNumber), totalMinor: r.totalMinor, paidMinor: r.paidMinor, startDate: r.startDate, endDate: r.endDate, bonusDays: r.bonusDays };
}

export async function staffRecordPayment(ctx: TenantContext, input: { invoiceId: string; amount: number; method: "CASH" | "CARD" | "TRANSFER"; reference: string | null }, meta: RequestMeta) {
  assertWritable(ctx);
  const r = await recordPayment(ctx, input, meta);
  return { paymentId: r.paymentId, invoiceStatus: r.status, amountPaidMinor: r.amountPaidMinor };
}

/** Pending payments: the web page's list, one row per member, with a WhatsApp reminder link. */
export async function staffDues(ctx: TenantContext, query: { view?: DuesView }) {
  const r = await listDues(ctx, { view: query.view, sort: "overdue" });
  return {
    currency: ctx.gym.currency,
    totals: r.totals,
    counts: r.counts,
    rows: r.rows.map((m) => ({
      memberId: m.memberId,
      name: m.name,
      memberNumber: formatMemberNumber(m.memberNumber),
      totalMinor: m.totalMinor,
      paidMinor: m.paidMinor,
      pendingMinor: m.pendingMinor,
      overdue: m.overdue,
      due: { text: m.due.text, tone: m.due.tone },
      reminderUrl: duesReminder({ name: m.name, phone: m.phone, pendingMinor: m.pendingMinor, currency: ctx.gym.currency, gymName: ctx.gym.name }).url,
      invoices: m.invoices.map((i) => ({
        id: i.id,
        number: formatInvoiceNumber(i.number),
        description: i.description,
        dueDate: i.dueDate,
        totalMinor: i.totalMinor,
        amountPaidMinor: i.amountPaidMinor,
        pendingMinor: i.pendingMinor,
        overdue: i.overdue,
      })),
    })),
    canRecord: ctx.access.writable && !ctx.supportSessionId && hasPermission(ctx, "payments.record"),
  };
}

export async function staffUpgradeOptions(ctx: TenantContext, membershipId: string) {
  const o = await upgradeOptions(ctx, membershipId);
  return {
    currency: ctx.gym.currency,
    taxRateBps: ctx.gym.taxRateBps,
    today: o.today,
    member: { id: o.member.id, name: o.member.name },
    current: { id: o.current.id, planName: o.current.planName, paidMinor: o.current.paidMinor, startDate: o.current.startDate, endDate: o.current.endDate, paidDays: o.current.paidDays, daysLeft: o.current.daysLeft },
    ways: o.ways,
    defaultWay: o.defaultWay,
    plans: o.plans.map((p) => ({
      id: p.id,
      name: p.name,
      priceMinor: p.priceMinor,
      durationDays: p.durationDays,
      maxDiscountPct: p.maxDiscountPct,
      ways: o.ways.map((w) => ({ way: w.way, ...p.ways[w.way] })),
    })),
    blocked: o.blocked,
    canExceedDiscount: canExceedDiscountLimit(ctx.role),
  };
}

export async function staffUpgrade(ctx: TenantContext, input: UpgradeMembershipInput, meta: RequestMeta) {
  assertWritable(ctx);
  const r = await upgradeMembership(ctx, input, meta);
  return { membershipId: r.membershipId, invoiceId: r.invoiceId, invoiceNumber: formatInvoiceNumber(r.invoiceNumber), totalMinor: r.totalMinor, paidMinor: r.paidMinor, startDate: r.startDate, endDate: r.endDate, creditMinor: r.creditMinor };
}

export async function staffTransferOptions(ctx: TenantContext, membershipId: string) {
  const o = await transferOptions(ctx, membershipId);
  return {
    currency: ctx.gym.currency,
    taxRateBps: ctx.gym.taxRateBps,
    today: o.today,
    member: { id: o.member.id, name: o.member.name },
    current: { id: o.current.id, planName: o.current.planName, startDate: o.current.startDate, endDate: o.current.endDate, daysLeft: o.current.daysLeft, classCredits: o.current.classCredits },
    rules: o.rules,
    blocked: o.blocked,
  };
}

export async function staffTransfer(ctx: TenantContext, input: TransferMembershipInput, meta: RequestMeta) {
  assertWritable(ctx);
  const r = await transferMembership(ctx, input, meta);
  return {
    receiverId: r.receiverId,
    receiverName: r.receiverName,
    daysLeft: r.daysLeft,
    endDate: r.endDate,
    fee: r.fee ? { invoiceNumber: formatInvoiceNumber(r.fee.number), totalMinor: r.fee.totalMinor, paidMinor: r.fee.paidMinor } : null,
  };
}

// ─────────────────────────────── Classes ───────────────────────────────

// ─────────────────────────────── Check-ins log ───────────────────────────────

const DOOR_PAGE = 30;

/** One gym-local day of the door log, newest first, 30 at a time. */
export async function staffCheckIns(ctx: TenantContext, query: { date?: string; result?: "all" | "in" | "out"; cursor?: string }) {
  const today = todayFor(ctx);
  const day = doorRange(query.date, query.date, today).to;
  const range = { from: day, to: day };
  const page = await listDoorLog(ctx, { ...range, result: query.result ?? "all" }, { take: DOOR_PAGE, cursor: query.cursor });
  const s = await doorSummary(ctx, range);
  return {
    date: day,
    today,
    summary: { visits: s.visits, allowed: s.allowed, denied: s.denied },
    items: page.rows.map((r) => ({
      id: r.id,
      at: iso(r.at),
      allowed: r.result === "ALLOWED",
      result: r.resultText,
      how: r.how,
      location: r.location,
      member: { id: r.member.id, name: r.member.name },
      note: { text: r.note.text, tone: r.note.tone },
    })),
    nextCursor: page.nextCursor,
  };
}

export async function staffClasses(ctx: TenantContext, query: { from?: string; to?: string }) {
  assertCan(ctx, "classes.view");
  const today = todayFor(ctx);
  const from = query.from && isDateString(query.from) ? query.from : today;
  let to = query.to && isDateString(query.to) ? query.to : addDays(today, 6);
  if (to < from) throw new ValidationError("Choose a valid date range.");
  if (to > addDays(from, 31)) to = addDays(from, 31);
  const tz = ctx.gym.timezone;
  return { from, to, classes: await sessionsBetween(ctx, dayBounds(from, tz).start, dayBounds(to, tz).end) };
}

export async function staffClass(ctx: TenantContext, sessionId: string) {
  const s = await getSession(ctx, sessionId);
  if (!s) throw new NotFoundError("Class not found.");
  const live = s.bookings.filter((b) => b.status !== "CANCELLED");
  return {
    id: s.id,
    startsAt: iso(s.startsAt),
    endsAt: iso(s.endsAt),
    status: s.status,
    className: s.classType.name,
    classColor: s.classType.color,
    trainer: s.trainer.user.name,
    room: s.room?.name ?? "Online",
    location: s.room?.location.name ?? "Online",
    capacity: s.capacity,
    booked: live.filter((b) => b.status !== "WAITLISTED").length,
    waitlisted: live.filter((b) => b.status === "WAITLISTED").length,
    canMarkAttendance:
      s.status !== "CANCELLED" &&
      (ctx.permissions.has("classes.manage") || (ctx.permissions.has("classes.manageOwn") && s.trainerId === ctx.staffId)) &&
      canMarkAttendance(s),
    bookings: s.bookings.map((b) => ({
      bookingId: b.id,
      memberId: b.member.id,
      name: `${b.member.firstName} ${b.member.lastName}`,
      memberNumber: formatMemberNumber(b.member.memberNumber),
      status: b.status,
      waitlistPosition: b.waitlistPosition,
    })),
  };
}

