import { describe, expect, it } from "vitest";
import {
  addMonths,
  billDueOn,
  billDuesBetween,
  billReminderStage,
  breakEvenMembers,
  budgetLevel,
  budgetPercent,
  costPerMember,
  DEFAULT_EXPENSE_CATEGORIES,
  dueGroup,
  expenseImportTemplateCsv,
  isLikelyRepeat,
  isMonthString,
  monthLabel,
  monthLastDay,
  needsApproval,
  parseExpenseImportRow,
  parseExpenseMethod,
  per100,
  profitOf,
  readExpenseSheet,
  receiptMissing,
} from "@/domain/expenses";
import { parseCsv } from "@/domain/member-import";
import { can } from "@/domain/permissions";
import { expenseBillSchema, expenseFiltersSchema, expenseSchema, expenseSettingsSchema, payBillDueSchema } from "@/lib/validation/expenses";

describe("expenses: who may do what", () => {
  it("front desk adds, managers manage, only owners approve and set up", () => {
    expect(can("FRONT_DESK", "expenses.add")).toBe(true);
    expect(can("FRONT_DESK", "expenses.manage")).toBe(false);
    expect(can("MANAGER", "expenses.manage")).toBe(true);
    expect(can("MANAGER", "expenses.admin")).toBe(false);
    expect(can("OWNER", "expenses.admin")).toBe(true);
    expect(can("TRAINER", "expenses.add")).toBe(false);
  });

  it("front desk needs approval only above the limit; managers never", () => {
    expect(needsApproval(false, 2_000_00, 2_000_00)).toBe(false);
    expect(needsApproval(false, 2_000_01, 2_000_00)).toBe(true);
    expect(needsApproval(true, 50_000_00, 2_000_00)).toBe(false);
    expect(needsApproval(false, 1_00, 0)).toBe(true);
  });

  it("a bill photo is needed only over ₹500 when the switch is on", () => {
    expect(receiptMissing(true, 500_00, false)).toBe(false);
    expect(receiptMissing(true, 500_01, false)).toBe(true);
    expect(receiptMissing(true, 500_01, true)).toBe(false);
    expect(receiptMissing(false, 9_000_00, false)).toBe(false);
  });
});

describe("expenses: repeats and budgets", () => {
  const base = { amountMinor: 6_500_00, spentOn: "2026-12-29", vendorId: "v1", categoryId: "c1" };
  it("same amount, day and vendor is a likely repeat", () => {
    expect(isLikelyRepeat(base, { ...base, categoryId: "c2" })).toBe(true);
    expect(isLikelyRepeat(base, { ...base, vendorId: "v2" })).toBe(false);
    expect(isLikelyRepeat(base, { ...base, spentOn: "2026-12-30" })).toBe(false);
    expect(isLikelyRepeat(base, { ...base, amountMinor: 6_400_00 })).toBe(false);
  });
  it("without a vendor, the category decides", () => {
    const a = { ...base, vendorId: null };
    expect(isLikelyRepeat(a, { ...a })).toBe(true);
    expect(isLikelyRepeat(a, { ...a, categoryId: "c2" })).toBe(false);
    expect(isLikelyRepeat(a, { ...base })).toBe(false);
  });
  it("budget alerts at 80% and 100%", () => {
    expect(budgetLevel(15_000_00, 20_000_00)).toBe(null);
    expect(budgetLevel(18_400_00, 20_000_00)).toBe("near");
    expect(budgetLevel(45_000_00, 45_000_00)).toBe("reached");
    expect(budgetLevel(99_000_00, null)).toBe(null);
    expect(budgetPercent(1_62_049_00, 1_73_000_00)).toBe(94);
    expect(budgetLevel(79_999_99, 100_000_00)).toBe(null);
    expect(budgetLevel(99_999_99, 100_000_00)).toBe("near");
  });
});

describe("expenses: repeating bills", () => {
  it("a due day of 31 moves to the month's last day", () => {
    const bill = { startsOn: "2027-01-31", dueDay: 31, frequency: "MONTHLY" as const };
    expect([0, 1, 2, 3].map((n) => billDueOn(bill, n))).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
    expect(billDueOn({ ...bill, startsOn: "2028-01-31" }, 1)).toBe("2028-02-29");
  });
  it("yearly and every-3-months bills", () => {
    expect(billDueOn({ startsOn: "2027-04-01", dueDay: 1, frequency: "YEARLY" }, 2)).toBe("2029-04-01");
    expect(billDuesBetween({ startsOn: "2026-11-20", dueDay: 20, frequency: "QUARTERLY" }, "2027-01-01", "2027-06-30")).toEqual(["2027-02-20", "2027-05-20"]);
  });
  it("never lists dues before the first one", () => {
    expect(billDuesBetween({ startsOn: "2027-01-05", dueDay: 5, frequency: "MONTHLY" }, "2026-10-01", "2027-02-05")).toEqual(["2027-01-05", "2027-02-05"]);
  });
  it("groups dues and picks the reminder", () => {
    expect(dueGroup("2027-01-01", "2027-01-02")).toBe("overdue");
    expect(dueGroup("2027-01-09", "2027-01-02")).toBe("week");
    expect(dueGroup("2027-01-10", "2027-01-02")).toBe("later");
    expect(billReminderStage("2027-01-05", "2027-01-02")).toBe("soon");
    expect(billReminderStage("2027-01-06", "2027-01-02")).toBe(null);
    expect(billReminderStage("2027-01-02", "2027-01-02")).toBe("today");
    expect(billReminderStage("2027-01-01", "2027-01-02")).toBe(null);
  });
});

describe("expenses: months and profit", () => {
  it("month helpers", () => {
    expect(isMonthString("2026-12")).toBe(true);
    expect(isMonthString("2026-13")).toBe(false);
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -13)).toBe("2025-12");
    expect(monthLastDay("2027-02")).toBe("2027-02-28");
    expect(monthLabel("2026-12")).toBe("December 2026");
  });
  it("the design's December: profit, cost per member, break-even", () => {
    const p = profitOf(2_48_600_00, 1_62_049_00, 0);
    expect(p.profitMinor).toBe(86_551_00);
    expect(p.spentMinor).toBe(1_62_049_00);
    expect(costPerMember(1_62_049_00, 212)).toBe(764_38);
    expect(breakEvenMembers(1_62_049_00, 2_48_600_00, 212)).toBe(139);
    expect(breakEvenMembers(1_000, 0, 212)).toBe(null);
    expect(costPerMember(1_000, 0)).toBe(null);
  });
  it("where each ₹100 went adds up to 100 with profit last", () => {
    const parts = [
      { label: "Staff salary", amountMinor: 62_000_00 },
      { label: "Rent", amountMinor: 45_000_00 },
      { label: "Electricity", amountMinor: 18_400_00 },
      { label: "Shop stock", amountMinor: 12_300_00 },
      { label: "Cleaning", amountMinor: 8_000_00 },
      { label: "Repair", amountMinor: 6_500_00 },
    ];
    const out = per100(parts, 2_48_600_00);
    expect(out.map((p) => p.label)).toEqual(["Staff salary", "Rent", "Electricity", "Shop stock", "Everything else", "Profit"]);
    expect(out[0].rupees).toBe(25);
    expect(out.reduce((s, p) => s + p.rupees, 0)).toBe(100);
    expect(per100(parts, 0)).toEqual([]);
    expect(per100([{ label: "Rent", amountMinor: 200_00 }], 100_00).map((p) => p.kind)).toEqual(["cost"]);
  });
  it("ships 15 ready categories with equipment as a big purchase", () => {
    expect(DEFAULT_EXPENSE_CATEGORIES).toHaveLength(15);
    expect(DEFAULT_EXPENSE_CATEGORIES.find((c) => c.key === "equipment")?.countsAs).toBe("BIG_PURCHASE");
    expect(new Set(DEFAULT_EXPENSE_CATEGORIES.map((c) => c.key)).size).toBe(15);
  });
});

describe("expenses: import", () => {
  it("reads the template and matches other column names", () => {
    const sheet = readExpenseSheet(parseCsv(expenseImportTemplateCsv()));
    expect(sheet.problem).toBe(null);
    expect(sheet.rows[0]).toMatchObject({ date: "05/12/2026", amount: "45000", category: "Rent", vendor: "Murugan Estates", method: "Bank transfer" });
    const other = readExpenseSheet([["Bill Date", "Total", "Expense Head", "Narration", "Mode", "Colour"], ["01-12-2026", "1,200", "Water", "Cans", "GPay", "x"]]);
    expect(other.ignoredColumns).toEqual(["Colour"]);
    expect(other.rows[0]).toMatchObject({ line: 2, date: "01-12-2026", amount: "1,200", category: "Water", title: "Cans", method: "GPay" });
  });
  it("says which needed columns are missing", () => {
    expect(readExpenseSheet([["Date", "What for"], ["01/12/2026", "x"]]).problem).toEqual({ kind: "missing", columns: ["Amount", "Category"] });
    expect(readExpenseSheet([]).problem).toEqual({ kind: "empty" });
  });
  it("reads payment words", () => {
    expect(parseExpenseMethod("GPay")).toBe("UPI");
    expect(parseExpenseMethod("NEFT")).toBe("BANK");
    expect(parseExpenseMethod("")).toBe(null);
    expect(parseExpenseMethod("barter")).toBe("invalid");
  });
  it("checks each row", () => {
    const ok = parseExpenseImportRow({ line: 2, date: "05/12/2026", amount: "45,000", category: "Rent", gst: "0" }, "2027-01-02");
    expect(ok).toMatchObject({ ok: true, spentOn: "2026-12-05", amountMinor: 45_000_00, method: "BANK", gstMinor: 0, vendor: null });
    const bad = parseExpenseImportRow({ line: 3, date: "2027-02-01", amount: "abc", method: "barter", gst: "90", category: "" }, "2027-01-02");
    expect(bad).toEqual({ ok: false, line: 3, errors: ["Date is in the future", "Amount: enter a number like 2500 or 2500.50", "Paid with: use Cash, UPI, Card or Bank transfer", "Category is missing"] });
    expect(parseExpenseImportRow({ line: 4, date: "01/12/2026", amount: "100", gst: "200", category: "Rent" }, "2027-01-02")).toMatchObject({ ok: false, errors: ["GST is more than the amount"] });
  });
});

describe("expenses: forms", () => {
  const form = { amount: "6,500", spentOn: "2026-12-29", categoryId: "c1", vendor: " FitServe ", title: "", method: "UPI", paidFrom: "GYM_BANK", gst: "", billNumber: "", locationId: "" };
  it("turns a web form into an expense", () => {
    expect(expenseSchema.parse(form)).toEqual({ amount: 6_500_00, spentOn: "2026-12-29", categoryId: "c1", vendor: "FitServe", title: null, method: "UPI", paidFrom: "GYM_BANK", locationId: null, gst: null, billNumber: null, allowRepeat: false });
    expect(expenseSchema.parse({ ...form, amount: 1200, allowRepeat: true, paidFrom: undefined })).toMatchObject({ amount: 1_200_00, allowRepeat: true, paidFrom: "GYM_BANK" });
  });
  it("rejects missing amount, category and too much GST", () => {
    const r = expenseSchema.safeParse({ ...form, amount: "0", categoryId: "" });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.path[0])).toEqual(["amount", "categoryId"]);
    expect(expenseSchema.safeParse({ ...form, gst: "7000" }).error?.issues[0].message).toBe("GST can't be more than the amount");
  });
  it("a bill recorded by itself needs a fixed amount", () => {
    const bill = { name: "EB bill", categoryId: "c1", amount: "", frequency: "MONTHLY", firstDueOn: "2027-01-20", autoRecord: "on" };
    expect(expenseBillSchema.safeParse(bill).error?.issues[0].path).toEqual(["autoRecord"]);
    expect(expenseBillSchema.parse({ ...bill, autoRecord: undefined })).toMatchObject({ amount: null, autoRecord: false, lastDay: false, method: null });
  });
  it("settings, paying a bill and filters", () => {
    expect(expenseSettingsSchema.parse({ deskLimit: "0", budgetAlerts: "on" })).toEqual({ deskLimit: 0, budgetAlerts: true, billReminders: false, warnRepeats: false, receiptRequired: false });
    expect(payBillDueSchema.parse({ dueId: "d1", amount: "3500", spentOn: "2027-01-02", method: "CASH" })).toMatchObject({ billAmount: null, amount: 3_500_00, paidFrom: "GYM_BANK" });
    expect(expenseFiltersSchema.parse({ month: "2026-13", method: "UPI", status: "nope" })).toEqual({ month: undefined, method: "UPI", status: undefined, category: undefined, location: undefined, q: undefined });
  });
});
