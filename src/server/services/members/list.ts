import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { addDays, dayBounds, fromDateString, monthBounds, toDateString, type DateString } from "@/domain/dates";
import { outstanding } from "@/domain/billing";
import { currentMembership, memberStatusOn } from "@/domain/membership";
import { parseMemberSearch } from "@/domain/member-search";
import { phoneBlindIndex } from "@/server/crypto";
import { enrolledMemberIds } from "@/server/services/biometric/enrolled";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { Tx } from "@/server/db/context";
import type { TenantContext } from "@/server/tenant/types";
import type { MemberJoinedFilter, MemberLastVisitFilter, MemberStatusFilter } from "@/lib/validation/members";
import { memberCrypto, statusWhere, todayFor, visibilityWhere } from "./shared";

export const MEMBER_PAGE_SIZE = 25;
export const MEMBER_SORTS = { recent: "Newest first", name: "Name (A–Z)", number: "Member number" } as const;
export type MemberSort = keyof typeof MEMBER_SORTS;

/**
 * includeProspects: also match trial visitors (member pickers, e.g. selling them a membership).
 * planId: a current or upcoming membership on that plan. lastVisit: no visit in the last 14 or 30
 * days, or never. joined: this month or in the last 90 days. trainerId: that trainer's clients.
 */
export type MemberListFilters = {
  q?: string;
  status?: MemberStatusFilter;
  sort?: MemberSort;
  page?: number;
  includeProspects?: boolean;
  planId?: string;
  lastVisit?: MemberLastVisitFilter;
  joined?: MemberJoinedFilter;
  trainerId?: string;
};

/** The Filter panel's choices, as conditions on a member. Days and months are the gym's own. */
function moreWhere(ctx: TenantContext, f: MemberListFilters, today: DateString): Prisma.MemberWhereInput[] {
  const tz = ctx.gym.timezone;
  const where: Prisma.MemberWhereInput[] = [];
  if (f.planId) where.push({ memberships: { some: { planId: f.planId, status: { not: "CANCELLED" }, endDate: { gte: fromDateString(today) } } } });
  if (f.lastVisit === "never") where.push({ checkIns: { none: { result: "ALLOWED" } } });
  else if (f.lastVisit) where.push({ checkIns: { none: { result: "ALLOWED", checkedInAt: { gte: dayBounds(addDays(today, -Number(f.lastVisit)), tz).start } } } });
  if (f.joined) where.push({ joinedAt: { gte: f.joined === "month" ? monthBounds(today, tz).start : dayBounds(addDays(today, -90), tz).start } });
  // Trainers already see only their own clients.
  if (f.trainerId && ctx.permissions.has("members.viewAll")) where.push({ trainers: { some: { trainerId: f.trainerId } } });
  return where;
}

/** Everything the list matches, before paging (also used by the export). */
export async function memberListWhere(ctx: TenantContext, tx: Tx, filters: MemberListFilters, today: DateString): Promise<Prisma.MemberWhereInput> {
  // Has dues is about money: only for staff who can see payments.
  const status = filters.status === "dues" && !ctx.permissions.has("payments.view") ? undefined : filters.status;
  const base: Prisma.MemberWhereInput[] = [
    visibilityWhere(ctx),
    // Money owed counts whoever owes it, trial visitors too (as on Pending payments).
    filters.includeProspects || status === "dues" ? {} : { prospect: status === "trial" },
    statusWhere(status, today),
    searchWhere(ctx, filters.q),
    ...moreWhere(ctx, filters, today),
  ];
  return { AND: status === "nofinger" ? [...base, { id: { notIn: await enrolledMemberIds(tx, ctx.gym.id) } }] : base };
}

export function searchWhere(ctx: TenantContext, q: string | undefined): Prisma.MemberWhereInput {
  const search = parseMemberSearch(q);
  switch (search.kind) {
    case "memberNumber":
      return { memberNumber: search.value };
    case "phone":
      // Encrypted phones are found by their per-gym blind index (exact match only).
      return { phoneBlindIndex: phoneBlindIndex(ctx.gym.id, search.normalised) ?? "__none__" };
    case "email":
      return { email: { contains: search.value, mode: "insensitive" } };
    case "name":
      return {
        AND: search.tokens.map((t) => ({
          OR: [{ firstName: { contains: t, mode: "insensitive" as const } }, { lastName: { contains: t, mode: "insensitive" as const } }],
        })),
      };
    default:
      return {};
  }
}

const ORDER: Record<MemberSort, Prisma.MemberOrderByWithRelationInput[]> = {
  recent: [{ joinedAt: "desc" }, { memberNumber: "desc" }],
  name: [{ lastName: "asc" }, { firstName: "asc" }],
  number: [{ memberNumber: "asc" }],
};

/** What one list row reads from the database (the page and the export). */
export const MEMBER_ROW_SELECT = {
  id: true,
  memberNumber: true,
  firstName: true,
  lastName: true,
  email: true,
  phoneEnc: true,
  photoFileId: true,
  joinedAt: true,
  prospect: true,
  memberships: {
    orderBy: { endDate: "desc" },
    take: 6,
    select: { id: true, status: true, startDate: true, endDate: true, cancelledAt: true, plan: { select: { name: true } }, freezes: { select: { startDate: true, endDate: true } } },
  },
  checkIns: { where: { result: "ALLOWED" }, orderBy: { checkedInAt: "desc" }, take: 1, select: { checkedInAt: true } },
  invoices: { where: { status: "OPEN", deletedAt: null, isTest: false }, select: { totalMinor: true, amountPaidMinor: true } },
} satisfies Prisma.MemberSelect;

type MemberRowRecord = Prisma.MemberGetPayload<{ select: typeof MEMBER_ROW_SELECT }>;

/** One list row: the current membership, its status today and the last visit. */
export function memberListRow(ctx: TenantContext, m: MemberRowRecord, today: DateString) {
  const memberships = m.memberships.map((s) => ({
    ...s,
    startDate: toDateString(s.startDate),
    endDate: toDateString(s.endDate),
    freezes: s.freezes.map((f) => ({ startDate: toDateString(f.startDate), endDate: toDateString(f.endDate) })),
  }));
  const current = currentMembership(memberships, today) ?? memberships[0] ?? null;
  // Paid ahead: a later membership that hasn't been cancelled.
  const renewed = !!current && memberships.some((s) => s.id !== current.id && s.startDate > current.startDate && s.status !== "CANCELLED");
  return {
    id: m.id,
    memberNumber: m.memberNumber,
    name: `${m.firstName} ${m.lastName}`,
    email: m.email,
    phone: memberCrypto(ctx.gym.id, m.id).dec("phone", m.phoneEnc),
    photoFileId: m.photoFileId,
    joinedAt: m.joinedAt,
    status: memberStatusOn(memberships, today),
    planName: current?.plan.name ?? null,
    startDate: current?.startDate ?? null,
    endDate: current?.endDate ?? null,
    prospect: m.prospect,
    renewed,
    cancelling: !!current?.cancelledAt,
    lastVisit: m.checkIns[0]?.checkedInAt ?? null,
    /** Still owed on open invoices; null for staff who can't see payments. */
    pendingMinor: ctx.permissions.has("payments.view") ? m.invoices.reduce((s, i) => s + outstanding(i), 0) : null,
  };
}

export async function listMembers(ctx: TenantContext, filters: MemberListFilters) {
  assertCan(ctx, "members.view");
  const today = todayFor(ctx);
  const page = Math.max(1, filters.page ?? 1);

  return inTenant(ctx, async (tx) => {
    // Trial visitors (prospects) only appear under their own filter.
    const where = await memberListWhere(ctx, tx, filters, today);
    const total = await tx.member.count({ where });
    const rows = await tx.member.findMany({
      where,
      orderBy: ORDER[filters.sort ?? "recent"],
      skip: (page - 1) * MEMBER_PAGE_SIZE,
      take: MEMBER_PAGE_SIZE,
      select: MEMBER_ROW_SELECT,
    });

    return {
      total,
      page,
      pageCount: Math.max(1, Math.ceil(total / MEMBER_PAGE_SIZE)),
      rows: rows.map((m) => memberListRow(ctx, m, today)),
    };
  });
}

/** Active and inactive totals for the members page (inactive = frozen, expired or no membership). */
export async function memberStatusCounts(ctx: TenantContext) {
  assertCan(ctx, "members.view");
  const today = todayFor(ctx);
  return inTenant(ctx, async (tx) => {
    const total = await tx.member.count({ where: { AND: [visibilityWhere(ctx), { prospect: false }] } });
    const active = await tx.member.count({ where: { AND: [visibilityWhere(ctx), { prospect: false }, statusWhere("active", today)] } });
    return { total, active, inactive: total - active };
  });
}

export type MemberListRow = Awaited<ReturnType<typeof listMembers>>["rows"][number];
