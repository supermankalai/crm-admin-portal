import "server-only";
import { addDays, formatDate, type DateString } from "@/domain/dates";
import {
  addMonths,
  EXPENSE_METHOD_LABELS,
  isLikelyRepeat,
  monthFirstDay,
  monthLastDay,
  monthOf,
  needsApproval,
  PAID_FROM_LABELS,
  receiptMissing,
  type ExpenseMethod,
  type ExpenseStatus,
  type MonthString,
  type PaidFrom,
} from "@/domain/expenses";
import { csvMoney, toCsv } from "@/domain/reports";
import { formatMoneyFigure } from "@/domain/money";
import type { ExpenseFilters, ExpenseInput } from "@/lib/validation/expenses";
import { recordAudit } from "@/server/audit/tenant-audit";
import type { Tx } from "@/server/db/context";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { assertFeature } from "@/server/plan/limits";
import type { RequestMeta } from "@/server/security/request-meta";
import { todayFor } from "@/server/services/members/shared";
import { getStorage, inspectReceipt, storageKey } from "@/server/storage";
import { assertCan, assertWritable, hasPermission, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { canManage, dateOf, dbDate, loadRules, vendorFor, visibleWhere } from "./common";

/**
 * Expenses: add, list, edit, approve, delete, bill photos and export. Front desk adds up to the gym's
 * limit on their own; above it the owner approves first. Only approved expenses count anywhere.
 */

const ROW_SELECT = {
  id: true,
  spentOn: true,
  title: true,
  amountMinor: true,
  gstMinor: true,
  billNumber: true,
  method: true,
  paidFrom: true,
  status: true,
  declineReason: true,
  receiptId: true,
  billDueId: true,
  addedById: true,
  imported: true,
  createdAt: true,
  category: { select: { id: true, name: true, countsAs: true } },
  vendor: { select: { id: true, name: true } },
  location: { select: { id: true, name: true } },
  addedBy: { select: { user: { select: { name: true } } } },
  receipt: { select: { mimeType: true } },
} as const;

type RowRecord = {
  id: string;
  spentOn: Date;
  title: string | null;
  amountMinor: number;
  gstMinor: number | null;
  billNumber: string | null;
  method: ExpenseMethod;
  paidFrom: PaidFrom;
  status: ExpenseStatus;
  declineReason: string | null;
  receiptId: string | null;
  billDueId: string | null;
  addedById: string | null;
  imported: boolean;
  createdAt: Date;
  category: { id: string; name: string; countsAs: "RUNNING" | "BIG_PURCHASE" };
  vendor: { id: string; name: string } | null;
  location: { id: string; name: string } | null;
  addedBy: { user: { name: string } } | null;
  receipt: { mimeType: string } | null;
};

export type ExpenseRow = ReturnType<typeof rowView>;

function rowView(r: RowRecord) {
  return {
    id: r.id,
    spentOn: dateOf(r.spentOn),
    title: r.title,
    amountMinor: r.amountMinor,
    gstMinor: r.gstMinor,
    billNumber: r.billNumber,
    method: r.method,
    paidFrom: r.paidFrom,
    status: r.status,
    declineReason: r.declineReason,
    category: r.category,
    vendor: r.vendor,
    location: r.location,
    addedById: r.addedById,
    /** Who added it; "GymPilot" when a repeating bill recorded itself, "Import" for imported rows. */
    addedBy: r.addedBy?.user.name ?? (r.imported ? "Import" : r.billDueId ? "GymPilot" : "—"),
    receipt: r.receiptId ? { id: r.receiptId, pdf: r.receipt?.mimeType === "application/pdf" } : null,
    fromBill: r.billDueId !== null,
    createdAt: r.createdAt.toISOString(),
  };
}

const monthRange = (month: MonthString) => ({ gte: dbDate(monthFirstDay(month)), lte: dbDate(monthLastDay(month)) });

function filterWhere(ctx: TenantContext, f: ExpenseFilters, month: MonthString) {
  const q = f.q?.trim();
  return {
    ...visibleWhere(ctx),
    spentOn: monthRange(month),
    ...(f.category ? { categoryId: f.category } : {}),
    ...(f.method ? { method: f.method } : {}),
    ...(f.status ? { status: f.status } : {}),
    ...(f.location ? { locationId: f.location } : {}),
    ...(q
      ? { OR: [{ title: { contains: q, mode: "insensitive" as const } }, { billNumber: { contains: q, mode: "insensitive" as const } }, { vendor: { name: { contains: q, mode: "insensitive" as const } } }, { category: { name: { contains: q, mode: "insensitive" as const } } }] }
      : {}),
  };
}

/** Approved spending in a month (all of it, whoever added it). */
export async function spentIn(tx: Tx, month: MonthString) {
  const rows = await tx.expense.groupBy({ by: ["categoryId"], where: { status: "APPROVED", spentOn: monthRange(month) }, _sum: { amountMinor: true } });
  return new Map(rows.map((r) => [r.categoryId, r._sum.amountMinor ?? 0]));
}

/** Money › Expenses: the month's expenses as filtered, with totals; owners and managers also get the month's summary. */
export async function listExpenses(ctx: TenantContext, filters: ExpenseFilters) {
  assertCan(ctx, "expenses.add");
  const today = todayFor(ctx);
  const month = filters.month ?? monthOf(today);
  const manage = canManage(ctx);
  return inTenant(ctx, async (tx) => {
    const where = filterWhere(ctx, filters, month);
    const rows = await tx.expense.findMany({ where, orderBy: [{ spentOn: "desc" }, { createdAt: "desc" }], take: 500, select: ROW_SELECT });
    const totals = await tx.expense.aggregate({ where: { ...where, status: "APPROVED" }, _sum: { amountMinor: true }, _count: true });
    const pending = await tx.expense.findMany({ where: { ...visibleWhere(ctx), status: "PENDING" }, orderBy: { createdAt: "asc" }, take: 50, select: ROW_SELECT });

    let summary = null;
    if (manage) {
      const [now, before] = [await spentIn(tx, month), await spentIn(tx, addMonths(month, -1))];
      const cats = await tx.expenseCategory.findMany({ where: { archivedAt: null, countsAs: "RUNNING" }, select: { id: true, monthlyBudgetMinor: true } });
      const sum = (m: Map<string, number>) => [...m.values()].reduce((s, v) => s + v, 0);
      const budgetMinor = cats.reduce((s, c) => s + (c.monthlyBudgetMinor ?? 0), 0);
      const budgetSpentMinor = cats.filter((c) => c.monthlyBudgetMinor).reduce((s, c) => s + (now.get(c.id) ?? 0), 0);
      const dues = await tx.expenseBillDue.findMany({
        where: { status: "OPEN", dueOn: { lte: dbDate(addDays(today, 7)) }, bill: { stoppedAt: null } },
        orderBy: { dueOn: "asc" },
        select: { dueOn: true, amountMinor: true, paidMinor: true, bill: { select: { name: true, amountMinor: true } } },
      });
      summary = {
        spentMinor: sum(now),
        previousMinor: sum(before),
        budgetMinor,
        budgetSpentMinor,
        billsDue: {
          count: dues.length,
          totalMinor: dues.reduce((s, d) => s + Math.max(0, (d.amountMinor ?? d.bill.amountMinor ?? 0) - d.paidMinor), 0),
          next: dues[0] ? { name: dues[0].bill.name, dueOn: dateOf(dues[0].dueOn) } : null,
        },
      };
    }
    return {
      month,
      today,
      currency: ctx.gym.currency,
      canManage: manage,
      canApprove: hasPermission(ctx, "expenses.admin"),
      rows: rows.map(rowView),
      approvedTotalMinor: totals._sum.amountMinor ?? 0,
      approvedCount: totals._count,
      pending: pending.map(rowView),
      summary,
    };
  });
}

export async function getExpense(ctx: TenantContext, expenseId: string) {
  assertCan(ctx, "expenses.add");
  const row = await inTenant(ctx, (tx) => tx.expense.findFirst({ where: { id: expenseId, ...visibleWhere(ctx) }, select: ROW_SELECT }));
  if (!row) throw new NotFoundError("Expense not found.");
  return rowView(row);
}

/** Part payments of a repeating bill: recount what's paid and open or close the due. */
/**
 * Row locks for read-then-write changes: paying a due, approving an expense. Two people (or the jobs
 * run) doing it at once wait for each other instead of both acting on what they read before.
 */
export async function lockDue(tx: Tx, dueId: string) {
  await tx.$queryRaw`SELECT id FROM "ExpenseBillDue" WHERE id = ${dueId} FOR UPDATE`;
}

async function lockExpense(tx: Tx, expenseId: string) {
  await tx.$queryRaw`SELECT id FROM "Expense" WHERE id = ${expenseId} FOR UPDATE`;
}

/** Call with the due locked (lockDue). */
export async function syncDue(tx: Tx, dueId: string) {
  const due = await tx.expenseBillDue.findFirst({ where: { id: dueId }, select: { id: true, status: true, amountMinor: true, bill: { select: { amountMinor: true } } } });
  if (!due) return;
  const paid = (await tx.expense.aggregate({ where: { billDueId: dueId, status: "APPROVED" }, _sum: { amountMinor: true } }))._sum.amountMinor ?? 0;
  const amount = due.amountMinor ?? due.bill.amountMinor;
  const status = amount !== null && paid >= amount ? "PAID" : due.status === "SKIPPED" && paid === 0 ? "SKIPPED" : "OPEN";
  await tx.expenseBillDue.update({ where: { id: dueId }, data: { paidMinor: paid, status }, select: { id: true } });
}

function repeatMessage(ctx: TenantContext, r: { amountMinor: number; spentOn: Date; vendor: { name: string } | null; category: { name: string } }) {
  const what = r.vendor ? `to ${r.vendor.name}` : `for ${r.category.name}`;
  return `This looks like a repeat: ${formatMoneyFigure(r.amountMinor, ctx.gym.currency)} ${what} on ${formatDate(dateOf(r.spentOn))} is already saved. Tick "It's a different bill" to save it anyway.`;
}

/** Front desk is told about a repeat they can't see only in general terms. */
const OTHERS_REPEAT = `This looks like a repeat of an expense already saved for the same amount on the same day. Tick "It's a different bill" to save it anyway.`;

async function assertNotRepeat(tx: Tx, ctx: TenantContext, key: { amountMinor: number; spentOn: DateString; vendorId: string | null; categoryId: string }, exceptId: string | null) {
  const same = await tx.expense.findMany({
    where: { amountMinor: key.amountMinor, spentOn: dbDate(key.spentOn), status: { not: "DECLINED" }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    take: 20,
    select: { amountMinor: true, spentOn: true, vendorId: true, categoryId: true, addedById: true, vendor: { select: { name: true } }, category: { select: { name: true } } },
  });
  const hit = same.find((s) => isLikelyRepeat(key, { ...s, spentOn: dateOf(s.spentOn) }));
  if (hit) {
    const message = canManage(ctx) || (hit.addedById !== null && hit.addedById === ctx.staffId) ? repeatMessage(ctx, hit) : OTHERS_REPEAT;
    throw new ValidationError(message, { allowRepeat: [message] });
  }
}

async function checkRefs(tx: Tx, input: ExpenseInput) {
  const cat = await tx.expenseCategory.findFirst({ where: { id: input.categoryId }, select: { archivedAt: true } });
  if (!cat) throw new ValidationError("Choose a category.", { categoryId: ["Choose a category."] });
  if (input.locationId && !(await tx.location.count({ where: { id: input.locationId } }))) throw new ValidationError("Choose a location.", { locationId: ["Choose a location."] });
  return cat;
}

function assertDate(ctx: TenantContext, spentOn: DateString) {
  const today = todayFor(ctx);
  if (spentOn > today) throw new ValidationError("The date can't be in the future.", { spentOn: ["The date can't be in the future."] });
  if (spentOn < addDays(today, -730)) throw new ValidationError("The date is more than two years ago.", { spentOn: ["The date is more than two years ago."] });
}

/** Store a bill photo before the transaction; the caller deletes the file if the transaction fails. */
async function storeReceipt(ctx: TenantContext, bytes: Buffer) {
  const file = inspectReceipt(bytes);
  const key = storageKey(ctx.gym.id, "expense-receipt", file.ext);
  await getStorage().put(key, bytes);
  return { key, file, size: bytes.length };
}

type StoredReceipt = Awaited<ReturnType<typeof storeReceipt>>;

async function createReceiptAsset(tx: Tx, ctx: TenantContext, r: StoredReceipt) {
  return (await tx.fileAsset.create({ data: { gymId: ctx.gym.id, kind: "EXPENSE_RECEIPT", storageKey: r.key, mimeType: r.file.mimeType, sizeBytes: r.size, sha256: r.file.sha256, uploadedById: ctx.staffId }, select: { id: true } })).id;
}

export type ReceiptUpload = { bytes: Buffer | null; /** The phone sends its photo right after saving. */ coming?: boolean };

export async function addExpense(ctx: TenantContext, input: ExpenseInput, receipt: ReceiptUpload, meta: RequestMeta): Promise<{ expenseId: string; status: ExpenseStatus }> {
  assertCan(ctx, "expenses.add");
  assertWritable(ctx);
  assertDate(ctx, input.spentOn);
  const stored = receipt.bytes ? await storeReceipt(ctx, receipt.bytes) : null;
  try {
    return await inTenant(ctx, async (tx) => {
      const cat = await checkRefs(tx, input);
      if (cat.archivedAt) throw new ValidationError("That category is hidden. Choose another.", { categoryId: ["That category is hidden. Choose another."] });
      const rules = await loadRules(tx, ctx.gym.id);
      if (receiptMissing(rules.receiptRequired, input.amount, !!stored || !!receipt.coming)) throw new ValidationError("Add a photo of the bill.", { receipt: ["Add a photo of the bill: it's needed over ₹500."] });
      const vendorId = await vendorFor(tx, ctx.gym.id, input.vendor);
      if (rules.warnRepeats && !input.allowRepeat) await assertNotRepeat(tx, ctx, { amountMinor: input.amount, spentOn: input.spentOn, vendorId, categoryId: input.categoryId }, null);
      const status: ExpenseStatus = needsApproval(canManage(ctx), input.amount, rules.deskLimitMinor) ? "PENDING" : "APPROVED";
      const receiptId = stored ? await createReceiptAsset(tx, ctx, stored) : null;
      const expense = await tx.expense.create({
        data: {
          gymId: ctx.gym.id,
          categoryId: input.categoryId,
          vendorId,
          locationId: input.locationId,
          title: input.title,
          amountMinor: input.amount,
          gstMinor: input.gst,
          billNumber: input.billNumber,
          spentOn: dbDate(input.spentOn),
          method: input.method,
          paidFrom: input.paidFrom,
          receiptId,
          status,
          addedById: ctx.staffId,
        },
        select: { id: true },
      });
      await recordAudit(tx, ctx, { action: "expense.create", entityType: "Expense", entityId: expense.id, changes: { amountMinor: input.amount, categoryId: input.categoryId, status } }, meta);
      return { expenseId: expense.id, status };
    });
  } catch (error) {
    if (stored) await getStorage().remove(stored.key);
    throw error;
  }
}

/**
 * Change an expense. Owners and managers change any that isn't declined; front desk only their
 * own while it waits for the owner (and it's checked against the limit again).
 */
export async function updateExpense(ctx: TenantContext, expenseId: string, input: ExpenseInput, receipt: ReceiptUpload & { remove?: boolean }, meta: RequestMeta) {
  assertCan(ctx, "expenses.add");
  assertWritable(ctx);
  assertDate(ctx, input.spentOn);
  const stored = receipt.bytes ? await storeReceipt(ctx, receipt.bytes) : null;
  let oldKey: string | null = null;
  try {
    const result = await inTenant(ctx, async (tx) => {
      await lockExpense(tx, expenseId);
      const found = await tx.expense.findFirst({ where: { id: expenseId, ...visibleWhere(ctx) }, select: { id: true, status: true, billDueId: true, receipt: { select: { id: true, storageKey: true } } } });
      if (!found) throw new NotFoundError("Expense not found.");
      if (found.billDueId) await lockDue(tx, found.billDueId);
      const manage = canManage(ctx);
      if (found.status === "DECLINED") throw new ConflictError("A declined expense can't be changed.");
      if (!manage && found.status !== "PENDING") throw new ForbiddenError("Only the owner or a manager can change a saved expense.");
      await checkRefs(tx, input);
      const rules = await loadRules(tx, ctx.gym.id);
      const keepsReceipt = !!stored || (!!found.receipt && !receipt.remove) || !!receipt.coming;
      if (receiptMissing(rules.receiptRequired, input.amount, keepsReceipt)) throw new ValidationError("Add a photo of the bill.", { receipt: ["Add a photo of the bill: it's needed over ₹500."] });
      const vendorId = await vendorFor(tx, ctx.gym.id, input.vendor);
      if (rules.warnRepeats && !input.allowRepeat) await assertNotRepeat(tx, ctx, { amountMinor: input.amount, spentOn: input.spentOn, vendorId, categoryId: input.categoryId }, expenseId);
      const status: ExpenseStatus = manage ? found.status : needsApproval(false, input.amount, rules.deskLimitMinor) ? "PENDING" : "APPROVED";
      let receiptId: string | null | undefined;
      if (stored) receiptId = await createReceiptAsset(tx, ctx, stored);
      else if (receipt.remove) receiptId = null;
      await tx.expense.update({
        where: { id: expenseId },
        data: {
          categoryId: input.categoryId,
          vendorId,
          locationId: input.locationId,
          title: input.title,
          amountMinor: input.amount,
          gstMinor: input.gst,
          billNumber: input.billNumber,
          spentOn: dbDate(input.spentOn),
          method: input.method,
          paidFrom: input.paidFrom,
          status,
          ...(receiptId !== undefined ? { receiptId } : {}),
        },
        select: { id: true },
      });
      if (receiptId !== undefined && found.receipt) {
        await tx.fileAsset.delete({ where: { id: found.receipt.id }, select: { id: true } });
        oldKey = found.receipt.storageKey;
      }
      if (found.billDueId) await syncDue(tx, found.billDueId);
      await recordAudit(tx, ctx, { action: "expense.update", entityType: "Expense", entityId: expenseId, changes: { amountMinor: input.amount, categoryId: input.categoryId, status } }, meta);
      return { expenseId, status };
    });
    if (oldKey) await getStorage().remove(oldKey);
    return result;
  } catch (error) {
    if (stored) await getStorage().remove(stored.key);
    throw error;
  }
}

/** Only owners delete; front desk can withdraw their own while it waits for approval. */
export async function deleteExpense(ctx: TenantContext, expenseId: string, meta: RequestMeta) {
  assertCan(ctx, "expenses.add");
  assertWritable(ctx);
  const key = await inTenant(ctx, async (tx) => {
    await lockExpense(tx, expenseId);
    const found = await tx.expense.findFirst({ where: { id: expenseId, ...visibleWhere(ctx) }, select: { id: true, status: true, amountMinor: true, addedById: true, billDueId: true, receipt: { select: { id: true, storageKey: true } } } });
    if (!found) throw new NotFoundError("Expense not found.");
    if (found.billDueId) await lockDue(tx, found.billDueId);
    const own = found.addedById !== null && found.addedById === ctx.staffId && found.status === "PENDING";
    if (!hasPermission(ctx, "expenses.admin") && !own) throw new ForbiddenError("Only the owner can delete an expense.");
    await tx.expense.delete({ where: { id: expenseId }, select: { id: true } });
    if (found.receipt) await tx.fileAsset.delete({ where: { id: found.receipt.id }, select: { id: true } });
    if (found.billDueId) await syncDue(tx, found.billDueId);
    await recordAudit(tx, ctx, { action: "expense.delete", entityType: "Expense", entityId: expenseId, changes: { amountMinor: found.amountMinor, status: found.status } }, meta);
    return found.receipt?.storageKey ?? null;
  });
  if (key) await getStorage().remove(key);
}

/** The owner approves an expense front desk added over the limit, or declines it with a reason they see. */
export async function decideExpense(ctx: TenantContext, expenseId: string, decision: { approve: true } | { approve: false; reason: string }, meta: RequestMeta) {
  assertCan(ctx, "expenses.admin");
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    await lockExpense(tx, expenseId);
    const found = await tx.expense.findFirst({ where: { id: expenseId }, select: { id: true, status: true } });
    if (!found) throw new NotFoundError("Expense not found.");
    if (found.status !== "PENDING") throw new ConflictError("This expense was already decided.");
    const status: ExpenseStatus = decision.approve ? "APPROVED" : "DECLINED";
    await tx.expense.update({ where: { id: expenseId }, data: { status, decidedById: ctx.staffId, decidedAt: new Date(), declineReason: decision.approve ? null : decision.reason }, select: { id: true } });
    await tx.notification.updateMany({ where: { type: "EXPENSE_APPROVAL", entityId: expenseId, readAt: null }, data: { readAt: new Date() } });
    await recordAudit(tx, ctx, { action: decision.approve ? "expense.approve" : "expense.decline", entityType: "Expense", entityId: expenseId }, meta);
    return { status };
  });
}

/**
 * Add or replace the bill photo (the phone sends it right after saving). Front desk adds one to their
 * own while it waits, or to a saved one that has none yet; replacing a saved one's photo is for
 * owners and managers, so the bill the owner approved stays as it was.
 */
function assertReceiptChange(ctx: TenantContext, e: { status: ExpenseStatus; receiptId: string | null }) {
  if (e.status === "DECLINED") throw new ConflictError("A declined expense can't be changed.");
  if (!canManage(ctx) && e.status !== "PENDING" && e.receiptId) throw new ForbiddenError("Only the owner or a manager can change the bill photo of a saved expense.");
}

export async function setExpenseReceipt(ctx: TenantContext, expenseId: string, bytes: Buffer, meta: RequestMeta): Promise<{ receiptId: string }> {
  assertCan(ctx, "expenses.add");
  assertWritable(ctx);
  const visible = await inTenant(ctx, (tx) => tx.expense.findFirst({ where: { id: expenseId, ...visibleWhere(ctx) }, select: { status: true, receiptId: true } }));
  if (!visible) throw new NotFoundError("Expense not found.");
  assertReceiptChange(ctx, visible);
  const stored = await storeReceipt(ctx, bytes);
  try {
    const { receiptId, oldKey } = await inTenant(ctx, async (tx) => {
      await lockExpense(tx, expenseId);
      const found = await tx.expense.findFirst({ where: { id: expenseId, ...visibleWhere(ctx) }, select: { status: true, receiptId: true, receipt: { select: { id: true, storageKey: true } } } });
      if (!found) throw new NotFoundError("Expense not found.");
      assertReceiptChange(ctx, found);
      const receiptId = await createReceiptAsset(tx, ctx, stored);
      await tx.expense.update({ where: { id: expenseId }, data: { receiptId }, select: { id: true } });
      if (found.receipt) await tx.fileAsset.delete({ where: { id: found.receipt.id }, select: { id: true } });
      await recordAudit(tx, ctx, { action: "expense.receipt", entityType: "Expense", entityId: expenseId, changes: { fileId: receiptId, bytes: stored.size } }, meta);
      return { receiptId, oldKey: found.receipt?.storageKey ?? null };
    });
    if (oldKey) await getStorage().remove(oldKey);
    return { receiptId };
  } catch (error) {
    await getStorage().remove(stored.key);
    throw error;
  }
}

/** CSV of the month's expenses as filtered on the page. */
export async function exportExpenses(ctx: TenantContext, filters: ExpenseFilters, meta: RequestMeta) {
  assertCan(ctx, "expenses.manage");
  assertFeature(ctx, "csvExport");
  const month = filters.month ?? monthOf(todayFor(ctx));
  return inTenant(ctx, async (tx) => {
    const rows = (await tx.expense.findMany({ where: filterWhere(ctx, filters, month), orderBy: [{ spentOn: "asc" }, { createdAt: "asc" }], take: 20000, select: ROW_SELECT })).map(rowView);
    const rupees = (minor: number | null) => (minor === null ? "" : csvMoney(minor));
    // The reports CSV writer: cells front desk typed can't start a spreadsheet formula.
    const csv = toCsv(
      ["Date", "Amount", "Category", "Paid to", "What for", "Paid with", "Money came from", "GST", "Bill no", "Location", "Status", "Added by", "Bill photo"],
      rows.map((r) => [r.spentOn, rupees(r.amountMinor), r.category.name, r.vendor?.name ?? "", r.title ?? "", EXPENSE_METHOD_LABELS[r.method], PAID_FROM_LABELS[r.paidFrom], rupees(r.gstMinor), r.billNumber ?? "", r.location?.name ?? "", r.status, r.addedBy, r.receipt ? "Yes" : ""])
    );
    await recordAudit(tx, ctx, { action: "expenses.export", entityType: "Expense", entityId: ctx.gym.id, changes: { month, rows: rows.length } }, meta);
    return { filename: `expenses-${month}.csv`, csv };
  });
}
