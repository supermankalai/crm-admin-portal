import "server-only";
import { addDays, dayBounds, diffDays, fromDateString, localTime, monthBounds, toDateString, type DateString } from "@/domain/dates";
import type { HourRow } from "@/domain/desk";
import { ENDING_WITHIN_DAYS } from "@/domain/member-list";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { todayFor, visibilityWhere } from "./members/shared";
import { NOT_HANDED_ON } from "./analytics/shared";

export type DoorFlag = "trial" | "overdue" | "ending" | null;
export type CallReason = "expired" | "overdue" | "ending";

/** The gym-local hour now (0–23). */
/** The gym's wall clock right now. */
function localClock(timeZone: string): { hour: number; minute: number } {
  const [hour, minute] = localTime(new Date(), timeZone).split(":").map(Number);
  return { hour, minute };
}

/**
 * Gym dashboard figures, all from live queries in the gym's RLS context and the gym's time zone.
 * Revenue is net of refunds. "Active" mirrors domain/membership.ts (covers today, not frozen,
 * not cancelled).
 */

/** Free trials (docs/MARKETING.md) are never counted as memberships. */
const NOT_TRIAL = (alias: string) => `NOT EXISTS (SELECT 1 FROM "MembershipPlan" tp WHERE tp.id = ${alias}."planId" AND tp.type = 'TRIAL')`;

const ACTIVE_ON = (alias: string, day: string) => `
  ${alias}.status IN ('ACTIVE', 'FROZEN') AND ${alias}."startDate" <= ${day} AND ${alias}."endDate" >= ${day} AND ${NOT_TRIAL(alias)}
  AND NOT EXISTS (SELECT 1 FROM "MembershipFreeze" f WHERE f."membershipId" = ${alias}.id AND f."startDate" <= ${day} AND f."endDate" >= ${day})`;

/** Last calendar day of the month containing a "YYYY-MM-01" date. */
function monthEnd(firstDay: DateString): DateString {
  const [y, m] = firstDay.split("-").map(Number);
  return toDateString(new Date(Date.UTC(y, m, 0)));
}

function lastMonths(today: DateString, count: number): DateString[] {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (count - 1 - i), 1));
    return toDateString(d);
  });
}

export async function getDashboard(ctx: TenantContext) {
  assertCan(ctx, "dashboard.view");
  const tz = ctx.gym.timezone;
  const today = todayFor(ctx);
  const day = dayBounds(today, tz);
  const month = monthBounds(today, tz);
  const financials = ctx.permissions.has("dashboard.financials");
  const ownClassesOnly = !ctx.permissions.has("classes.manage") && ctx.permissions.has("classes.manageOwn");
  const months = lastMonths(today, 6);
  const sixMonthsStart = monthBounds(months[0], tz).start;

  return inTenant(ctx, async (tx) => {
    // Queries run sequentially: they share the transaction's single connection.
    const [{ active }] = await tx.$queryRawUnsafe<{ active: number }[]>(
      `SELECT count(DISTINCT s."memberId")::int AS active FROM "Membership" s JOIN "Member" m ON m.id = s."memberId"
        WHERE m."deletedAt" IS NULL AND ${ACTIVE_ON("s", "$1::date")}`,
      today
    );

    const newThisMonth = await tx.member.count({ where: { deletedAt: null, prospect: false, joinedAt: { gte: month.start, lt: month.end } } });
    // This month's joins by week (days 1-7, 8-14, ...), and last month's over the same days.
    const daysInMonth = Number(monthEnd(month.firstDay).slice(8, 10));
    const newByWeek = Array.from({ length: Math.ceil(daysInMonth / 7) }, () => 0);
    const weekly = await tx.$queryRawUnsafe<{ w: number; n: number }[]>(
      `SELECT ((extract(day FROM "joinedAt" AT TIME ZONE $1)::int - 1) / 7)::int AS w, count(*)::int AS n
         FROM "Member" WHERE "deletedAt" IS NULL AND prospect = false AND "joinedAt" >= $2 AND "joinedAt" < $3 GROUP BY 1`,
      tz,
      month.start,
      month.end
    );
    for (const r of weekly) if (r.w >= 0 && r.w < newByWeek.length) newByWeek[r.w] = r.n;
    const prevMonthStart = monthBounds(addDays(month.firstDay, -1), tz).start;
    const prevSpanEnd = new Date(Math.min(prevMonthStart.getTime() + (Date.now() - month.start.getTime()), month.start.getTime()));
    const newLastMonthSoFar = await tx.member.count({ where: { deletedAt: null, prospect: false, joinedAt: { gte: prevMonthStart, lt: prevSpanEnd } } });
    const checkInsToday = await tx.checkIn.count({ where: { result: "ALLOWED", checkedInAt: { gte: day.start, lt: day.end } } });

    // Expiring in the next 7 days and not already renewed by a later membership. Staff without
    // members.viewAll (trainers) only see their own assigned clients, as everywhere else.
    const ownClientsOnly = !ctx.permissions.has("members.viewAll");
    const expiring = await tx.$queryRawUnsafe<{ membershipId: string; memberId: string; name: string; plan: string; endDate: Date }[]>(
      `SELECT s.id AS "membershipId", m.id AS "memberId", m."firstName" || ' ' || m."lastName" AS name, p.name AS plan, s."endDate"
         FROM "Membership" s JOIN "Member" m ON m.id = s."memberId" JOIN "MembershipPlan" p ON p.id = s."planId"
        WHERE m."deletedAt" IS NULL AND ${ACTIVE_ON("s", "$1::date")} AND s."endDate" <= $2::date
          AND NOT EXISTS (SELECT 1 FROM "Membership" n WHERE n."memberId" = s."memberId" AND n.id <> s.id
                          AND n."startDate" > s."startDate" AND n.status <> 'CANCELLED')
          AND (NOT $3::boolean OR EXISTS (SELECT 1 FROM "TrainerClient" tc WHERE tc."memberId" = m.id AND tc."trainerId" = $4))
        ORDER BY s."endDate", name`,
      today,
      addDays(today, ENDING_WITHIN_DAYS - 1), // 7 days counting today, as the members "Ending" filter
      ownClientsOnly,
      ctx.staffId ?? "__none__"
    );

    let revenue: { today: number; month: number; trend: { month: DateString; netMinor: number }[] } | null = null;
    let monthSoFar: { net: number; lastMonthSameSpan: number } | null = null;
    let paymentsToday: number | null = null;
    if (financials) {
      const sumPayments = async (from: Date, to: Date) =>
        (await tx.payment.aggregate({ _sum: { amountMinor: true }, where: { deletedAt: null, status: { not: "VOID" }, receivedAt: { gte: from, lt: to } } }))._sum.amountMinor ?? 0;
      const sumRefunds = async (from: Date, to: Date) =>
        (await tx.refund.aggregate({ _sum: { amountMinor: true }, where: { refundedAt: { gte: from, lt: to } } }))._sum.amountMinor ?? 0;
      const todayNet = (await sumPayments(day.start, day.end)) - (await sumRefunds(day.start, day.end));
      const monthNet = (await sumPayments(month.start, month.end)) - (await sumRefunds(month.start, month.end));
      paymentsToday = await tx.payment.count({ where: { deletedAt: null, status: { not: "VOID" }, receivedAt: { gte: day.start, lt: day.end } } });

      // Month to date against the same stretch of last month (e.g. 1–27 Dec vs 1–27 Nov).
      const prevStart = monthBounds(addDays(month.firstDay, -1), tz).start;
      const prevEnd = new Date(Math.min(prevStart.getTime() + (Date.now() - month.start.getTime()), month.start.getTime()));
      monthSoFar = { net: monthNet, lastMonthSameSpan: (await sumPayments(prevStart, prevEnd)) - (await sumRefunds(prevStart, prevEnd)) };

      const paid = await tx.$queryRawUnsafe<{ m: string; total: bigint }[]>(
        `SELECT to_char(date_trunc('month', "receivedAt" AT TIME ZONE $1), 'YYYY-MM-01') AS m, sum("amountMinor")::bigint AS total
           FROM "Payment" WHERE "deletedAt" IS NULL AND status <> 'VOID' AND "receivedAt" >= $2 GROUP BY 1`,
        tz,
        sixMonthsStart
      );
      const refunded = await tx.$queryRawUnsafe<{ m: string; total: bigint }[]>(
        `SELECT to_char(date_trunc('month', "refundedAt" AT TIME ZONE $1), 'YYYY-MM-01') AS m, sum("amountMinor")::bigint AS total
           FROM "Refund" WHERE "refundedAt" >= $2 GROUP BY 1`,
        tz,
        sixMonthsStart
      );
      const paidBy = new Map(paid.map((r) => [r.m, Number(r.total)]));
      const refundedBy = new Map(refunded.map((r) => [r.m, Number(r.total)]));
      revenue = {
        today: todayNet,
        month: monthNet,
        trend: months.map((m) => ({ month: m, netMinor: (paidBy.get(m) ?? 0) - (refundedBy.get(m) ?? 0) })),
      };
    }

    // Membership growth: active members at each month end (today for the current month) + sign-ups per month.
    const snapshotDays = months.map((m, i) => (i === months.length - 1 ? today : monthEnd(m)));
    const growthRows = await tx.$queryRawUnsafe<{ day: string; active: number }[]>(
      `SELECT d::text AS day,
              (SELECT count(DISTINCT s."memberId") FROM "Membership" s JOIN "Member" m ON m.id = s."memberId"
                WHERE m."deletedAt" IS NULL AND s.status IN ('ACTIVE', 'FROZEN') AND s."startDate" <= d AND s."endDate" >= d AND ${NOT_TRIAL("s")})::int AS active
         FROM unnest($1::date[]) AS d`,
      snapshotDays
    );
    const joins = await tx.$queryRawUnsafe<{ m: string; n: number }[]>(
      `SELECT to_char(date_trunc('month', "joinedAt" AT TIME ZONE $1), 'YYYY-MM-01') AS m, count(*)::int AS n
         FROM "Member" WHERE "deletedAt" IS NULL AND NOT prospect AND "joinedAt" >= $2 GROUP BY 1`,
      tz,
      sixMonthsStart
    );
    const joinsBy = new Map(joins.map((r) => [r.m, r.n]));
    const activeByDay = new Map(growthRows.map((r) => [r.day, r.active]));

    const myClients = ownClassesOnly && ctx.staffId ? await tx.trainerClient.count({ where: { trainerId: ctx.staffId, member: { deletedAt: null } } }) : null;

    // ── Desk ──
    // Check-ins per hour: today and the same weekday in each of the previous four weeks.
    const weekdays = [0, 7, 14, 21, 28].map((d) => addDays(today, -d));
    const hourlyRows = await tx.$queryRawUnsafe<HourRow[]>(
      `SELECT to_char(("checkedInAt" AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS day, extract(hour FROM "checkedInAt" AT TIME ZONE $1)::int AS hour, count(*)::int AS n
         FROM "CheckIn" WHERE result = 'ALLOWED' AND "checkedInAt" >= $2 AND "checkedInAt" < $3
          AND ("checkedInAt" AT TIME ZONE $1)::date = ANY($4::date[])
        GROUP BY 1, 2`,
      tz,
      dayBounds(weekdays[weekdays.length - 1], tz).start,
      day.end,
      weekdays
    );

    const visitRows = await tx.$queryRawUnsafe<{ m: string; n: number }[]>(
      `SELECT to_char(date_trunc('month', "checkedInAt" AT TIME ZONE $1), 'YYYY-MM-01') AS m, count(*)::int AS n
         FROM "CheckIn" WHERE result = 'ALLOWED' AND "checkedInAt" >= $2 GROUP BY 1`,
      tz,
      sixMonthsStart
    );
    const visitsBy = new Map(visitRows.map((r) => [r.m, r.n]));

    // Invoices (amounts owed) follow the same rule as everywhere else: only with payments.view.
    const canSeeInvoices = ctx.permissions.has("payments.view");

    // At the door: today's latest arrivals (one row per member), with the most useful flag.
    const arrivals = await tx.checkIn.findMany({
      where: { result: "ALLOWED", checkedInAt: { gte: day.start, lt: day.end }, member: visibilityWhere(ctx) },
      orderBy: { checkedInAt: "desc" },
      take: 20,
      select: {
        checkedInAt: true,
        member: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            prospect: true,
            photoFileId: true,
            // The membership covering today plus any renewal already queued after it.
            memberships: {
              where: { status: { in: ["ACTIVE", "FROZEN"] }, endDate: { gte: fromDateString(today) }, plan: { type: { not: "TRIAL" } } },
              orderBy: { startDate: "asc" },
              take: 3,
              select: { startDate: true, endDate: true, plan: { select: { name: true } } },
            },
          },
        },
      },
    });
    const seen = new Set<string>();
    const door = arrivals.filter((a) => !seen.has(a.member.id) && seen.add(a.member.id)).slice(0, 6);
    const overdueRows = door.length && canSeeInvoices
      ? await tx.invoice.findMany({
          where: { memberId: { in: door.map((a) => a.member.id) }, status: "OPEN", deletedAt: null, isTest: false, dueDate: { lt: fromDateString(today) } },
          select: { memberId: true, totalMinor: true, amountPaidMinor: true },
        })
      : [];
    const overdueBy = new Map<string, number>();
    for (const r of overdueRows) overdueBy.set(r.memberId, (overdueBy.get(r.memberId) ?? 0) + r.totalMinor - r.amountPaidMinor);
    const atTheDoor = door.map((a) => {
      const todayDate = fromDateString(today);
      const current = a.member.memberships.find((m) => m.startDate <= todayDate); // none for trial visitors
      const renewed = !!current && a.member.memberships.some((m) => m.startDate > current.startDate);
      const daysLeft = current ? diffDays(today, toDateString(current.endDate)) : null;
      const planDays = current ? diffDays(toDateString(current.startDate), toDateString(current.endDate)) + 1 : null;
      const amountDue = overdueBy.get(a.member.id) ?? null;
      const flag: DoorFlag = a.member.prospect ? "trial" : amountDue !== null ? "overdue" : daysLeft !== null && daysLeft <= 3 && !renewed ? "ending" : null;
      const name = `${a.member.firstName} ${a.member.lastName}`;
      return { memberId: a.member.id, name, photoFileId: a.member.photoFileId, at: a.checkedInAt, plan: current?.plan.name ?? null, daysLeft, planDays, renewed, amountDue, flag };
    });

    // Today's classes, past ones included so the timeline reads through the day.
    const classesToday = await tx.classSession.findMany({
      where: { startsAt: { gte: day.start, lt: day.end }, status: { not: "CANCELLED" }, ...(ownClassesOnly ? { trainerId: ctx.staffId ?? "__none__" } : {}) },
      orderBy: { startsAt: "asc" },
      take: 60, // a whole day, so evening classes never fall off a busy timetable
      select: {
        id: true,
        startsAt: true,
        endsAt: true,
        capacity: true,
        classType: { select: { name: true, color: true } },
        trainer: { select: { user: { select: { name: true } } } },
        _count: { select: { bookings: { where: { status: { in: ["BOOKED", "ATTENDED"] } } } } },
      },
    });

    // To call: lapsed in the last week and not renewed, unpaid past due date, or ending within 3 days.
    const expired = await tx.$queryRawUnsafe<{ memberId: string; name: string; endDate: Date }[]>(
      `SELECT DISTINCT ON (m.id) m.id AS "memberId", m."firstName" || ' ' || m."lastName" AS name, s."endDate"
         FROM "Membership" s JOIN "Member" m ON m.id = s."memberId"
        WHERE m."deletedAt" IS NULL AND NOT m.prospect AND s.status <> 'CANCELLED' AND ${NOT_TRIAL("s")}
          AND s."endDate" >= $1::date AND s."endDate" < $2::date AND ${NOT_HANDED_ON("s")}
          AND NOT EXISTS (SELECT 1 FROM "Membership" n WHERE n."memberId" = s."memberId" AND n.id <> s.id AND n."endDate" >= $2::date AND n.status <> 'CANCELLED')
          AND (NOT $3::boolean OR EXISTS (SELECT 1 FROM "TrainerClient" tc WHERE tc."memberId" = m.id AND tc."trainerId" = $4))
        ORDER BY m.id, s."endDate" DESC`,
      addDays(today, -7),
      today,
      ownClientsOnly,
      ctx.staffId ?? "__none__"
    );
    const unpaid = !canSeeInvoices ? [] : await tx.invoice.findMany({
      where: { status: "OPEN", deletedAt: null, isTest: false, dueDate: { lt: fromDateString(today) }, member: visibilityWhere(ctx) },
      orderBy: { dueDate: "asc" },
      take: 20,
      select: { memberId: true, totalMinor: true, amountPaidMinor: true, dueDate: true, member: { select: { firstName: true, lastName: true } } },
    });
    const owed = new Map<string, { name: string; amountDue: number; date: DateString }>();
    for (const inv of unpaid) {
      const prev = owed.get(inv.memberId);
      const due = inv.totalMinor - inv.amountPaidMinor;
      if (prev) prev.amountDue += due;
      else owed.set(inv.memberId, { name: `${inv.member.firstName} ${inv.member.lastName}`, amountDue: due, date: toDateString(inv.dueDate) });
    }
    const calls: { memberId: string; name: string; reason: CallReason; date: DateString; amountDue: number | null }[] = [
      ...expired
        .sort((a, b) => b.endDate.getTime() - a.endDate.getTime())
        .map((e) => ({ memberId: e.memberId, name: e.name, reason: "expired" as const, date: toDateString(e.endDate), amountDue: null })),
      ...[...owed].map(([memberId, o]) => ({ memberId, name: o.name, reason: "overdue" as const, date: o.date, amountDue: o.amountDue })),
      ...expiring
        .filter((e) => diffDays(today, toDateString(e.endDate)) <= 3)
        .map((e) => ({ memberId: e.memberId, name: e.name, reason: "ending" as const, date: toDateString(e.endDate), amountDue: null })),
    ];
    const called = new Set<string>();
    const toCall = calls.filter((c) => !called.has(c.memberId) && called.add(c.memberId));

    const clock = localClock(tz);
    return {
      today,
      activeMembers: active,
      newThisMonth,
      newByWeek,
      newLastMonthSoFar,
      checkInsToday,
      expiring: expiring.map((e) => ({ ...e, endDate: toDateString(e.endDate) })),
      revenue,
      growth: months.map((m, i) => ({ month: m, activeMembers: activeByDay.get(snapshotDays[i]) ?? 0, newMembers: joinsBy.get(m) ?? 0 })),
      myClients,
      ownClassesOnly,
      hourlyRows,
      nowHour: clock.hour,
      nowMinute: clock.minute,
      visitsByMonth: months.map((m) => visitsBy.get(m) ?? 0),
      atTheDoor,
      classesToday: classesToday.map((c) => ({
        id: c.id,
        name: c.classType.name,
        color: c.classType.color,
        startsAt: c.startsAt,
        endsAt: c.endsAt,
        trainer: c.trainer.user.name,
        booked: c._count.bookings,
        capacity: c.capacity,
      })),
      toCall,
      monthSoFar,
      paymentsToday,
    };
  });
}

export type Dashboard = Awaited<ReturnType<typeof getDashboard>>;
