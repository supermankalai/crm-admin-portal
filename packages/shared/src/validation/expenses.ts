import { z } from "zod";
import { isDateString } from "../domain/dates";
import { BILL_FREQUENCIES, COUNTS_AS, EXPENSE_LIMITS, EXPENSE_METHODS, EXPENSE_STATUSES, isMonthString, PAID_FROM } from "../domain/expenses";
import { parseMajorToMinor } from "../domain/money";

/** Expenses: forms on the web and the phone app send these (docs/superpowers/plans/2027-01-02-expenses.md). */

const L = EXPENSE_LIMITS;
const id = z.string().trim().min(1).max(64);

/** Rupees typed in a form ("2,500.50") or a number from the phone, into paise. */
const rupees = (label: string, opts: { zeroOk?: boolean } = {}) =>
  z.union([z.string(), z.number()]).transform((v, ctx) => {
    const minor = typeof v === "number" ? (Number.isFinite(v) ? Math.round(v * 100) : null) : parseMajorToMinor(v.trim());
    if (minor === null || minor < 0 || (!opts.zeroOk && minor === 0) || minor > L.maxAmountMinor) {
      ctx.addIssue({ code: "custom", message: `${label}: enter an amount like 2500 or 2500.50` });
      return z.NEVER;
    }
    return minor;
  });

/** Optional rupees: empty is null. */
const optionalRupees = (label: string) =>
  z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .transform((v) => (v === undefined || v === null || (typeof v === "string" && v.trim() === "") ? null : v))
    .pipe(z.union([z.null(), rupees(label, { zeroOk: true })]));

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label}: at most ${max} characters`)
    .optional()
    .transform((v) => (v ? v : null));

const optionalId = z
  .string()
  .trim()
  .max(64)
  .optional()
  .transform((v) => (v ? v : null));

/** A checkbox from a form ("on") or a boolean from the phone. */
const flag = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((v) => v === true || v === "on" || v === "true");

const date = z
  .string()
  .trim()
  .refine((v) => isDateString(v), "Choose a date");

export const expenseSchema = z
  .object({
    amount: rupees("Amount"),
    spentOn: date,
    categoryId: id.or(z.literal("")).refine((v) => v !== "", "Choose a category"),
    /** Who was paid, by name: an existing vendor is matched, a new name is saved as a vendor. */
    vendor: optionalText(L.vendorName, "Paid to"),
    title: optionalText(L.title, "What for"),
    method: z.enum(EXPENSE_METHODS, "Choose how it was paid"),
    paidFrom: z.enum(PAID_FROM, "Choose where the money came from").default("GYM_BANK"),
    locationId: optionalId,
    gst: optionalRupees("GST"),
    billNumber: optionalText(L.billNumber, "Bill no."),
    /** Save even though it looks like one already saved. */
    allowRepeat: flag,
  })
  .refine((v) => v.gst === null || v.gst <= v.amount, { path: ["gst"], message: "GST can't be more than the amount" });
export type ExpenseInput = z.output<typeof expenseSchema>;
export type ExpenseFormValues = z.input<typeof expenseSchema>;
/** The phone app saves first and sends the bill photo right after: receiptComing says one is on its way. */
export const addExpenseFromPhoneSchema = expenseSchema.and(z.object({ receiptComing: z.boolean().optional() }));


export const declineExpenseSchema = z.object({
  reason: z.string().trim().min(1, "Say why, so they know").max(L.declineReason, `At most ${L.declineReason} characters`),
});

export const expenseCategorySchema = z.object({
  name: z.string().trim().min(1, "Name the category").max(L.categoryName, `At most ${L.categoryName} characters`),
  countsAs: z.enum(COUNTS_AS).default("RUNNING"),
  budget: optionalRupees("Monthly budget"),
});
export type ExpenseCategoryInput = z.output<typeof expenseCategorySchema>;

export const expenseVendorSchema = z.object({
  name: z.string().trim().min(1, "Name the vendor").max(L.vendorName, `At most ${L.vendorName} characters`),
  phone: optionalText(20, "Phone"),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^[0-9A-Z]{15}$/.test(v), "GSTIN has 15 letters and numbers"),
  note: optionalText(L.vendorNote, "Note"),
});
export type ExpenseVendorInput = z.output<typeof expenseVendorSchema>;

export const expenseSettingsSchema = z.object({
  deskLimit: rupees("Front desk limit", { zeroOk: true }),
  budgetAlerts: flag,
  billReminders: flag,
  warnRepeats: flag,
  receiptRequired: flag,
});
export type ExpenseSettingsInput = z.output<typeof expenseSettingsSchema>;

export const expenseBillSchema = z
  .object({
    name: z.string().trim().min(1, "Name the bill, like Shop rent").max(L.billName, `At most ${L.billName} characters`),
    categoryId: id.or(z.literal("")).refine((v) => v !== "", "Choose a category"),
    vendor: optionalText(L.vendorName, "Paid to"),
    /** Empty: the amount changes each time (EB bill) and is filled in when paying. */
    amount: optionalRupees("Amount"),
    frequency: z.enum(BILL_FREQUENCIES, "Choose how often"),
    firstDueOn: date,
    /** Due on the month's last day (30th, 31st or 28th) rather than the date's day. */
    lastDay: flag,
    method: z.enum(EXPENSE_METHODS).optional().or(z.literal("")).transform((v) => (v ? v : null)),
    /** On the due day, GymPilot records it as paid (fixed amount only: auto-debit, standing instruction). */
    autoRecord: flag,
  })
  .refine((v) => !v.autoRecord || (v.amount !== null && v.amount > 0), { path: ["autoRecord"], message: "Only a bill with a fixed amount can be recorded by itself" })
  .refine((v) => v.amount === null || v.amount > 0, { path: ["amount"], message: "Amount: enter an amount like 2500, or leave it empty if it changes" });
export type ExpenseBillInput = z.output<typeof expenseBillSchema>;

export const payBillDueSchema = z.object({
  dueId: id,
  /** The bill's total, needed the first time a bill whose amount changes is paid. */
  billAmount: optionalRupees("Bill amount"),
  amount: rupees("Amount paid now"),
  spentOn: date,
  method: z.enum(EXPENSE_METHODS, "Choose how it was paid"),
  paidFrom: z.enum(PAID_FROM).default("GYM_BANK"),
});
export type PayBillDueInput = z.output<typeof payBillDueSchema>;

export const expenseFiltersSchema = z.object({
  month: z.string().refine(isMonthString).optional().catch(undefined),
  category: z.string().trim().max(64).optional().catch(undefined),
  method: z.enum(EXPENSE_METHODS).optional().catch(undefined),
  status: z.enum(EXPENSE_STATUSES).optional().catch(undefined),
  location: z.string().trim().max(64).optional().catch(undefined),
  q: z.string().trim().max(60).optional().catch(undefined),
});
export type ExpenseFilters = z.output<typeof expenseFiltersSchema>;
