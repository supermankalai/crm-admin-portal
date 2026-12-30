import "server-only";
import { LEAVING_ENDS_WITHIN_DAYS, missYouMessage, riskLevel, type RiskLevel } from "@/domain/analytics";
import { diffDays, localDate, toDateString, type DateString } from "@/domain/dates";
import { formatMemberNumber } from "@/domain/member-search";
import { toCsv } from "@/domain/reports";
import { recordAudit } from "@/server/audit/tenant-audit";
import { NotFoundError } from "@/server/errors";
import { assertFeature } from "@/server/plan/limits";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { memberCrypto, todayFor } from "../members/shared";
import { assertReports } from "../reports";
import { IN_USE, NOT_TRIAL, windowStart } from "./shared";

/**
 * Analytics → Likely to leave: members with a membership in use today whose visits stopped or
 * dropped (rules in domain/analytics.ts). Someone who already has their next membership is never
 * "high". "Mark contacted" moves a member to the end of the list for CONTACTED_DAYS.
 */
export const CONTACTED_DAYS = 7;

/** Members whose freeze ended this recently are left off the list until they've had time to come back. */
export const BACK_FROM_FREEZE_DAYS = 30;

export type LeavingRow = {
  memberId: string;
  name: string;
  number: string;
  photoFileId: string | null;
  plan: string;
  endDate: DateString;
  endsInDays: number;
  lastVisit: DateString | null;
  daysSinceVisit: number | null;
  visitsNow: number;
  visitsBefore: number;
  level: RiskLevel;
  phone: string | null;
  whatsappUrl: string | null;
  contactedAt: Date | null;
};

type Raw = {
  id: string;
  firstName: string;
  lastName: string;
  memberNumber: number;
  phoneEnc: string | null;
  photoFileId: string | null;
  contactedAt: Date | null;
  endDate: Date;
  plan: string;
  lastVisit: Date | null;
  visitsNow: number;
  visitsBefore: number;
  firstStart: Date | null;
  renewed: boolean;
};

async function loadLeaving(ctx: TenantContext): Promise<{ today: DateString; rows: LeavingRow[] }> {
  const tz = ctx.gym.timezone;
  const today = todayFor(ctx);
  const t30 = windowStart(today, 30, tz);
  const t60 = windowStart(today, 60, tz);
  const raw = await inTenant(ctx, (tx) =>
    tx.$queryRawUnsafe<Raw[]>(
      `WITH cur AS (
         SELECT DISTINCT ON (s."memberId") s.id, s."memberId", s."startDate", s."endDate", p.name AS plan
           FROM "Membership" s JOIN "MembershipPlan" p ON p.id = s."planId"
          WHERE ${IN_USE("s", "$1::date")}
          ORDER BY s."memberId", s."endDate" DESC)
       SELECT m.id, m."firstName", m."lastName", m."memberNumber", m."phoneEnc", m."photoFileId", m."leavingContactedAt" AS "contactedAt",
              cur."endDate", cur.plan,
              (SELECT max(c."checkedInAt") FROM "CheckIn" c WHERE c."memberId" = m.id AND c.result = 'ALLOWED') AS "lastVisit",
              (SELECT count(DISTINCT (c."checkedInAt" AT TIME ZONE $4)::date) FROM "CheckIn" c WHERE c."memberId" = m.id AND c.result = 'ALLOWED' AND c."checkedInAt" >= $2)::int AS "visitsNow",
              (SELECT count(DISTINCT (c."checkedInAt" AT TIME ZONE $4)::date) FROM "CheckIn" c WHERE c."memberId" = m.id AND c.result = 'ALLOWED' AND c."checkedInAt" >= $3 AND c."checkedInAt" < $2)::int AS "visitsBefore",
              (SELECT min(f."startDate") FROM "Membership" f WHERE f."memberId" = m.id AND f.status <> 'CANCELLED' AND ${NOT_TRIAL("f")}) AS "firstStart",
              EXISTS (SELECT 1 FROM "Membership" n WHERE n."memberId" = m.id AND n."startDate" > cur."endDate" AND n.status <> 'CANCELLED' AND ${NOT_TRIAL("n")}) AS renewed
         FROM cur JOIN "Member" m ON m.id = cur."memberId"
        WHERE m."deletedAt" IS NULL AND NOT m.prospect
          -- Back from a pause in the last ${BACK_FROM_FREEZE_DAYS} days: their missed visits were the pause, not a drop.
          AND NOT EXISTS (SELECT 1 FROM "MembershipFreeze" fz JOIN "Membership" fm ON fm.id = fz."membershipId"
                           WHERE fm."memberId" = m.id AND fz."endDate" < $1::date AND fz."endDate" >= $1::date - ${BACK_FROM_FREEZE_DAYS})`,
      today,
      t30,
      t60,
      tz
    )
  );

  const rows: LeavingRow[] = [];
  for (const r of raw) {
    const endDate = toDateString(r.endDate);
    const lastVisit = r.lastVisit ? localDate(r.lastVisit, tz) : null;
    const facts = {
      daysSinceVisit: lastVisit ? diffDays(lastVisit, today) : null,
      endsInDays: diffDays(today, endDate),
      visitsNow: r.visitsNow,
      visitsBefore: r.visitsBefore,
      memberForDays: r.firstStart ? diffDays(toDateString(r.firstStart), today) : 0,
    };
    let level = riskLevel(facts);
    // Already renewed: their plan "ending" is no risk, though a drop in visits still is.
    if (level === "high" && r.renewed) level = riskLevel({ ...facts, endsInDays: LEAVING_ENDS_WITHIN_DAYS + 1 });
    if (!level) continue;
    const name = `${r.firstName} ${r.lastName}`.trim();
    const phone = memberCrypto(ctx.gym.id, r.id).dec("phone", r.phoneEnc);
    rows.push({
      memberId: r.id,
      name,
      number: formatMemberNumber(r.memberNumber),
      photoFileId: r.photoFileId,
      plan: r.plan,
      endDate,
      endsInDays: facts.endsInDays,
      lastVisit,
      daysSinceVisit: facts.daysSinceVisit,
      visitsNow: r.visitsNow,
      visitsBefore: r.visitsBefore,
      level,
      phone,
      whatsappUrl: missYouMessage({ name, phone, gymName: ctx.gym.name }).url,
      contactedAt: r.contactedAt && diffDays(localDate(r.contactedAt, tz), today) < CONTACTED_DAYS ? r.contactedAt : null,
    });
  }
  // Not yet contacted first; then high before medium; high by soonest end, medium by the biggest drop.
  rows.sort(
    (a, b) =>
      Number(!!a.contactedAt) - Number(!!b.contactedAt) ||
      (a.level === b.level ? 0 : a.level === "high" ? -1 : 1) ||
      (a.level === "high" ? a.endsInDays - b.endsInDays : b.visitsBefore - b.visitsNow - (a.visitsBefore - a.visitsNow)) ||
      a.name.localeCompare(b.name)
  );
  return { today, rows };
}

export async function listLeaving(ctx: TenantContext) {
  assertReports(ctx);
  const { today, rows } = await loadLeaving(ctx);
  const open = rows.filter((r) => !r.contactedAt);
  return {
    today,
    rows,
    counts: { all: rows.length, high: rows.filter((r) => r.level === "high").length, medium: rows.filter((r) => r.level === "medium").length, toContact: open.length, highToContact: open.filter((r) => r.level === "high").length },
  };
}

/** "Mark contacted" on a row (reports.view, as the page). Recorded in the audit log. */
export async function markLeavingContacted(ctx: TenantContext, memberId: string, meta?: RequestMeta) {
  assertReports(ctx);
  assertCan(ctx, "members.view");
  await inTenant(ctx, async (tx) => {
    const m = await tx.member.findFirst({ where: { id: memberId, deletedAt: null }, select: { id: true } });
    if (!m) throw new NotFoundError("Member not found");
    await tx.member.update({ where: { id: m.id }, data: { leavingContactedAt: new Date(), leavingContactedById: ctx.staffId } });
    await recordAudit(tx, ctx, { action: "member.leaving_contacted", entityType: "Member", entityId: m.id }, meta);
  });
}

/** The list as CSV for calling (reports.export, csvExport). Phone numbers included; audited without names. */
export async function exportLeaving(ctx: TenantContext, meta: RequestMeta) {
  assertReports(ctx);
  assertCan(ctx, "reports.export");
  assertFeature(ctx, "csvExport");
  const { today, rows } = await loadLeaving(ctx);
  const headers = ["Member ID", "Name", "Phone", "Plan", "Ends", "Last visit", "Visits last 30 days", "Visits 30 days before", "Risk", "Contacted"];
  const cells = rows.map((r) => [
    r.number,
    r.name,
    r.phone ?? "",
    r.plan,
    r.endDate,
    r.lastVisit ?? "Never",
    String(r.visitsNow),
    String(r.visitsBefore),
    r.level === "high" ? "High" : "Medium",
    r.contactedAt ? localDate(r.contactedAt, ctx.gym.timezone) : "",
  ]);
  await inTenant(ctx, (tx) => recordAudit(tx, ctx, { action: "analytics.leaving.export", entityType: "Member", entityId: null, changes: { rows: cells.length } }, meta));
  return { filename: `${ctx.gym.slug}-likely-to-leave-${today}.csv`, csv: toCsv(headers, cells), rows: cells.length };
}

