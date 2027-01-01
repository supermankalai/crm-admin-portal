import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { dayBounds, fromDateString, toDateString, type DateString } from "@/domain/dates";
import { doorNote, howLabel, methodsFor, resultLabel, type CheckInMethod, type DoorHow, type DoorNote, type DoorResult } from "@/domain/door-log";
import type { CheckInResult } from "@/domain/checkin";
import { formatMemberNumber } from "@/domain/member-search";
import { formatMoneyWhole } from "@/domain/money";
import { toCsv } from "@/domain/reports";
import type { Tx } from "@/server/db/context";
import { recordAudit } from "@/server/audit/tenant-audit";
import { ValidationError } from "@/server/errors";
import { assertFeature } from "@/server/plan/limits";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { searchWhere } from "./members/list";
import { todayFor, visibilityWhere } from "./members/shared";

/**
 * The door log behind "At the door → See all": every check-in attempt in a day range, newest
 * first, with what to say about each member now. Staff who can check members in may read it.
 */

export type DoorLogFilter = { from: DateString; to: DateString; result?: DoorResult; how?: DoorHow; locationId?: string; q?: string };

export type DoorRow = {
  id: string;
  at: Date;
  result: CheckInResult;
  resultText: string;
  method: CheckInMethod;
  how: string;
  location: string;
  member: { id: string; name: string; memberNumber: string; photoFileId: string | null };
  plan: string | null;
  note: DoorNote;
};

/** Longest page the web list shows; the phone pages in smaller steps. */
export const DOOR_PAGE_MAX = 500;
const EXPORT_MAX = 20_000;

function rangeWhere(ctx: TenantContext, f: Pick<DoorLogFilter, "from" | "to" | "locationId">): Prisma.CheckInWhereInput {
  return {
    checkedInAt: { gte: dayBounds(f.from, ctx.gym.timezone).start, lt: dayBounds(f.to, ctx.gym.timezone).end },
    ...(f.locationId ? { locationId: f.locationId } : {}),
  };
}

function listWhere(ctx: TenantContext, f: DoorLogFilter): Prisma.CheckInWhereInput {
  const methods = methodsFor(f.how ?? "all");
  return {
    ...rangeWhere(ctx, f),
    ...(f.result === "in" ? { result: "ALLOWED" } : f.result === "out" ? { result: { not: "ALLOWED" } } : {}),
    ...(methods ? { method: { in: methods } } : {}),
    member: { AND: [visibilityWhere(ctx), searchWhere(ctx, f.q)] },
  };
}

/** The range at a glance (branch filter only, so the figures stay the day's whole picture). */
export async function doorSummary(ctx: TenantContext, f: Pick<DoorLogFilter, "from" | "to" | "locationId">) {
  assertCan(ctx, "checkin.perform");
  // Same members as the list (deleted members' check-ins are left out of both).
  const where: Prisma.CheckInWhereInput = { ...rangeWhere(ctx, f), member: visibilityWhere(ctx) };
  return inTenant(ctx, async (tx) => {
    const byResult = await tx.checkIn.groupBy({ by: ["result"], where, _count: { _all: true } });
    const byMethod = await tx.checkIn.groupBy({ by: ["method"], where: { ...where, result: "ALLOWED" }, _count: { _all: true } });
    const people = await tx.checkIn.groupBy({ by: ["memberId"], where: { ...where, result: "ALLOWED" } });
    const range = where.checkedInAt as { gte: Date; lt: Date };
    const busiest = await tx.$queryRawUnsafe<{ h: number; n: number }[]>(
      `SELECT extract(hour FROM "checkedInAt" AT TIME ZONE $1)::int AS h, count(*)::int AS n
         FROM "CheckIn" c JOIN "Member" m ON m."gymId" = c."gymId" AND m.id = c."memberId" AND m."deletedAt" IS NULL
        WHERE c.result = 'ALLOWED' AND c."checkedInAt" >= $2 AND c."checkedInAt" < $3 ${f.locationId ? `AND c."locationId" = $4` : ""}
        GROUP BY 1 ORDER BY 2 DESC, 1 ASC LIMIT 1`,
      ...[ctx.gym.timezone, range.gte, range.lt, ...(f.locationId ? [f.locationId] : [])]
    );
    const count = (r: CheckInResult) => byResult.find((x) => x.result === r)?._count._all ?? 0;
    const method = (...m: CheckInMethod[]) => byMethod.filter((x) => m.includes(x.method)).reduce((s, x) => s + x._count._all, 0);
    const allowed = count("ALLOWED");
    return {
      visits: byResult.reduce((s, x) => s + x._count._all, 0),
      allowed,
      denied: byResult.reduce((s, x) => s + x._count._all, 0) - allowed,
      members: people.length,
      byMethod: { biometric: method("BIOMETRIC"), qr: method("QR"), desk: method("NAME_SEARCH", "MEMBER_ID") },
      byReason: { expired: count("DENIED_EXPIRED"), frozen: count("DENIED_FROZEN"), none: count("DENIED_NO_MEMBERSHIP") },
      busiest: busiest[0] ? { hour: busiest[0].h, count: busiest[0].n } : null,
    };
  });
}

const shortDate = (d: DateString) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(fromDateString(d));

/** Each member's plan and note as of today, for the members on one page of the log. */
async function memberNotes(ctx: TenantContext, tx: Tx, members: { id: string; prospect: boolean }[], today: DateString) {
  const ids = members.map((m) => m.id);
  const todayDate = fromDateString(today);
  const memberships = ids.length
    ? await tx.membership.findMany({
        where: { memberId: { in: ids }, status: { not: "CANCELLED" }, plan: { type: { not: "TRIAL" } } },
        orderBy: { startDate: "asc" },
        select: { memberId: true, startDate: true, endDate: true, status: true, endReason: true, plan: { select: { name: true } }, freezes: { where: { startDate: { lte: todayDate }, endDate: { gte: todayDate } }, select: { endDate: true } } },
      })
    : [];
  const overdue = ids.length && ctx.permissions.has("payments.view")
    ? await tx.invoice.findMany({ where: { memberId: { in: ids }, status: "OPEN", deletedAt: null, isTest: false, dueDate: { lt: todayDate } }, select: { memberId: true, totalMinor: true, amountPaidMinor: true } })
    : [];
  const owed = new Map<string, number>();
  for (const i of overdue) owed.set(i.memberId, (owed.get(i.memberId) ?? 0) + i.totalMinor - i.amountPaidMinor);
  const fmt = { money: (m: number) => formatMoneyWhole(m, ctx.gym.currency), date: shortDate };

  const out = new Map<string, { plan: string | null; note: DoorNote }>();
  for (const m of members) {
    const mine = memberships.filter((x) => x.memberId === m.id);
    const live = mine.filter((x) => x.status === "ACTIVE" || x.status === "FROZEN");
    const current = live.find((x) => x.startDate <= todayDate && x.endDate >= todayDate) ?? null;
    const ended = mine.filter((x) => x.endDate < todayDate).sort((a, b) => b.endDate.getTime() - a.endDate.getTime())[0] ?? null;
    const upcoming = current ? null : (live.find((x) => x.startDate > todayDate) ?? null);
    const note = doorNote(
      {
        today,
        prospect: m.prospect,
        current: current
          ? {
              endDate: toDateString(current.endDate),
              renewed: live.some((x) => x.startDate > current.startDate),
              frozenUntil: current.freezes[0] ? toDateString(current.freezes[0].endDate) : null,
            }
          : null,
        upcomingStart: upcoming ? toDateString(upcoming.startDate) : null,
        lastEnd: ended ? toDateString(ended.endDate) : null,
        lastEndTransferred: ended?.endReason === "TRANSFERRED",
        overdueMinor: owed.get(m.id) ?? null,
      },
      fmt
    );
    out.set(m.id, { plan: current?.plan.name ?? upcoming?.plan.name ?? ended?.plan.name ?? null, note });
  }
  return out;
}

const rowSelect = {
  id: true,
  checkedInAt: true,
  result: true,
  method: true,
  location: { select: { name: true } },
  recordedBy: { select: { user: { select: { name: true } } } },
  member: { select: { id: true, firstName: true, lastName: true, memberNumber: true, photoFileId: true, prospect: true } },
} satisfies Prisma.CheckInSelect;

/**
 * One page of the log, newest first. `cursor` is the last row's id from the page before; `take`
 * is capped at DOOR_PAGE_MAX.
 */
export async function listDoorLog(ctx: TenantContext, f: DoorLogFilter, page: { take: number; cursor?: string }): Promise<{ rows: DoorRow[]; nextCursor: string | null }> {
  assertCan(ctx, "checkin.perform");
  const take = Math.max(1, Math.min(DOOR_PAGE_MAX, Math.floor(page.take)));
  const today = todayFor(ctx);
  return inTenant(ctx, async (tx) => {
    const found = await tx.checkIn.findMany({
      where: listWhere(ctx, f),
      orderBy: [{ checkedInAt: "desc" }, { id: "desc" }],
      take: take + 1,
      ...(page.cursor ? { cursor: { id: page.cursor }, skip: 1 } : {}),
      select: rowSelect,
    });
    const rows = found.slice(0, take);
    const members = [...new Map(rows.map((r) => [r.member.id, { id: r.member.id, prospect: r.member.prospect }])).values()];
    const notes = await memberNotes(ctx, tx, members, today);
    return {
      nextCursor: found.length > take ? rows[rows.length - 1].id : null,
      rows: rows.map((r) => ({
        id: r.id,
        at: r.checkedInAt,
        result: r.result,
        resultText: resultLabel(r.result),
        method: r.method,
        how: howLabel(r.method, r.recordedBy?.user.name ?? null),
        location: r.location.name,
        member: { id: r.member.id, name: `${r.member.firstName} ${r.member.lastName}`, memberNumber: formatMemberNumber(r.member.memberNumber), photoFileId: r.member.photoFileId },
        plan: notes.get(r.member.id)?.plan ?? null,
        note: notes.get(r.member.id)!.note,
      })),
    };
  });
}

/** The filtered log as CSV (needs the export permission and the plan's CSV feature). */
export async function exportDoorLog(ctx: TenantContext, f: DoorLogFilter, meta: RequestMeta): Promise<{ filename: string; csv: string; rows: number }> {
  assertCan(ctx, "checkin.perform");
  assertCan(ctx, "reports.export");
  assertFeature(ctx, "csvExport");
  const tz = ctx.gym.timezone;
  const day = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: tz });
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz });
  const found = await inTenant(ctx, (tx) => tx.checkIn.findMany({ where: listWhere(ctx, f), orderBy: [{ checkedInAt: "desc" }, { id: "desc" }], take: EXPORT_MAX + 1, select: rowSelect }));
  // Never a file that quietly leaves out the oldest days.
  if (found.length > EXPORT_MAX) throw new ValidationError(`More than ${EXPORT_MAX.toLocaleString("en-IN")} check-ins in these dates. Pick fewer days and export again.`);
  const cells = found.map((r) => [
    day.format(r.checkedInAt),
    time.format(r.checkedInAt),
    formatMemberNumber(r.member.memberNumber),
    `${r.member.firstName} ${r.member.lastName}`,
    howLabel(r.method, r.recordedBy?.user.name ?? null),
    resultLabel(r.result),
    r.location.name,
  ]);
  const { q, ...rest } = f;
  await inTenant(ctx, (tx) => recordAudit(tx, ctx, { action: "checkin.export", entityType: "CheckIn", entityId: null, changes: { ...rest, search: !!q, rows: cells.length } }, meta));
  const span = f.from === f.to ? f.from : `${f.from}-to-${f.to}`;
  return { filename: `${ctx.gym.slug}-check-ins-${span}.csv`, csv: toCsv(["Date", "Time", "Member ID", "Name", "How", "Result", "Branch"], cells), rows: cells.length };
}

/** The gym's branches, for the branch filter (shown only when there is more than one). */
export async function doorLocations(ctx: TenantContext): Promise<{ id: string; name: string }[]> {
  assertCan(ctx, "checkin.perform");
  return inTenant(ctx, (tx) => tx.location.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }));
}

/** How many check-ins match the filter (for "Showing N of M"). */
export async function countDoorLog(ctx: TenantContext, f: DoorLogFilter): Promise<number> {
  assertCan(ctx, "checkin.perform");
  return inTenant(ctx, (tx) => tx.checkIn.count({ where: listWhere(ctx, f) }));
}
