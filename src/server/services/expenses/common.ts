import "server-only";
import { fromDateString, toDateString, type DateString } from "@/domain/dates";
import { DEFAULT_DESK_LIMIT_MINOR, DEFAULT_EXPENSE_CATEGORIES } from "@/domain/expenses";
import type { Tx } from "@/server/db/context";
import { ForbiddenError } from "@/server/errors";
import { hasPermission } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";

/**
 * Shared pieces of expenses (docs/superpowers/plans/2027-01-02-expenses.md). Every query runs inside
 * inTenant, so RLS keeps it to the gym's staff; who among them sees what is decided here.
 */

export type ExpenseRules = { deskLimitMinor: number; budgetAlerts: boolean; billReminders: boolean; warnRepeats: boolean; receiptRequired: boolean };

export const DEFAULT_RULES: ExpenseRules = { deskLimitMinor: DEFAULT_DESK_LIMIT_MINOR, budgetAlerts: true, billReminders: true, warnRepeats: true, receiptRequired: false };

export async function loadRules(tx: Tx, gymId: string): Promise<ExpenseRules> {
  const row = await tx.expenseSettings.findUnique({ where: { gymId }, select: { deskLimitMinor: true, budgetAlerts: true, billReminders: true, warnRepeats: true, receiptRequired: true } });
  return row ?? DEFAULT_RULES;
}

/** Copy in any ready-made category this gym doesn't have yet (a hidden one still counts as had). */
export async function ensureCategories(tx: Tx, gymId: string) {
  const have = await tx.expenseCategory.count({ where: { gymId, builtinKey: { not: null } } });
  if (have >= DEFAULT_EXPENSE_CATEGORIES.length) return;
  await tx.expenseCategory.createMany({
    data: DEFAULT_EXPENSE_CATEGORIES.map((c, i) => ({ gymId, builtinKey: c.key, name: c.name, countsAs: c.countsAs, sortOrder: i })),
    skipDuplicates: true,
  });
}

/** Find a vendor by name (any case), or save a new one. Null for an empty name. */
export async function vendorFor(tx: Tx, gymId: string, name: string | null): Promise<string | null> {
  if (!name) return null;
  const found = await tx.expenseVendor.findFirst({ where: { gymId, name: { equals: name, mode: "insensitive" } }, orderBy: { archivedAt: { sort: "asc", nulls: "first" } }, select: { id: true, archivedAt: true } });
  if (found) {
    if (found.archivedAt) await tx.expenseVendor.update({ where: { id: found.id }, data: { archivedAt: null }, select: { id: true } });
    return found.id;
  }
  return (await tx.expenseVendor.create({ data: { gymId, name }, select: { id: true } })).id;
}

export const canManage = (ctx: TenantContext) => hasPermission(ctx, "expenses.manage");

/** Front desk sees only what they added; managers and owners see all. */
export function visibleWhere(ctx: TenantContext) {
  if (canManage(ctx)) return {};
  if (!hasPermission(ctx, "expenses.add") || !ctx.staffId) throw new ForbiddenError();
  return { addedById: ctx.staffId };
}

export const dbDate = (d: DateString) => fromDateString(d);
export const dateOf = (d: Date) => toDateString(d);
