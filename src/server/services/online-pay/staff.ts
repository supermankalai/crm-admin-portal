import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { formatMemberNumber } from "@/domain/member-search";
import { BILLING_PAGE_SIZE } from "@/server/services/billing/queries";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";

/** Payments → Online purchases: what staff follow up (docs/ONLINE_PAYMENTS.md). */

export const ONLINE_PURCHASE_FILTERS = ["open", "problem", "all"] as const;
export type OnlinePurchaseFilter = (typeof ONLINE_PURCHASE_FILTERS)[number];

const WHERE: Record<OnlinePurchaseFilter, Prisma.OnlinePlanPurchaseWhereInput> = {
  open: { status: "CREATED" },
  // Money received but not applied, and payments that didn't finish.
  problem: { OR: [{ status: "CREATED", applyError: { not: null } }, { status: { in: ["FAILED", "EXPIRED"] } }] },
  all: {},
};

export async function listOnlinePurchases(ctx: TenantContext, filters: { status?: OnlinePurchaseFilter; page: number }) {
  assertCan(ctx, "payments.record");
  const status = filters.status ?? "open";
  const page = Math.max(1, filters.page || 1);
  return inTenant(ctx, async (tx) => {
    const [total, open, problem] = await Promise.all([tx.onlinePlanPurchase.count({ where: WHERE[status] }), tx.onlinePlanPurchase.count({ where: WHERE.open }), tx.onlinePlanPurchase.count({ where: WHERE.problem })]);
    const rows = await tx.onlinePlanPurchase.findMany({
      where: WHERE[status],
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * BILLING_PAGE_SIZE,
      take: BILLING_PAGE_SIZE,
      select: {
        id: true,
        planName: true,
        totalMinor: true,
        currency: true,
        status: true,
        testMode: true,
        applyError: true,
        failureReason: true,
        orderId: true,
        paymentId: true,
        invoiceId: true,
        createdAt: true,
        paidAt: true,
        member: { select: { id: true, firstName: true, lastName: true, memberNumber: true } },
      },
    });
    return {
      status,
      page,
      total,
      pageCount: Math.max(1, Math.ceil(total / BILLING_PAGE_SIZE)),
      counts: { open, problem },
      rows: rows.map(({ member, ...p }) => ({ ...p, memberId: member.id, memberName: `${member.firstName} ${member.lastName}`, memberNumber: formatMemberNumber(member.memberNumber) })),
    };
  });
}
