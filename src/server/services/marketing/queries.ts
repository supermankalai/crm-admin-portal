import "server-only";
import { LEAD_SOURCES, LEAD_STAGES, type LeadGoal, type LeadSource, type LeadStage, type PreferredTime } from "@/domain/marketing";
import type { MetaEventName } from "@/domain/meta";
import type { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/server/db/context";
import { recordAudit } from "@/server/audit/tenant-audit";
import { NotFoundError } from "@/server/errors";
import { assertFeature } from "@/server/plan/limits";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, hasPermission, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { leadAutomationSettings } from "../whatsapp/lead-automation";
import { leadAutomationView } from "./lead-automation-view";
import { assertMarketing, fullName, leadCrypto, membersWithPhone, OPEN } from "./shared";

/** Read side of the marketing module: board, list, lead details, overview, CSV (docs/MARKETING.md). */

const DAY = 86_400_000;
/** Joined and Lost cards stay on the board this long, then live in the list only. */
const BOARD_CLOSED_DAYS = 30;

function guard(ctx: TenantContext) {
  assertCan(ctx, "leads.view");
  assertMarketing(ctx);
}

async function staffNames(tx: Tx, ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (!unique.length) return new Map();
  const rows = await tx.staffMember.findMany({ where: { id: { in: unique } }, select: { id: true, user: { select: { name: true } } } });
  return new Map(rows.map((r) => [r.id, r.user.name]));
}

export type LeadFilters = { q?: string; source?: LeadSource; staffId?: string; stage?: LeadStage };

function filterWhere(f: LeadFilters): Prisma.LeadWhereInput {
  const q = f.q?.trim();
  return {
    ...(f.source ? { source: f.source } : {}),
    ...(f.staffId ? { assignedToStaffId: f.staffId === "none" ? null : f.staffId } : {}),
    ...(f.stage ? { stage: f.stage } : {}),
    ...(q ? { OR: [{ firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {}),
  };
}

const CARD_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  source: true,
  stage: true,
  goal: true,
  preferredTime: true,
  assignedToStaffId: true,
  nextFollowUpAt: true,
  nextFollowUpNote: true,
  createdAt: true,
  updatedAt: true,
  trialVisitedAt: true,
  joinedAt: true,
  joinedAmountMinor: true,
  lostReason: true,
  createdVia: true,
  metaTest: true,
} satisfies Prisma.LeadSelect;

export type LeadCard = {
  id: string;
  name: string;
  source: LeadSource;
  stage: LeadStage;
  goal: LeadGoal | null;
  preferredTime: PreferredTime | null;
  assignedTo: string | null;
  nextFollowUpAt: Date | null;
  nextFollowUpNote: string | null;
  overdue: boolean;
  createdAt: Date;
  /** Set when the last stage change was automatic (a check-in or a sale), e.g. "Checked in". */
  autoLabel: string | null;
  joinedAmountMinor: number | null;
  /** A Meta test lead (Lead Ads Testing Tool): never counted, never sent. */
  test: boolean;
};

function toCard(l: Prisma.LeadGetPayload<{ select: typeof CARD_SELECT }>, names: Map<string, string>, now: Date): LeadCard {
  return {
    id: l.id,
    name: fullName(l),
    source: l.source,
    stage: l.stage,
    goal: l.goal,
    preferredTime: l.preferredTime,
    assignedTo: l.assignedToStaffId ? (names.get(l.assignedToStaffId) ?? null) : null,
    nextFollowUpAt: l.nextFollowUpAt,
    nextFollowUpNote: l.nextFollowUpNote,
    overdue: !!l.nextFollowUpAt && l.nextFollowUpAt < now,
    createdAt: l.createdAt,
    autoLabel: l.stage === "JOINED" ? "Auto: paid" : l.stage === "TRIAL_VISITED" ? "Auto: checked in" : null,
    joinedAmountMinor: l.joinedAmountMinor,
    test: l.metaTest,
  };
}

export async function leadBoard(ctx: TenantContext, filters: LeadFilters): Promise<Record<LeadStage, LeadCard[]>> {
  guard(ctx);
  return inTenant(ctx, async (tx) => {
    const since = new Date(Date.now() - BOARD_CLOSED_DAYS * DAY);
    const rows = await tx.lead.findMany({
      where: { ...filterWhere(filters), OR: [{ stage: OPEN }, { stage: { in: ["JOINED", "LOST"] }, updatedAt: { gte: since } }] },
      select: CARD_SELECT,
      orderBy: [{ nextFollowUpAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
      take: 600,
    });
    const names = await staffNames(tx, rows.map((r) => r.assignedToStaffId));
    const now = new Date();
    const board = Object.fromEntries(LEAD_STAGES.map((s) => [s, [] as LeadCard[]])) as Record<LeadStage, LeadCard[]>;
    for (const r of rows) board[r.stage].push(toCard(r, names, now));
    return board;
  });
}

export async function leadList(ctx: TenantContext, filters: LeadFilters & { page?: number }) {
  guard(ctx);
  const pageSize = 50;
  const page = Math.max(1, filters.page ?? 1);
  return inTenant(ctx, async (tx) => {
    const where = filterWhere(filters);
    // One transaction = one connection: queries run one after another.
    const rows = await tx.lead.findMany({ where, select: CARD_SELECT, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize });
    const total = await tx.lead.count({ where });
    const names = await staffNames(tx, rows.map((r) => r.assignedToStaffId));
    const now = new Date();
    return { rows: rows.map((r) => toCard(r, names, now)), total, page, pageSize };
  });
}

export async function getLead(ctx: TenantContext, leadId: string) {
  guard(ctx);
  return inTenant(ctx, async (tx) => {
    const lead = await tx.lead.findFirst({
      where: { id: leadId },
      include: {
        member: { select: { id: true, memberNumber: true, firstName: true, lastName: true, prospect: true, deletedAt: true } },
        referredBy: { select: { id: true, memberNumber: true, firstName: true, lastName: true } },
        interestedPlan: { select: { id: true, name: true } },
        activities: { orderBy: [{ at: "desc" }, { id: "desc" }], take: 200 },
        metaEvents: { select: { eventName: true, status: true, sentAt: true } },
      },
    });
    if (!lead) throw new NotFoundError("Lead not found.");
    const names = await staffNames(tx, [lead.assignedToStaffId, lead.createdById, ...lead.activities.map((a) => a.staffId)]);
    const c = leadCrypto(ctx.gym.id, lead.id);
    const matchingMembers = lead.memberId ? [] : (await membersWithPhone(tx, lead.phoneBlindIndex)).map((m) => ({ id: m.id, memberNumber: m.memberNumber, name: fullName(m), prospect: m.prospect }));
    // Automatic WhatsApp in the history: how far each message got (sent, delivered, read, failed).
    const messageIds = lead.activities.flatMap((a) => (a.kind === "WHATSAPP_AUTO" && typeof (a.data as { messageId?: unknown } | null)?.messageId === "string" ? [(a.data as { messageId: string }).messageId] : []));
    const statuses = new Map(
      messageIds.length ? (await tx.whatsAppMessage.findMany({ where: { id: { in: messageIds } }, select: { id: true, status: true } })).map((m) => [m.id, m.status] as const) : []
    );
    const automation = await leadAutomationView(tx, ctx, lead.id);
    return {
      id: lead.id,
      firstName: lead.firstName,
      lastName: lead.lastName,
      name: fullName(lead),
      phone: c.decPhone(lead.phoneEnc),
      email: lead.email,
      note: c.decNote(lead.noteEnc),
      source: lead.source,
      sourceDetail: lead.sourceDetail,
      goal: lead.goal,
      preferredTime: lead.preferredTime,
      stage: lead.stage,
      lostReason: lead.lostReason,
      lostNote: lead.lostNote,
      nextFollowUpAt: lead.nextFollowUpAt,
      nextFollowUpNote: lead.nextFollowUpNote,
      marketingConsent: lead.marketingConsent,
      createdVia: lead.createdVia,
      createdAt: lead.createdAt,
      trialMembershipId: lead.trialMembershipId,
      trialVisitedAt: lead.trialVisitedAt,
      joinedAt: lead.joinedAt,
      joinedAmountMinor: hasPermission(ctx, "dashboard.financials") ? lead.joinedAmountMinor : null,
      memberId: lead.memberId,
      member: lead.member && !lead.member.deletedAt ? { id: lead.member.id, memberNumber: lead.member.memberNumber, name: fullName(lead.member), prospect: lead.member.prospect } : null,
      referredBy: lead.referredBy ? { id: lead.referredBy.id, name: fullName(lead.referredBy), memberNumber: lead.referredBy.memberNumber } : null,
      referredByMemberId: lead.referredByMemberId,
      interestedPlan: lead.interestedPlan,
      interestedPlanId: lead.interestedPlanId,
      assignedTo: lead.assignedToStaffId ? { id: lead.assignedToStaffId, name: names.get(lead.assignedToStaffId) ?? "Staff" } : null,
      createdBy: lead.createdById ? (names.get(lead.createdById) ?? null) : null,
      matchingMembers,
      meta: lead.metaLeadId
        ? {
            platform: lead.metaPlatform === "ig" ? ("ig" as const) : ("fb" as const),
            campaignName: lead.metaCampaignName,
            adId: lead.metaAdId,
            formId: lead.metaFormId,
            test: lead.metaTest,
            sent: Object.fromEntries(lead.metaEvents.filter((e) => e.status === "SENT").map((e) => [e.eventName, e.sentAt])) as Partial<Record<MetaEventName, Date | null>>,
            waiting: lead.metaEvents.filter((e) => e.status === "PENDING" || e.status === "FAILED").map((e) => e.eventName as MetaEventName),
          }
        : null,
      activities: lead.activities.map((a) => ({
        id: a.id,
        kind: a.kind,
        automatic: a.automatic,
        body: a.body,
        at: a.at,
        staff: a.staffId ? (names.get(a.staffId) ?? null) : null,
        waStatus: a.kind === "WHATSAPP_AUTO" ? (statuses.get((a.data as { messageId?: string } | null)?.messageId ?? "") ?? null) : null,
      })),
      automation,
    };
  });
}

export type LeadDetail = Awaited<ReturnType<typeof getLead>>;

export async function marketingOverview(ctx: TenantContext, opts: { days: number }) {
  guard(ctx);
  const since = new Date(Date.now() - opts.days * DAY);
  const money = hasPermission(ctx, "dashboard.financials");
  return inTenant(ctx, async (tx) => {
    // One transaction = one connection: queries run one after another.
    const created = await tx.lead.groupBy({ by: ["source"], where: { createdAt: { gte: since } }, _count: { _all: true } });
    const visited = await tx.lead.groupBy({ by: ["source"], where: { trialVisitedAt: { gte: since } }, _count: { _all: true } });
    const joined = await tx.lead.groupBy({ by: ["source"], where: { stage: "JOINED", joinedAt: { gte: since } }, _count: { _all: true }, _sum: { joinedAmountMinor: true } });
    const followUps = await tx.lead.findMany({ where: { stage: OPEN, nextFollowUpAt: { lte: new Date(Date.now() + DAY) } }, select: CARD_SELECT, orderBy: { nextFollowUpAt: "asc" }, take: 10 });
    const autoFeed = await tx.leadActivity.findMany({ where: { automatic: true }, orderBy: { at: "desc" }, take: 10, select: { id: true, kind: true, body: true, at: true, lead: { select: { id: true, firstName: true, lastName: true } } } });
    const count = (rows: { source: LeadSource; _count: { _all: number } }[], s: LeadSource) => rows.find((r) => r.source === s)?._count._all ?? 0;
    const bySource = LEAD_SOURCES.map((source) => ({
      source,
      leads: count(created, source),
      trialVisits: count(visited, source),
      joined: count(joined, source),
      revenueMinor: money ? (joined.find((r) => r.source === source)?._sum.joinedAmountMinor ?? 0) : null,
    })).filter((r) => r.leads || r.trialVisits || r.joined);
    const sum = (k: "leads" | "trialVisits" | "joined") => bySource.reduce((n, r) => n + r[k], 0);
    const names = await staffNames(tx, followUps.map((f) => f.assignedToStaffId));
    const now = new Date();
    return {
      days: opts.days,
      leads: sum("leads"),
      trialVisits: sum("trialVisits"),
      joined: sum("joined"),
      revenueMinor: money ? bySource.reduce((n, r) => n + (r.revenueMinor ?? 0), 0) : null,
      bySource,
      followUps: followUps.map((f) => toCard(f, names, now)),
      autoFeed: autoFeed.map((a) => ({ id: a.id, kind: a.kind, body: a.body, at: a.at, leadId: a.lead.id, name: fullName(a.lead) })),
    };
  });
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  // Quote everything; neutralise spreadsheet formulas (=, +, -, @ at the start).
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** Leads as CSV for owners and managers (phones included: they can already see them). Audited. */
export async function leadsCsv(ctx: TenantContext, filters: LeadFilters, meta: RequestMeta): Promise<string> {
  assertCan(ctx, "marketing.manage");
  assertCan(ctx, "reports.export");
  assertMarketing(ctx);
  assertFeature(ctx, "csvExport");
  return inTenant(ctx, async (tx) => {
    const rows = await tx.lead.findMany({ where: filterWhere(filters), orderBy: { createdAt: "desc" }, take: 10_000 });
    const names = await staffNames(tx, rows.map((r) => r.assignedToStaffId));
    const money = hasPermission(ctx, "dashboard.financials");
    const header = ["Name", "Phone", "Email", "Source", "Source detail", "Stage", "Lost reason", "Assigned to", "Next follow-up", "Created", "Trial visited", "Joined", ...(money ? ["Joined amount"] : []), "Marketing consent"];
    const lines = rows.map((l) => {
      const c = leadCrypto(ctx.gym.id, l.id);
      return [
        fullName(l), c.decPhone(l.phoneEnc), l.email, l.source, l.sourceDetail, l.stage, l.lostReason,
        l.assignedToStaffId ? names.get(l.assignedToStaffId) : null, l.nextFollowUpAt, l.createdAt, l.trialVisitedAt, l.joinedAt,
        ...(money ? [l.joinedAmountMinor === null ? null : (l.joinedAmountMinor / 100).toFixed(2)] : []),
        l.marketingConsent ? "yes" : "no",
      ].map(csvCell).join(",");
    });
    await recordAudit(tx, ctx, { action: "lead.export", entityType: "Lead", entityId: null, changes: { rows: rows.length, filters } }, meta);
    return [header.map(csvCell).join(","), ...lines].join("\r\n");
  });
}

/** Choices for the lead forms: who can take a lead, and the plans on sale. */
export async function leadFormOptions(ctx: TenantContext) {
  guard(ctx);
  return inTenant(ctx, async (tx) => {
    const staff = await tx.staffMember.findMany({
      where: { status: "ACTIVE", role: { in: ["OWNER", "MANAGER", "FRONT_DESK"] } },
      select: { id: true, role: true, user: { select: { name: true } } },
      orderBy: { user: { name: "asc" } },
    });
    const plans = await tx.membershipPlan.findMany({ where: { deletedAt: null, isActive: true, type: { not: "TRIAL" } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
    // First reply goes out by itself when a lead agrees: WhatsApp connected, First reply on with approved wording.
    const wa = await leadAutomationSettings(tx, ctx.gym.id);
    const autoFirstReply = wa.connected && wa.kinds.LEAD_FIRST.on && wa.kinds.LEAD_FIRST.live;
    return { staff: staff.map((s) => ({ id: s.id, name: s.user.name })), plans, autoFirstReply };
  });
}
