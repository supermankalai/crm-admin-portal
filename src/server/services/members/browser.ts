import "server-only";
import { formatMemberNumber } from "@/domain/member-search";
import { memberRowStatus, type RowTone } from "@/domain/member-list";
import type { TenantContext } from "@/server/tenant/types";
import { listMembers, type MemberListFilters } from "./list";
import { todayFor } from "./shared";

/** One row of the members split-view list: only what the row shows, wording already decided. */
export type BrowserRow = { id: string; name: string; number: string; photoFileId: string | null; tone: RowTone; status: string };
export type BrowserList = { rows: BrowserRow[]; total: number; page: number; pageCount: number };

/** A page of the members list for the split view (server-rendered first page and the client's fetches). */
export async function browserList(ctx: TenantContext, filters: Pick<MemberListFilters, "q" | "status" | "sort" | "page">): Promise<BrowserList> {
  const today = todayFor(ctx);
  const r = await listMembers(ctx, filters);
  return {
    total: r.total,
    page: r.page,
    pageCount: r.pageCount,
    rows: r.rows.map((m) => {
      const s = memberRowStatus(m, today);
      return { id: m.id, name: m.name, number: formatMemberNumber(m.memberNumber), photoFileId: m.photoFileId, tone: s.tone, status: s.text };
    }),
  };
}
