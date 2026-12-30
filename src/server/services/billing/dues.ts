import "server-only";
import { formatInvoiceNumber } from "@/domain/billing";
import { toDateString, type DateString } from "@/domain/dates";
import { dueLabel, duesTotals, groupDues, pickDues, type DueMemberRow, type DuesSort, type DuesView } from "@/domain/dues";
import { formatMemberNumber } from "@/domain/member-search";
import { csvMoney, toCsv } from "@/domain/reports";
import type { Tx } from "@/server/db/context";
import { recordAudit } from "@/server/audit/tenant-audit";
import { assertFeature } from "@/server/plan/limits";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { memberCrypto, todayFor, visibilityWhere } from "../members/shared";

type PaymentLine = { amountMinor: number; method: "CASH" | "CARD" | "TRANSFER" | "ONLINE"; receivedAt: Date; status: "COMPLETED" | "PARTIALLY_REFUNDED" | "REFUNDED" | "VOID" };

/**
 * Everyone who still owes money: open invoices with something left to pay, one row per member.
 * Test data is left out (like the Money totals). Trainers only see their own clients, and only
 * staff who can see payments get here at all.
 */
async function loadDues(ctx: TenantContext, tx: Tx, today: DateString): Promise<DueMemberRow[]> {
  const open = await tx.invoice.findMany({
    where: { status: "OPEN", deletedAt: null, isTest: false, member: visibilityWhere(ctx) },
    select: {
      id: true,
      number: true,
      description: true,
      totalMinor: true,
      amountPaidMinor: true,
      dueDate: true,
      memberId: true,
      member: { select: { firstName: true, lastName: true, memberNumber: true, phoneEnc: true, photoFileId: true } },
    },
  });
  return groupDues(
    open.map((i) => ({
      id: i.id,
      number: i.number,
      description: i.description,
      totalMinor: i.totalMinor,
      amountPaidMinor: i.amountPaidMinor,
      dueDate: toDateString(i.dueDate),
      memberId: i.memberId,
      memberName: `${i.member.firstName} ${i.member.lastName}`,
      memberNumber: i.member.memberNumber,
      phone: memberCrypto(ctx.gym.id, i.memberId).dec("phone", i.member.phoneEnc),
      photoFileId: i.member.photoFileId,
    })),
    today
  );
}

/** Each member's latest payment (any invoice) that wasn't voided or fully refunded. */
async function lastPayments(tx: Tx, memberIds: string[]): Promise<Map<string, PaymentLine>> {
  if (!memberIds.length) return new Map();
  const found = await tx.payment.findMany({
    where: { memberId: { in: memberIds }, deletedAt: null, isTest: false, status: { notIn: ["VOID", "REFUNDED"] } },
    orderBy: { receivedAt: "desc" },
    distinct: ["memberId"],
    select: { memberId: true, amountMinor: true, method: true, receivedAt: true, status: true },
  });
  return new Map(found.map((p) => [p.memberId, p]));
}

export type DuesListOptions = { view?: DuesView; sort?: DuesSort; q?: string };

/** The Pending payments page: totals over everyone, the counts per view, and the picked rows. */
export async function listDues(ctx: TenantContext, opts: DuesListOptions) {
  assertCan(ctx, "payments.view");
  const today = todayFor(ctx);
  return inTenant(ctx, async (tx) => {
    const all = await loadDues(ctx, tx, today);
    const rows = pickDues(all, opts);
    const last = await lastPayments(tx, rows.map((r) => r.memberId));
    const invoiceIds = rows.flatMap((r) => r.invoices.map((i) => i.id));
    const paid = invoiceIds.length
      ? await tx.payment.findMany({
          where: { invoiceId: { in: invoiceIds }, deletedAt: null, status: { not: "VOID" } },
          orderBy: { receivedAt: "asc" },
          select: { invoiceId: true, amountMinor: true, method: true, receivedAt: true, status: true },
        })
      : [];
    const paymentsBy = new Map<string, PaymentLine[]>();
    for (const p of paid) paymentsBy.set(p.invoiceId!, [...(paymentsBy.get(p.invoiceId!) ?? []), p]);
    const overdue = all.filter((r) => r.overdue).length;
    return {
      today,
      totals: duesTotals(all, today),
      counts: { all: all.length, overdue, soon: all.length - overdue },
      rows: rows.map((r) => ({
        ...r,
        due: dueLabel(r.oldestDueDate, today),
        lastPayment: last.get(r.memberId) ?? null,
        invoices: r.invoices.map((i) => ({ ...i, due: dueLabel(i.dueDate, today), payments: paymentsBy.get(i.id) ?? [] })),
      })),
    };
  });
}

export type DuesList = Awaited<ReturnType<typeof listDues>>;

/** The Desk card: the totals and the three members who owe the most. */
export async function duesSummary(ctx: TenantContext) {
  assertCan(ctx, "payments.view");
  const today = todayFor(ctx);
  return inTenant(ctx, async (tx) => {
    const all = await loadDues(ctx, tx, today);
    return {
      totals: duesTotals(all, today),
      top: pickDues(all, { sort: "amount" })
        .slice(0, 3)
        .map((r) => ({ memberId: r.memberId, name: r.name, pendingMinor: r.pendingMinor, due: dueLabel(r.oldestDueDate, today) })),
    };
  });
}

/**
 * The list as filtered on the page, one row per invoice, as a CSV. Same rules as the members
 * export: the export permission and the plan's CSV feature; audited with the filters and the row
 * count, never names or the search text.
 */
export async function exportDues(ctx: TenantContext, opts: DuesListOptions, meta: RequestMeta): Promise<{ filename: string; csv: string; rows: number }> {
  assertCan(ctx, "payments.view");
  assertCan(ctx, "reports.export");
  assertFeature(ctx, "csvExport");
  const today = todayFor(ctx);
  const rows = await inTenant(ctx, async (tx) => pickDues(await loadDues(ctx, tx, today), opts));
  const headers = ["Member ID", "Name", "Phone", "Invoice", "For", "Total", "Paid", "Pending", "Due date", "Status"];
  const cells = rows.flatMap((r) =>
    r.invoices.map((i) => [
      formatMemberNumber(r.memberNumber),
      r.name,
      r.phone ?? "",
      formatInvoiceNumber(i.number),
      i.description ?? "",
      csvMoney(i.totalMinor),
      csvMoney(i.amountPaidMinor),
      csvMoney(i.pendingMinor),
      i.dueDate,
      dueLabel(i.dueDate, today).text,
    ])
  );
  const { q, ...rest } = opts;
  await inTenant(ctx, (tx) =>
    recordAudit(tx, ctx, { action: "dues.export", entityType: "Invoice", entityId: null, changes: { ...rest, search: !!q, rows: cells.length } }, meta)
  );
  return { filename: `${ctx.gym.slug}-pending-payments-${today}.csv`, csv: toCsv(headers, cells), rows: cells.length };
}
