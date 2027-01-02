import { addDays, diffDays, isDateString, type DateString } from "./dates";
import { cellText, parseImportDate } from "./member-import";
import { parseMajorToMinor } from "./money";

/**
 * Gym expenses and profit (docs/superpowers/plans/2027-01-02-expenses.md). Pure rules shared by the
 * web, the server and the phone app. Amounts are in minor units (paise).
 */

// ─────────────────────────────── Choices ───────────────────────────────

export const EXPENSE_METHODS = ["CASH", "UPI", "CARD", "BANK"] as const;
export type ExpenseMethod = (typeof EXPENSE_METHODS)[number];
export const EXPENSE_METHOD_LABELS: Record<ExpenseMethod, string> = { CASH: "Cash", UPI: "UPI", CARD: "Card", BANK: "Bank transfer" };

/** Where the money came from (the same ₹500 in cash may be the drawer's or the owner's own). */
export const PAID_FROM = ["CASH_DRAWER", "GYM_BANK", "OWNER"] as const;
export type PaidFrom = (typeof PAID_FROM)[number];
export const PAID_FROM_LABELS: Record<PaidFrom, string> = { CASH_DRAWER: "Cash drawer", GYM_BANK: "Gym bank account", OWNER: "Owner's own money" };

/** Running costs count towards budgets and cost per member; big purchases are shown apart. */
export const COUNTS_AS = ["RUNNING", "BIG_PURCHASE"] as const;
export type CountsAs = (typeof COUNTS_AS)[number];
export const COUNTS_AS_LABELS: Record<CountsAs, string> = { RUNNING: "Running cost", BIG_PURCHASE: "Big purchase (shown apart)" };

export const EXPENSE_STATUSES = ["APPROVED", "PENDING", "DECLINED"] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];
export const EXPENSE_STATUS_LABELS: Record<ExpenseStatus, string> = { APPROVED: "Saved", PENDING: "Waiting for the owner", DECLINED: "Declined" };

export const BILL_FREQUENCIES = ["MONTHLY", "QUARTERLY", "YEARLY"] as const;
export type BillFrequency = (typeof BILL_FREQUENCIES)[number];
export const BILL_FREQUENCY_LABELS: Record<BillFrequency, string> = { MONTHLY: "Every month", QUARTERLY: "Every 3 months", YEARLY: "Every year" };
const FREQUENCY_MONTHS: Record<BillFrequency, number> = { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 };

/** Ready-made categories, copied into a gym the first time it opens expenses (then the gym's own). */
export const DEFAULT_EXPENSE_CATEGORIES: readonly { key: string; name: string; countsAs: CountsAs }[] = [
  { key: "rent", name: "Rent", countsAs: "RUNNING" },
  { key: "salary", name: "Staff salary", countsAs: "RUNNING" },
  { key: "trainer-incentive", name: "Trainer incentive", countsAs: "RUNNING" },
  { key: "electricity", name: "Electricity", countsAs: "RUNNING" },
  { key: "water", name: "Water", countsAs: "RUNNING" },
  { key: "internet", name: "Internet and phone", countsAs: "RUNNING" },
  { key: "cleaning", name: "Cleaning and housekeeping", countsAs: "RUNNING" },
  { key: "repair", name: "Equipment repair and AMC", countsAs: "RUNNING" },
  { key: "equipment", name: "Equipment purchase", countsAs: "BIG_PURCHASE" },
  { key: "shop-stock", name: "Shop stock", countsAs: "RUNNING" },
  { key: "marketing", name: "Marketing and ads", countsAs: "RUNNING" },
  { key: "software", name: "Software", countsAs: "RUNNING" },
  { key: "licences", name: "Licences and taxes", countsAs: "RUNNING" },
  { key: "loan", name: "Loan EMI", countsAs: "RUNNING" },
  { key: "misc", name: "Miscellaneous", countsAs: "RUNNING" },
];

export const EXPENSE_LIMITS = {
  title: 120,
  billNumber: 40,
  vendorName: 80,
  vendorNote: 200,
  categoryName: 60,
  billName: 80,
  declineReason: 200,
  /** ₹1 crore: anything bigger is a typo. */
  maxAmountMinor: 1_00_00_000_00,
  receiptBytes: 5 * 1024 * 1024,
  importRows: 1000,
} as const;

/** Front desk can add up to this much without the owner's approval, until the owner changes it. */
export const DEFAULT_DESK_LIMIT_MINOR = 2_000_00;
/** With "Bill photo needed" on, expenses over this need a photo. */
export const RECEIPT_REQUIRED_OVER_MINOR = 500_00;
/** Bill reminders: this many days before, and on the day. */
export const BILL_REMINDER_DAYS = 3;
/** Repeating bills are put on the list this far ahead. */
export const BILL_LOOKAHEAD_DAYS = 31;
/** Budget alerts at these percentages of a category's monthly budget. */
export const BUDGET_NEAR_PERCENT = 80;

// ─────────────────────────────── Rules ───────────────────────────────

/** Someone who can't manage expenses (front desk) needs the owner's approval above the gym's limit. */
export function needsApproval(canManage: boolean, amountMinor: number, deskLimitMinor: number): boolean {
  return !canManage && amountMinor > deskLimitMinor;
}

export type RepeatKey = { amountMinor: number; spentOn: DateString; vendorId: string | null; categoryId: string };

/** Same amount on the same day to the same vendor (or, with no vendor, in the same category). */
export function isLikelyRepeat(a: RepeatKey, b: RepeatKey): boolean {
  if (a.amountMinor !== b.amountMinor || a.spentOn !== b.spentOn) return false;
  if (a.vendorId || b.vendorId) return a.vendorId === b.vendorId;
  return a.categoryId === b.categoryId;
}

export function receiptMissing(receiptRequired: boolean, amountMinor: number, hasReceipt: boolean): boolean {
  return receiptRequired && amountMinor > RECEIPT_REQUIRED_OVER_MINOR && !hasReceipt;
}

export type BudgetLevel = "near" | "reached";

/** Percent of the budget used, rounded for display (null without a budget). */
export function budgetPercent(spentMinor: number, budgetMinor: number | null): number | null {
  if (!budgetMinor || budgetMinor <= 0) return null;
  return Math.round((spentMinor * 100) / budgetMinor);
}

/** "near" from 80%, "reached" from 100%; null below that or without a budget. */
export function budgetLevel(spentMinor: number, budgetMinor: number | null): BudgetLevel | null {
  if (!budgetMinor || budgetMinor <= 0) return null;
  if (spentMinor >= budgetMinor) return "reached";
  if (spentMinor * 100 >= budgetMinor * BUDGET_NEAR_PERCENT) return "near";
  return null;
}

// ─────────────────────────────── Months ───────────────────────────────

/** "2026-12" */
export type MonthString = string;

export function isMonthString(value: string): value is MonthString {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && isDateString(`${value}-01`);
}
export function monthOf(date: DateString): MonthString {
  return date.slice(0, 7);
}
export function addMonths(month: MonthString, n: number): MonthString {
  const [y, m] = month.split("-").map(Number);
  const index = y * 12 + (m - 1) + n;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}
function daysInMonth(month: MonthString): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
export function monthFirstDay(month: MonthString): DateString {
  return `${month}-01`;
}
export function monthLastDay(month: MonthString): DateString {
  return `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
}
/** "December 2026" */
export function monthLabel(month: MonthString): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
}
/** "December" */
export function monthName(month: MonthString): string {
  return monthLabel(month).split(" ")[0];
}

// ─────────────────────────────── Repeating bills ───────────────────────────────

export type BillTiming = { startsOn: DateString; dueDay: number; frequency: BillFrequency };

/** The n-th due date (0 = the first). The due day moves to the month's last day when the month is shorter. */
export function billDueOn(bill: BillTiming, n: number): DateString {
  const month = addMonths(monthOf(bill.startsOn), n * FREQUENCY_MONTHS[bill.frequency]);
  const day = Math.min(bill.dueDay, daysInMonth(month));
  return `${month}-${String(day).padStart(2, "0")}`;
}

/** Due dates from `from` to `to` (both included), never before the first due date. */
export function billDuesBetween(bill: BillTiming, from: DateString, to: DateString): DateString[] {
  const out: DateString[] = [];
  for (let n = 0; n < 1200; n++) {
    const due = billDueOn(bill, n);
    if (due > to) break;
    if (due >= from) out.push(due);
  }
  return out;
}

export type DueGroup = "overdue" | "week" | "later";

export function dueGroup(dueOn: DateString, today: DateString): DueGroup {
  if (dueOn < today) return "overdue";
  return diffDays(today, dueOn) <= 7 ? "week" : "later";
}

/** Which reminder a bill due on `dueOn` gets today: "soon" in the last 3 days before, "today" on the day. */
export function billReminderStage(dueOn: DateString, today: DateString): "soon" | "today" | null {
  if (dueOn === today) return "today";
  const days = diffDays(today, dueOn);
  return days >= 1 && days <= BILL_REMINDER_DAYS ? "soon" : null;
}

/** The last day of the window whose dues should already exist. */
export function billLookaheadEnd(today: DateString): DateString {
  return addDays(today, BILL_LOOKAHEAD_DAYS);
}

// ─────────────────────────────── Profit ───────────────────────────────

export type ProfitFigures = { collectedMinor: number; runningMinor: number; bigMinor: number; spentMinor: number; profitMinor: number };

export function profitOf(collectedMinor: number, runningMinor: number, bigMinor: number): ProfitFigures {
  const spentMinor = runningMinor + bigMinor;
  return { collectedMinor, runningMinor, bigMinor, spentMinor, profitMinor: collectedMinor - spentMinor };
}

/** Running costs shared across active members (null with none). */
export function costPerMember(runningMinor: number, activeMembers: number): number | null {
  return activeMembers > 0 ? Math.round(runningMinor / activeMembers) : null;
}

/** How many members, each bringing in the month's average, would cover the running costs. */
export function breakEvenMembers(runningMinor: number, collectedMinor: number, activeMembers: number): number | null {
  if (activeMembers <= 0 || collectedMinor <= 0) return null;
  return Math.ceil((runningMinor * activeMembers) / collectedMinor);
}

export type Per100Part = { label: string; rupees: number; kind: "cost" | "other" | "profit" };

/**
 * Where each ₹100 collected went: the biggest categories, the rest as "Everything else", and what
 * was left as profit. Empty when nothing was collected; no profit part when spending was more.
 */
export function per100(parts: readonly { label: string; amountMinor: number }[], collectedMinor: number, top = 4): Per100Part[] {
  if (collectedMinor <= 0) return [];
  const sorted = parts.filter((p) => p.amountMinor > 0).sort((a, b) => b.amountMinor - a.amountMinor);
  const share = (minor: number) => Math.round((minor * 100) / collectedMinor);
  const out: Per100Part[] = sorted.slice(0, top).map((p) => ({ label: p.label, rupees: share(p.amountMinor), kind: "cost" }));
  const rest = sorted.slice(top).reduce((s, p) => s + p.amountMinor, 0);
  if (rest > 0) out.push({ label: "Everything else", rupees: share(rest), kind: "other" });
  const spent = sorted.reduce((s, p) => s + p.amountMinor, 0);
  if (spent < collectedMinor) out.push({ label: "Profit", rupees: Math.max(0, 100 - out.reduce((s, p) => s + p.rupees, 0)), kind: "profit" });
  return out.filter((p) => p.rupees > 0);
}

// ─────────────────────────────── Import ───────────────────────────────

export const EXPENSE_IMPORT_FIELDS = ["date", "amount", "category", "vendor", "title", "method", "gst", "billNumber"] as const;
export type ExpenseImportField = (typeof EXPENSE_IMPORT_FIELDS)[number];
export type ExpenseImportRow = Partial<Record<ExpenseImportField, string>> & { line: number };

export const EXPENSE_IMPORT_COLUMNS: Record<ExpenseImportField, { title: string; aliases: string[] }> = {
  date: { title: "Date", aliases: ["paid on", "spent on", "expense date", "bill date"] },
  amount: { title: "Amount", aliases: ["amount paid", "total", "value", "rs", "inr"] },
  category: { title: "Category", aliases: ["head", "expense head", "type", "expense type"] },
  vendor: { title: "Paid to", aliases: ["vendor", "supplier", "party", "payee"] },
  title: { title: "What for", aliases: ["description", "details", "note", "notes", "particulars", "narration"] },
  method: { title: "Paid with", aliases: ["mode", "payment mode", "method", "payment method"] },
  gst: { title: "GST", aliases: ["gst amount", "tax"] },
  billNumber: { title: "Bill no", aliases: ["bill number", "invoice no", "invoice number", "ref", "reference"] },
};

const normaliseHeader = (v: string) =>
  v
    .toLowerCase()
    .replace(/[*().:]/g, "")
    .replace(/[_\-/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const EXPENSE_HEADER_LOOKUP = new Map<string, ExpenseImportField>(
  EXPENSE_IMPORT_FIELDS.flatMap((f) => [EXPENSE_IMPORT_COLUMNS[f].title, ...EXPENSE_IMPORT_COLUMNS[f].aliases].map((t) => [normaliseHeader(t), f] as const))
);

export type ExpenseSheetProblem = { kind: "empty" } | { kind: "missing"; columns: string[] } | { kind: "tooMany"; rows: number } | { kind: "duplicateColumn"; title: string };

export function readExpenseSheet(sheet: readonly (readonly unknown[])[]): { rows: ExpenseImportRow[]; ignoredColumns: string[]; problem: ExpenseSheetProblem | null } {
  const headerIndex = sheet.findIndex((r) => r.some((c) => cellText(c) !== ""));
  if (headerIndex === -1) return { rows: [], ignoredColumns: [], problem: { kind: "empty" } };
  const columns = new Map<number, ExpenseImportField>();
  const ignoredColumns: string[] = [];
  for (const [i, cell] of sheet[headerIndex].entries()) {
    const title = cellText(cell);
    if (!title) continue;
    const field = EXPENSE_HEADER_LOOKUP.get(normaliseHeader(title));
    if (!field) {
      ignoredColumns.push(title);
      continue;
    }
    if ([...columns.values()].includes(field)) return { rows: [], ignoredColumns, problem: { kind: "duplicateColumn", title } };
    columns.set(i, field);
  }
  const have = new Set(columns.values());
  const missing = (["date", "amount", "category"] as const).filter((f) => !have.has(f)).map((f) => EXPENSE_IMPORT_COLUMNS[f].title);
  if (missing.length) return { rows: [], ignoredColumns, problem: { kind: "missing", columns: missing } };
  const rows: ExpenseImportRow[] = [];
  for (let i = headerIndex + 1; i < sheet.length; i++) {
    const row: ExpenseImportRow = { line: i + 1 };
    let filled = false;
    for (const [col, field] of columns) {
      const text = cellText(sheet[i][col]);
      if (text) {
        row[field] = text;
        filled = true;
      }
    }
    if (filled) rows.push(row);
  }
  if (!rows.length) return { rows, ignoredColumns, problem: { kind: "empty" } };
  if (rows.length > EXPENSE_LIMITS.importRows) return { rows: [], ignoredColumns, problem: { kind: "tooMany", rows: rows.length } };
  return { rows, ignoredColumns, problem: null };
}

export function expenseSheetProblemMessage(problem: ExpenseSheetProblem): string {
  switch (problem.kind) {
    case "empty":
      return "The file has no expense rows.";
    case "missing":
      return `The file needs these columns: ${problem.columns.join(", ")}. Download the template to see the expected columns.`;
    case "tooMany":
      return `The file has ${problem.rows.toLocaleString("en-IN")} rows. Import at most ${EXPENSE_LIMITS.importRows.toLocaleString("en-IN")} at a time.`;
    case "duplicateColumn":
      return `The column "${problem.title}" appears twice. Remove one of them.`;
  }
}

const METHOD_WORDS: Record<string, ExpenseMethod> = {
  cash: "CASH",
  upi: "UPI",
  gpay: "UPI",
  "google pay": "UPI",
  phonepe: "UPI",
  paytm: "UPI",
  card: "CARD",
  "debit card": "CARD",
  "credit card": "CARD",
  bank: "BANK",
  "bank transfer": "BANK",
  transfer: "BANK",
  neft: "BANK",
  imps: "BANK",
  rtgs: "BANK",
  cheque: "BANK",
  "net banking": "BANK",
};

/** "GPay" → UPI. Empty → null (the import then uses Bank transfer); unknown → "invalid". */
export function parseExpenseMethod(value: string | undefined): ExpenseMethod | null | "invalid" {
  const v = normaliseHeader(value ?? "");
  if (!v) return null;
  return METHOD_WORDS[v] ?? "invalid";
}

export type ParsedImportRow =
  | { ok: true; line: number; spentOn: DateString; amountMinor: number; category: string; vendor: string | null; title: string | null; method: ExpenseMethod; gstMinor: number | null; billNumber: string | null }
  | { ok: false; line: number; errors: string[] };

/** One row's cells checked on their own (category names and repeats are checked by the server). */
export function parseExpenseImportRow(row: ExpenseImportRow, today: DateString): ParsedImportRow {
  const errors: string[] = [];
  const date = parseImportDate(row.date);
  if (date === null) errors.push("Date is missing");
  else if (date === "invalid") errors.push("Date: use DD/MM/YYYY or YYYY-MM-DD");
  else if (date > today) errors.push("Date is in the future");
  const amount = row.amount ? parseMajorToMinor(row.amount) : null;
  if (amount === null || amount <= 0 || amount > EXPENSE_LIMITS.maxAmountMinor) errors.push("Amount: enter a number like 2500 or 2500.50");
  const gst = row.gst ? parseMajorToMinor(row.gst) : null;
  if (row.gst && (gst === null || gst < 0)) errors.push("GST: enter a number like 450");
  else if (gst !== null && amount !== null && gst > amount) errors.push("GST is more than the amount");
  const method = parseExpenseMethod(row.method);
  if (method === "invalid") errors.push("Paid with: use Cash, UPI, Card or Bank transfer");
  const category = row.category?.trim() ?? "";
  if (!category) errors.push("Category is missing");
  const clip = (v: string | undefined, max: number) => (v?.trim() ? v.trim().slice(0, max) : null);
  if (errors.length) return { ok: false, line: row.line, errors };
  return {
    ok: true,
    line: row.line,
    spentOn: date as DateString,
    amountMinor: amount as number,
    category,
    vendor: clip(row.vendor, EXPENSE_LIMITS.vendorName),
    title: clip(row.title, EXPENSE_LIMITS.title),
    method: (method as ExpenseMethod | null) ?? "BANK",
    gstMinor: gst,
    billNumber: clip(row.billNumber, EXPENSE_LIMITS.billNumber),
  };
}

export function expenseImportTemplateCsv(): string {
  const head = EXPENSE_IMPORT_FIELDS.map((f) => EXPENSE_IMPORT_COLUMNS[f].title);
  const sample = ["05/12/2026", "45000", "Rent", "Murugan Estates", "Shop rent, December", "Bank transfer", "", ""];
  return `${head.join(",")}\r\n${sample.map((c) => (/[",]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")}\r\n`;
}
