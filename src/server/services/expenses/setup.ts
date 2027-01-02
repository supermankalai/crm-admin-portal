import "server-only";
import { monthFirstDay, monthLastDay, monthOf, type CountsAs } from "@/domain/expenses";
import type { ExpenseCategoryInput, ExpenseSettingsInput, ExpenseVendorInput } from "@/lib/validation/expenses";
import { recordAudit } from "@/server/audit/tenant-audit";
import type { Tx } from "@/server/db/context";
import { NotFoundError, ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { todayFor } from "@/server/services/members/shared";
import { assertCan, assertWritable, hasPermission, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { canManage, dbDate, ensureCategories, loadRules, type ExpenseRules } from "./common";

/** Setup › Expenses (owners): categories and budgets, vendors, and the rules. Plus what the add form needs. */

export type CategoryOption = { id: string; name: string; countsAs: CountsAs; budgetMinor: number | null };

/** Everything the Add expense form shows (anyone who can add). */
export async function expenseFormOptions(ctx: TenantContext) {
  assertCan(ctx, "expenses.add");
  return inTenant(ctx, async (tx) => {
    await ensureCategories(tx, ctx.gym.id);
    // One query at a time: a transaction has one connection, and pg warns (pg 9 refuses) on overlap.
    const categories = await tx.expenseCategory.findMany({ where: { archivedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, countsAs: true, monthlyBudgetMinor: true } });
    const vendors = await tx.expenseVendor.findMany({ where: { archivedAt: null }, orderBy: { name: "asc" }, take: 500, select: { id: true, name: true } });
    const locations = await tx.location.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
    const rules = await loadRules(tx, ctx.gym.id);
    return {
      today: todayFor(ctx),
      currency: ctx.gym.currency,
      canManage: canManage(ctx),
      categories: categories.map((c): CategoryOption => ({ id: c.id, name: c.name, countsAs: c.countsAs, budgetMinor: c.monthlyBudgetMinor })),
      vendors,
      locations: locations.length > 1 ? locations : [],
      deskLimitMinor: rules.deskLimitMinor,
      receiptRequired: rules.receiptRequired,
    };
  });
}

/** Setup › Expenses: categories with this month's spending, vendors with this year's, and the rules. */
export async function getExpenseSetup(ctx: TenantContext) {
  assertCan(ctx, "expenses.admin");
  const today = todayFor(ctx);
  const month = monthOf(today);
  return inTenant(ctx, async (tx) => {
    await ensureCategories(tx, ctx.gym.id);
    const categories = await tx.expenseCategory.findMany({ orderBy: [{ archivedAt: { sort: "asc", nulls: "first" } }, { sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, countsAs: true, monthlyBudgetMinor: true, archivedAt: true } });
    const spent = await tx.expense.groupBy({ by: ["categoryId"], where: { status: "APPROVED", spentOn: { gte: dbDate(monthFirstDay(month)), lte: dbDate(monthLastDay(month)) } }, _sum: { amountMinor: true } });
    const spentBy = new Map(spent.map((s) => [s.categoryId, s._sum.amountMinor ?? 0]));
    const vendors = await tx.expenseVendor.findMany({ where: { archivedAt: null }, orderBy: { name: "asc" }, take: 500, select: { id: true, name: true, phone: true, gstin: true, note: true } });
    const year = today.slice(0, 4);
    const paid = await tx.expense.groupBy({ by: ["vendorId"], where: { status: "APPROVED", vendorId: { not: null }, spentOn: { gte: dbDate(`${year}-01-01`), lte: dbDate(`${year}-12-31`) } }, _sum: { amountMinor: true } });
    const paidBy = new Map(paid.map((p) => [p.vendorId, p._sum.amountMinor ?? 0]));
    const last = await tx.expense.findMany({ where: { vendorId: { in: vendors.map((v) => v.id) } }, orderBy: { spentOn: "desc" }, distinct: ["vendorId"], select: { vendorId: true, method: true, category: { select: { name: true } } } });
    const usual = new Map(last.map((l) => [l.vendorId, { category: l.category.name, method: l.method }]));
    return {
      month,
      currency: ctx.gym.currency,
      rules: await loadRules(tx, ctx.gym.id),
      categories: categories.map((c) => ({ id: c.id, name: c.name, countsAs: c.countsAs, budgetMinor: c.monthlyBudgetMinor, hidden: c.archivedAt !== null, spentMinor: spentBy.get(c.id) ?? 0 })),
      vendors: vendors.map((v) => ({ ...v, paidThisYearMinor: paidBy.get(v.id) ?? 0, usual: usual.get(v.id) ?? null })),
    };
  });
}

async function assertUniqueCategory(tx: Tx, name: string, exceptId: string | null) {
  const clash = await tx.expenseCategory.count({ where: { name: { equals: name, mode: "insensitive" }, archivedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) } });
  if (clash) throw new ValidationError("There's already a category with that name.", { name: ["There's already a category with that name."] });
}

export async function saveExpenseCategory(ctx: TenantContext, categoryId: string | null, input: ExpenseCategoryInput, meta: RequestMeta) {
  assertCan(ctx, "expenses.admin");
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    await assertUniqueCategory(tx, input.name, categoryId);
    const data = { name: input.name, countsAs: input.countsAs, monthlyBudgetMinor: input.budget || null };
    let id = categoryId;
    if (id) {
      const found = await tx.expenseCategory.count({ where: { id } });
      if (!found) throw new NotFoundError("Category not found.");
      await tx.expenseCategory.update({ where: { id }, data, select: { id: true } });
    } else {
      const last = await tx.expenseCategory.aggregate({ _max: { sortOrder: true } });
      id = (await tx.expenseCategory.create({ data: { gymId: ctx.gym.id, ...data, sortOrder: (last._max.sortOrder ?? 0) + 1 }, select: { id: true } })).id;
    }
    await recordAudit(tx, ctx, { action: categoryId ? "expense_category.update" : "expense_category.create", entityType: "ExpenseCategory", entityId: id, changes: data }, meta);
    return { categoryId: id };
  });
}

/** Hide a category from the add form (its past expenses keep it), or bring it back. */
export async function setExpenseCategoryHidden(ctx: TenantContext, categoryId: string, hidden: boolean, meta: RequestMeta) {
  assertCan(ctx, "expenses.admin");
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    const cat = await tx.expenseCategory.findFirst({ where: { id: categoryId }, select: { id: true, name: true } });
    if (!cat) throw new NotFoundError("Category not found.");
    if (!hidden) await assertUniqueCategory(tx, cat.name, categoryId);
    if (hidden) {
      const bills = await tx.expenseBill.count({ where: { categoryId, stoppedAt: null } });
      if (bills) throw new ValidationError("A repeating bill uses this category. Change or stop the bill first.");
    }
    await tx.expenseCategory.update({ where: { id: categoryId }, data: { archivedAt: hidden ? new Date() : null }, select: { id: true } });
    await recordAudit(tx, ctx, { action: hidden ? "expense_category.hide" : "expense_category.show", entityType: "ExpenseCategory", entityId: categoryId }, meta);
  });
}

export async function saveExpenseVendor(ctx: TenantContext, vendorId: string | null, input: ExpenseVendorInput, meta: RequestMeta) {
  assertCan(ctx, "expenses.admin");
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    const clash = await tx.expenseVendor.count({ where: { name: { equals: input.name, mode: "insensitive" }, archivedAt: null, ...(vendorId ? { id: { not: vendorId } } : {}) } });
    if (clash) throw new ValidationError("There's already a vendor with that name.", { name: ["There's already a vendor with that name."] });
    let id = vendorId;
    if (id) {
      if (!(await tx.expenseVendor.count({ where: { id } }))) throw new NotFoundError("Vendor not found.");
      await tx.expenseVendor.update({ where: { id }, data: input, select: { id: true } });
    } else id = (await tx.expenseVendor.create({ data: { gymId: ctx.gym.id, ...input }, select: { id: true } })).id;
    await recordAudit(tx, ctx, { action: vendorId ? "expense_vendor.update" : "expense_vendor.create", entityType: "ExpenseVendor", entityId: id }, meta);
    return { vendorId: id };
  });
}

export async function archiveExpenseVendor(ctx: TenantContext, vendorId: string, meta: RequestMeta) {
  assertCan(ctx, "expenses.admin");
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    if (!(await tx.expenseVendor.count({ where: { id: vendorId } }))) throw new NotFoundError("Vendor not found.");
    await tx.expenseVendor.update({ where: { id: vendorId }, data: { archivedAt: new Date() }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "expense_vendor.archive", entityType: "ExpenseVendor", entityId: vendorId }, meta);
  });
}

export async function saveExpenseRules(ctx: TenantContext, input: ExpenseSettingsInput, meta: RequestMeta): Promise<ExpenseRules> {
  assertCan(ctx, "expenses.admin");
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    const data = { deskLimitMinor: input.deskLimit, budgetAlerts: input.budgetAlerts, billReminders: input.billReminders, warnRepeats: input.warnRepeats, receiptRequired: input.receiptRequired };
    await tx.expenseSettings.upsert({ where: { gymId: ctx.gym.id }, create: { gymId: ctx.gym.id, ...data }, update: data, select: { id: true } });
    await recordAudit(tx, ctx, { action: "expense_settings.update", entityType: "ExpenseSettings", entityId: ctx.gym.id, changes: data }, meta);
    return data;
  });
}

export const canSetUpExpenses = (ctx: TenantContext) => hasPermission(ctx, "expenses.admin");
