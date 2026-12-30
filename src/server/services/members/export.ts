import "server-only";
import { localDate } from "@/domain/dates";
import { formatMemberNumber } from "@/domain/member-search";
import { memberRowStatus } from "@/domain/member-list";
import { csvMoney, toCsv } from "@/domain/reports";
import { recordAudit } from "@/server/audit/tenant-audit";
import { assertFeature } from "@/server/plan/limits";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { MEMBER_ROW_SELECT, memberListRow, memberListWhere, type MemberListFilters } from "./list";
import { todayFor } from "./shared";

/** More rows than any gym's list; a bigger export would be cut here. */
export const MEMBER_EXPORT_LIMIT = 20_000;

/**
 * The members in the list as it is filtered now, as a CSV (opens in Excel or Google Sheets).
 * Needs the export permission and the plan's CSV feature, like report exports. Audited with the
 * filters and the row count, never the contents or the search text (it can be a name or phone).
 */
export async function exportMembers(ctx: TenantContext, filters: Omit<MemberListFilters, "page" | "includeProspects">, meta: RequestMeta): Promise<{ filename: string; csv: string; rows: number }> {
  assertCan(ctx, "members.view");
  assertCan(ctx, "reports.export");
  assertFeature(ctx, "csvExport");
  const today = todayFor(ctx);
  const tz = ctx.gym.timezone;

  const rows = await inTenant(ctx, async (tx) => {
    const where = await memberListWhere(ctx, tx, filters, today);
    const found = await tx.member.findMany({ where, orderBy: [{ memberNumber: "asc" }], take: MEMBER_EXPORT_LIMIT, select: MEMBER_ROW_SELECT });
    return found.map((m) => memberListRow(ctx, m, today));
  });

  // What each member still owes, for staff who can see payments.
  const withDues = ctx.permissions.has("payments.view");
  const headers = ["Member ID", "Name", "Phone", "Email", "Plan", "Ends", "Status", "Last visit", "Joined", ...(withDues ? ["Pending"] : [])];
  const cells = rows.map((m) => [
    formatMemberNumber(m.memberNumber),
    m.name,
    m.phone ?? "",
    m.email ?? "",
    m.planName ?? "",
    m.endDate ?? "",
    memberRowStatus(m, today).text,
    m.lastVisit ? localDate(m.lastVisit, tz) : "",
    localDate(m.joinedAt, tz),
    ...(withDues ? [csvMoney(m.pendingMinor ?? 0)] : []),
  ]);

  const { q, ...rest } = filters;
  await inTenant(ctx, (tx) =>
    recordAudit(tx, ctx, { action: "member.export", entityType: "Member", entityId: null, changes: { ...rest, search: !!q, rows: rows.length } }, meta)
  );
  return { filename: `${ctx.gym.slug}-members-${today}.csv`, csv: toCsv(headers, cells), rows: rows.length };
}
