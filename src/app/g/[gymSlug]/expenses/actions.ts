"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { EXPENSE_IMPORT_FIELDS, EXPENSE_LIMITS } from "@/domain/expenses";
import {
  declineExpenseSchema,
  expenseBillSchema,
  expenseCategorySchema,
  expenseSchema,
  expenseSettingsSchema,
  expenseVendorSchema,
  payBillDueSchema,
} from "@/lib/validation/expenses";
import { gymAction, type ActionResult } from "@/server/actions/gym-action";
import { getRequestMeta } from "@/server/security/request-meta";
import { payBillDue, saveBill, skipBillDue, stopBill } from "@/server/services/expenses/bills";
import { addExpense, decideExpense, deleteExpense, updateExpense } from "@/server/services/expenses/expenses";
import { importExpenses, previewExpenseImport } from "@/server/services/expenses/import";
import { archiveExpenseVendor, saveExpenseCategory, saveExpenseRules, saveExpenseVendor, setExpenseCategoryHidden } from "@/server/services/expenses/setup";

/** Money › Expenses, Bills to pay, Import and Setup › Expenses (docs/superpowers/plans/2027-01-02-expenses.md). */

const refresh = (slug: string) => {
  revalidatePath(`/g/${slug}/expenses`, "layout");
  revalidatePath(`/g/${slug}/analytics/profit`);
  revalidatePath(`/g/${slug}/dashboard`);
};
const id = z.string().trim().min(1).max(64);
const receiptFile = z
  .instanceof(File)
  .nullable()
  .transform((f) => (f && f.size > 0 ? f : null));
const flag = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((v) => v === true || v === "on" || v === "true");

// ── Expenses ──

const saveExpense = gymAction(
  { permission: "expenses.add", schema: expenseSchema.and(z.object({ expenseId: id.optional(), file: receiptFile, removeReceipt: flag })), write: true },
  async (ctx, { expenseId, file, removeReceipt, ...input }) => {
    const meta = await getRequestMeta();
    const bytes = file ? Buffer.from(await file.arrayBuffer()) : null;
    const r = expenseId
      ? await updateExpense(ctx, expenseId, input, { bytes, remove: removeReceipt }, meta)
      : await addExpense(ctx, input, { bytes }, meta);
    refresh(ctx.gym.slug);
    return r;
  },
);

/** The add and edit forms send a FormData: the fields, plus the bill photo when one was chosen. */
export async function saveExpenseAction(gymSlug: string, formData: FormData): Promise<ActionResult<{ expenseId: string }>> {
  const fields: Record<string, unknown> = {};
  for (const [k, v] of formData.entries()) if (k !== "file") fields[k] = v;
  const file = formData.get("file");
  const r = await saveExpense(gymSlug, { ...fields, file: file instanceof File ? file : null });
  return r.ok ? { ok: true, data: { expenseId: r.data.expenseId } } : r;
}

export const deleteExpenseAction = gymAction({ permission: "expenses.add", schema: z.object({ expenseId: id }), write: true }, async (ctx, { expenseId }) => {
  await deleteExpense(ctx, expenseId, await getRequestMeta());
  refresh(ctx.gym.slug);
});

export const approveExpenseAction = gymAction({ permission: "expenses.admin", schema: z.object({ expenseId: id }), write: true }, async (ctx, { expenseId }) => {
  await decideExpense(ctx, expenseId, { approve: true }, await getRequestMeta());
  refresh(ctx.gym.slug);
});

export const declineExpenseAction = gymAction({ permission: "expenses.admin", schema: declineExpenseSchema.extend({ expenseId: id }), write: true }, async (ctx, { expenseId, reason }) => {
  await decideExpense(ctx, expenseId, { approve: false, reason }, await getRequestMeta());
  refresh(ctx.gym.slug);
});

// ── Bills to pay ──

export const saveBillAction = gymAction({ permission: "expenses.manage", schema: expenseBillSchema.and(z.object({ billId: id.optional() })), write: true }, async (ctx, { billId, ...input }) => {
  const r = await saveBill(ctx, billId ?? null, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  return r;
});

export const stopBillAction = gymAction({ permission: "expenses.manage", schema: z.object({ billId: id }), write: true }, async (ctx, { billId }) => {
  await stopBill(ctx, billId, await getRequestMeta());
  refresh(ctx.gym.slug);
});

export const payBillDueAction = gymAction({ permission: "expenses.manage", schema: payBillDueSchema, write: true }, async (ctx, input) => {
  const r = await payBillDue(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  return r;
});

export const skipBillDueAction = gymAction({ permission: "expenses.manage", schema: z.object({ dueId: id }), write: true }, async (ctx, { dueId }) => {
  await skipBillDue(ctx, dueId, await getRequestMeta());
  refresh(ctx.gym.slug);
});

// ── Import ──

const importRows = z
  .array(z.object({ line: z.number().int().min(1).max(100_000), ...Object.fromEntries(EXPENSE_IMPORT_FIELDS.map((f) => [f, z.string().max(300).optional()])) }))
  .max(EXPENSE_LIMITS.importRows, `Import at most ${EXPENSE_LIMITS.importRows} rows at a time.`);

export const previewExpenseImportAction = gymAction({ permission: "expenses.admin", schema: z.object({ rows: importRows }), write: false }, async (ctx, { rows }) => previewExpenseImport(ctx, rows));

export const importExpensesAction = gymAction({ permission: "expenses.admin", schema: z.object({ rows: importRows, includeRepeats: z.boolean() }), write: true }, async (ctx, { rows, includeRepeats }) => {
  const r = await importExpenses(ctx, rows, includeRepeats, await getRequestMeta());
  refresh(ctx.gym.slug);
  return r;
});

// ── Setup › Expenses ──

const refreshSetup = (slug: string) => {
  revalidatePath(`/g/${slug}/expense-setup`);
  refresh(slug);
};

export const saveExpenseCategoryAction = gymAction({ permission: "expenses.admin", schema: expenseCategorySchema.extend({ categoryId: id.optional() }), write: true }, async (ctx, { categoryId, ...input }) => {
  const r = await saveExpenseCategory(ctx, categoryId ?? null, input, await getRequestMeta());
  refreshSetup(ctx.gym.slug);
  return r;
});

export const hideExpenseCategoryAction = gymAction({ permission: "expenses.admin", schema: z.object({ categoryId: id, hidden: z.boolean() }), write: true }, async (ctx, { categoryId, hidden }) => {
  await setExpenseCategoryHidden(ctx, categoryId, hidden, await getRequestMeta());
  refreshSetup(ctx.gym.slug);
});

export const saveExpenseVendorAction = gymAction({ permission: "expenses.admin", schema: expenseVendorSchema.extend({ vendorId: id.optional() }), write: true }, async (ctx, { vendorId, ...input }) => {
  const r = await saveExpenseVendor(ctx, vendorId ?? null, input, await getRequestMeta());
  refreshSetup(ctx.gym.slug);
  return r;
});

export const archiveExpenseVendorAction = gymAction({ permission: "expenses.admin", schema: z.object({ vendorId: id }), write: true }, async (ctx, { vendorId }) => {
  await archiveExpenseVendor(ctx, vendorId, await getRequestMeta());
  refreshSetup(ctx.gym.slug);
});

export const saveExpenseRulesAction = gymAction({ permission: "expenses.admin", schema: expenseSettingsSchema, write: true }, async (ctx, input) => {
  const r = await saveExpenseRules(ctx, input, await getRequestMeta());
  refreshSetup(ctx.gym.slug);
  return r;
});
