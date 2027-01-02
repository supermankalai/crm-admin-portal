import "server-only";
import { EXPENSE_LIMITS, isLikelyRepeat, parseExpenseImportRow, type ExpenseImportRow, type ExpenseMethod } from "@/domain/expenses";
import { recordAudit } from "@/server/audit/tenant-audit";
import type { Tx } from "@/server/db/context";
import { ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { todayFor } from "@/server/services/members/shared";
import { assertCan, assertWritable, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { dateOf, dbDate, ensureCategories, vendorFor } from "./common";

/**
 * Importing expenses from a CSV or Excel sheet (owners). The browser reads the file into rows; here
 * every row is checked again. Rows with a problem are never imported; rows that look like one
 * already saved (or an earlier row) are skipped unless the owner ticks "Import repeats too".
 */

export type ImportCheck =
  | { line: number; state: "ok" | "repeat"; spentOn: string; amountMinor: number; category: string; vendor: string | null; title: string | null; method: ExpenseMethod }
  | { line: number; state: "error"; errors: string[] };

type Ready = { line: number; spentOn: string; amountMinor: number; categoryId: string; category: string; vendor: string | null; title: string | null; method: ExpenseMethod; gstMinor: number | null; billNumber: string | null; repeat: boolean };

async function check(tx: Tx, ctx: TenantContext, rows: ExpenseImportRow[]) {
  if (rows.length > EXPENSE_LIMITS.importRows) throw new ValidationError(`Import at most ${EXPENSE_LIMITS.importRows} rows at a time.`);
  await ensureCategories(tx, ctx.gym.id);
  const today = todayFor(ctx);
  const cats = await tx.expenseCategory.findMany({ where: { archivedAt: null }, select: { id: true, name: true } });
  const catBy = new Map(cats.map((c) => [c.name.toLowerCase(), c]));
  const vendors = await tx.expenseVendor.findMany({ select: { id: true, name: true } });
  const vendorBy = new Map(vendors.map((v) => [v.name.toLowerCase(), v.id]));

  const parsed = rows.map((r) => parseExpenseImportRow(r, today));
  const dates = [...new Set(parsed.flatMap((p) => (p.ok ? [p.spentOn] : [])))];
  const saved = dates.length
    ? await tx.expense.findMany({ where: { status: { not: "DECLINED" }, spentOn: { in: dates.map(dbDate) } }, select: { amountMinor: true, spentOn: true, vendorId: true, categoryId: true } })
    : [];
  // Keys already seen: saved expenses, then each row as it's read (a new vendor's name stands in for its id).
  const seen = saved.map((s) => ({ ...s, spentOn: dateOf(s.spentOn) }));

  const checks: ImportCheck[] = [];
  const ready: Ready[] = [];
  for (const p of parsed) {
    if (!p.ok) {
      checks.push({ line: p.line, state: "error", errors: p.errors });
      continue;
    }
    const cat = catBy.get(p.category.toLowerCase());
    if (!cat) {
      checks.push({ line: p.line, state: "error", errors: [`No category called "${p.category}". Use one from Setup › Expenses, or add it there first.`] });
      continue;
    }
    const vendorKey = p.vendor ? (vendorBy.get(p.vendor.toLowerCase()) ?? `new:${p.vendor.toLowerCase()}`) : null;
    const key = { amountMinor: p.amountMinor, spentOn: p.spentOn, vendorId: vendorKey, categoryId: cat.id };
    const repeat = seen.some((s) => isLikelyRepeat(key, s));
    seen.push(key);
    checks.push({ line: p.line, state: repeat ? "repeat" : "ok", spentOn: p.spentOn, amountMinor: p.amountMinor, category: cat.name, vendor: p.vendor, title: p.title, method: p.method });
    ready.push({ line: p.line, spentOn: p.spentOn, amountMinor: p.amountMinor, categoryId: cat.id, category: cat.name, vendor: p.vendor, title: p.title, method: p.method, gstMinor: p.gstMinor, billNumber: p.billNumber, repeat });
  }
  return { checks, ready };
}

function counts(checks: ImportCheck[]) {
  return { ok: checks.filter((c) => c.state === "ok").length, repeats: checks.filter((c) => c.state === "repeat").length, errors: checks.filter((c) => c.state === "error").length };
}

export async function previewExpenseImport(ctx: TenantContext, rows: ExpenseImportRow[]) {
  assertCan(ctx, "expenses.admin");
  return inTenant(ctx, async (tx) => {
    const { checks } = await check(tx, ctx, rows);
    return { checks, ...counts(checks), currency: ctx.gym.currency };
  });
}

export async function importExpenses(ctx: TenantContext, rows: ExpenseImportRow[], includeRepeats: boolean, meta: RequestMeta) {
  assertCan(ctx, "expenses.admin");
  assertWritable(ctx);
  return inTenant(
    ctx,
    async (tx) => {
      const { checks, ready } = await check(tx, ctx, rows);
      const take = ready.filter((r) => includeRepeats || !r.repeat);
      for (const r of take) {
        const vendorId = await vendorFor(tx, ctx.gym.id, r.vendor);
        await tx.expense.create({
          data: { gymId: ctx.gym.id, categoryId: r.categoryId, vendorId, title: r.title, amountMinor: r.amountMinor, gstMinor: r.gstMinor, billNumber: r.billNumber, spentOn: dbDate(r.spentOn), method: r.method, paidFrom: "GYM_BANK", status: "APPROVED", addedById: ctx.staffId, imported: true },
          select: { id: true },
        });
      }
      const c = counts(checks);
      await recordAudit(tx, ctx, { action: "expenses.import", entityType: "Expense", entityId: ctx.gym.id, changes: { imported: take.length, skippedRepeats: includeRepeats ? 0 : c.repeats, errors: c.errors } }, meta);
      return { imported: take.length, skippedRepeats: includeRepeats ? 0 : c.repeats, errors: c.errors };
    },
    { timeoutMs: 60_000 }
  );
}
