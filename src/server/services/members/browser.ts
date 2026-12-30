import "server-only";
import { localDate, type DateString } from "@/domain/dates";
import { formatMemberNumber } from "@/domain/member-search";
import { formatMoney } from "@/domain/money";
import { memberRowStatus, type RowTone } from "@/domain/member-list";
import type { TenantContext } from "@/server/tenant/types";
import { listMembers, MEMBER_PAGE_SIZE, type MemberListFilters } from "./list";
import { todayFor } from "./shared";

/** One row of the members table: only what the row shows, wording already decided. Dates are the gym's days. */
export type BrowserRow = {
  id: string;
  name: string;
  number: string;
  photoFileId: string | null;
  tone: RowTone;
  status: string;
  phone: string | null;
  plan: string | null;
  endDate: DateString | null;
  lastVisit: DateString | null;
  joined: DateString;
  /** Still owed, ready to show ("₹1,000.00"); null when nothing is owed or the user can't see payments. */
  pending: string | null;
};
export type BrowserList = { rows: BrowserRow[]; total: number; page: number; pageCount: number; pageSize: number };

/** A page of the members table (server-rendered first page and the client's fetches). */
export async function browserList(ctx: TenantContext, filters: Omit<MemberListFilters, "includeProspects">): Promise<BrowserList> {
  const today = todayFor(ctx);
  const tz = ctx.gym.timezone;
  const r = await listMembers(ctx, filters);
  return {
    total: r.total,
    page: r.page,
    pageCount: r.pageCount,
    pageSize: MEMBER_PAGE_SIZE,
    rows: r.rows.map((m) => {
      const s = memberRowStatus(m, today);
      return {
        id: m.id,
        name: m.name,
        number: formatMemberNumber(m.memberNumber),
        photoFileId: m.photoFileId,
        tone: s.tone,
        status: s.text,
        phone: m.phone,
        plan: m.planName,
        endDate: m.endDate,
        lastVisit: m.lastVisit ? localDate(m.lastVisit, tz) : null,
        joined: localDate(m.joinedAt, tz),
        pending: m.pendingMinor ? formatMoney(m.pendingMinor, ctx.gym.currency) : null,
      };
    }),
  };
}
