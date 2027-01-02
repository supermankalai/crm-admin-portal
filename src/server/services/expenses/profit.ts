import "server-only";
import { addDays } from "@/domain/dates";
import { addMonths, breakEvenMembers, budgetPercent, costPerMember, EXPENSE_METHODS, monthFirstDay, monthLastDay, monthOf, per100, profitOf, type CountsAs, type MonthString } from "@/domain/expenses";
import { assertFeature } from "@/server/plan/limits";
import { COVERS } from "@/server/services/analytics/shared";
import { loadMonthlyRevenue } from "@/server/services/analytics/members";
import { todayFor } from "@/server/services/members/shared";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { dateOf, dbDate } from "./common";

/**
 * Profit = money collected in the month (payments less refunds, the same figure as Analytics ›
 * Money) − approved expenses dated in that month. Running costs and big purchases are kept apart:
 * cost per member and break-even use running costs only.
 */

function assertProfit(ctx: TenantContext) {
  assertCan(ctx, "expenses.manage");
  assertCan(ctx, "dashboard.financials");
}

type SpendRow = { m: string; categoryId: string; total: bigint };

async function spendByMonth(ctx: TenantContext, first: MonthString, last: MonthString) {
  const rows = await inTenant(ctx, (tx) =>
    tx.$queryRawUnsafe<SpendRow[]>(
      `SELECT to_char("spentOn", 'YYYY-MM') AS m, "categoryId", sum("amountMinor")::bigint AS total
         FROM "Expense" WHERE status = 'APPROVED' AND "spentOn" >= $1::date AND "spentOn" <= $2::date GROUP BY 1, 2`,
      monthFirstDay(first),
      monthLastDay(last)
    )
  );
  const by = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (!by.has(r.m)) by.set(r.m, new Map());
    by.get(r.m)!.set(r.categoryId, Number(r.total));
  }
  return by;
}

async function categoriesOf(ctx: TenantContext) {
  const cats = await inTenant(ctx, (tx) => tx.expenseCategory.findMany({ select: { id: true, name: true, countsAs: true, monthlyBudgetMinor: true, archivedAt: true, sortOrder: true } }));
  return new Map(cats.map((c) => [c.id, c]));
}

function split(spend: Map<string, number> | undefined, cats: Map<string, { countsAs: CountsAs }>) {
  let running = 0;
  let big = 0;
  for (const [id, v] of spend ?? []) if (cats.get(id)?.countsAs === "BIG_PURCHASE") big += v;
    else running += v;
  return { running, big };
}

/** Analytics › Profit for one month (default: this month), with the 12 months before it. */
export async function profitReport(ctx: TenantContext, month?: MonthString) {
  assertProfit(ctx);
  assertFeature(ctx, "reports");
  const today = todayFor(ctx);
  const current = monthOf(today);
  const m = month && month <= current ? month : current;
  const months = Array.from({ length: 12 }, (_, i) => addMonths(m, i - 11));
  const [collected, spend, cats] = await Promise.all([loadMonthlyRevenue(ctx, months.map(monthFirstDay)), spendByMonth(ctx, months[0], m), categoriesOf(ctx)]);

  const series = months.map((mm, i) => {
    const s = split(spend.get(mm), cats);
    return { month: mm, ...profitOf(collected[i], s.running, s.big) };
  });
  const now = series[11];
  const before = series[10];

  // Active members at the month's end (today for this month), for cost per member and break-even.
  const day = m === current ? today : monthLastDay(m);
  const [{ active }] = await inTenant(ctx, (tx) =>
    tx.$queryRawUnsafe<{ active: number }[]>(`SELECT count(DISTINCT s."memberId")::int AS active FROM "Membership" s JOIN "Member" m ON m.id = s."memberId" WHERE m."deletedAt" IS NULL AND ${COVERS("s", "$1::date")}`, day)
  );

  const thisSpend = spend.get(m) ?? new Map<string, number>();
  const lastSpend = spend.get(addMonths(m, -1)) ?? new Map<string, number>();
  const ids = new Set([...thisSpend.keys(), ...lastSpend.keys(), ...[...cats.values()].filter((c) => c.monthlyBudgetMinor && !c.archivedAt).map((c) => c.id)]);
  const categories = [...ids]
    .map((id) => {
      const c = cats.get(id)!;
      const nowMinor = thisSpend.get(id) ?? 0;
      const beforeMinor = lastSpend.get(id) ?? 0;
      return { id, name: c.name, countsAs: c.countsAs, nowMinor, beforeMinor, changeMinor: nowMinor - beforeMinor, budgetMinor: c.monthlyBudgetMinor, budgetPercent: budgetPercent(nowMinor, c.monthlyBudgetMinor) };
    })
    .sort((a, b) => b.nowMinor - a.nowMinor || b.beforeMinor - a.beforeMinor);
  const budgeted = categories.filter((c) => c.budgetMinor && c.countsAs === "RUNNING");

  // Other views of the same month: by vendor, by how it was paid, and GST on bills.
  const monthWhere = { status: "APPROVED" as const, spentOn: { gte: dbDate(monthFirstDay(m)), lte: dbDate(monthLastDay(m)) } };
  const extra = await inTenant(ctx, async (tx) => {
    const vendors = await tx.expense.groupBy({ by: ["vendorId"], where: { ...monthWhere, vendorId: { not: null } }, _sum: { amountMinor: true }, orderBy: { _sum: { amountMinor: "desc" } }, take: 5 });
    const names = new Map((await tx.expenseVendor.findMany({ where: { id: { in: vendors.map((v) => v.vendorId!) } }, select: { id: true, name: true } })).map((v) => [v.id, v.name]));
    const methods = await tx.expense.groupBy({ by: ["method"], where: monthWhere, _sum: { amountMinor: true } });
    const gst = await tx.expense.aggregate({ where: monthWhere, _sum: { gstMinor: true } });
    const pending = await tx.expense.aggregate({ where: { status: "PENDING" }, _sum: { amountMinor: true }, _count: true });
    return {
      topVendors: vendors.map((v) => ({ name: names.get(v.vendorId!) ?? "—", amountMinor: v._sum.amountMinor ?? 0 })),
      byMethod: EXPENSE_METHODS.map((k) => ({ method: k, amountMinor: methods.find((x) => x.method === k)?._sum.amountMinor ?? 0 })).filter((x) => x.amountMinor > 0),
      gstMinor: gst._sum.gstMinor ?? 0,
      pending: { count: pending._count, amountMinor: pending._sum.amountMinor ?? 0 },
    };
  });

  return {
    month: m,
    current,
    isCurrentMonth: m === current,
    currency: ctx.gym.currency,
    figures: now,
    previous: before,
    series,
    activeMembers: active,
    costPerMemberMinor: costPerMember(now.runningMinor, active),
    breakEvenMembers: breakEvenMembers(now.runningMinor, now.collectedMinor, active),
    // Three categories + "Everything else" + Profit: at most five parts, one colour each.
    per100: per100(categories.map((c) => ({ label: c.name, amountMinor: c.nowMinor })), now.collectedMinor, 3),
    categories,
    budget: { totalMinor: budgeted.reduce((s, c) => s + (c.budgetMinor ?? 0), 0), spentMinor: budgeted.reduce((s, c) => s + c.nowMinor, 0) },
    biggestRises: categories.filter((c) => c.changeMinor > 0).sort((a, b) => b.changeMinor - a.changeMinor).slice(0, 3).map((c) => ({ name: c.name, changeMinor: c.changeMinor })),
    ...extra,
  };
}

/** The Desk and phone Home card: this month and last, bills due this week, the latest expenses. */
export async function profitSnapshot(ctx: TenantContext) {
  assertProfit(ctx);
  const today = todayFor(ctx);
  const m = monthOf(today);
  const months = [addMonths(m, -1), m];
  const [collected, spend, cats] = await Promise.all([loadMonthlyRevenue(ctx, months.map(monthFirstDay)), spendByMonth(ctx, months[0], m), categoriesOf(ctx)]);
  const figures = months.map((mm, i) => {
    const s = split(spend.get(mm), cats);
    return { month: mm, ...profitOf(collected[i], s.running, s.big) };
  });
  const rest = await inTenant(ctx, async (tx) => {
    const dues = await tx.expenseBillDue.findMany({
      where: { status: "OPEN", dueOn: { lte: dbDate(addDays(today, 7)) }, bill: { stoppedAt: null } },
      orderBy: { dueOn: "asc" },
      take: 20,
      select: { id: true, dueOn: true, amountMinor: true, paidMinor: true, bill: { select: { name: true, amountMinor: true } } },
    });
    const latest = await tx.expense.findMany({
      where: { status: "APPROVED" },
      orderBy: [{ spentOn: "desc" }, { createdAt: "desc" }],
      take: 5,
      select: { id: true, title: true, spentOn: true, amountMinor: true, method: true, category: { select: { name: true } }, addedBy: { select: { user: { select: { name: true } } } } },
    });
    const pending = await tx.expense.count({ where: { status: "PENDING" } });
    return {
      billsDue: dues.map((d) => {
        const amount = d.amountMinor ?? d.bill.amountMinor;
        return { id: d.id, name: d.bill.name, dueOn: dateOf(d.dueOn), leftMinor: amount === null ? null : Math.max(0, amount - d.paidMinor) };
      }),
      latest: latest.map((e) => ({ id: e.id, title: e.title ?? e.category.name, category: e.category.name, spentOn: dateOf(e.spentOn), amountMinor: e.amountMinor, method: e.method, by: e.addedBy?.user.name ?? null })),
      pendingApprovals: pending,
    };
  });
  return { today, currency: ctx.gym.currency, previous: figures[0], current: figures[1], ...rest };
}
