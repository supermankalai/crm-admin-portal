import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, localDate } from "@/domain/dates";
import { addMonths, monthLastDay, monthOf } from "@/domain/expenses";
import { expenseBillSchema, expenseSchema, type ExpenseFormValues } from "@/lib/validation/expenses";
import { appDb } from "@/server/db/client";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { generateGymNotifications } from "@/server/notifications";
import { readGymFile } from "@/server/services/members/commands";
import { autoRecordBills, listBills, payBillDue, saveBill, skipBillDue, stopBill } from "@/server/services/expenses/bills";
import { addExpense, decideExpense, deleteExpense, exportExpenses, getExpense, listExpenses, setExpenseReceipt, updateExpense } from "@/server/services/expenses/expenses";
import { importExpenses, previewExpenseImport } from "@/server/services/expenses/import";
import { profitReport, profitSnapshot } from "@/server/services/expenses/profit";
import { expenseFormOptions, getExpenseSetup, saveExpenseCategory, saveExpenseRules, setExpenseCategoryHidden } from "@/server/services/expenses/setup";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Expenses through the services: adding and approving, who sees what, bills, profit, import and alerts. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
let w: World;
let owner: TenantContext, manager: TenantContext, desk: TenantContext, desk2: TenantContext, trainer: TenantContext, ownerB: TenantContext;
const db = () => getOwnerDb();
const today = () => localDate(new Date(), TZ);
const cat: Record<string, string> = {};

const form = (over: Partial<ExpenseFormValues> = {}) =>
  expenseSchema.parse({ amount: "1500", spentOn: today(), categoryId: cat.water, vendor: "", title: "Water cans", method: "CASH", paidFrom: "CASH_DRAWER", ...over });

async function jpeg() {
  return sharp({ create: { width: 20, height: 20, channels: 3, background: "#0af" } }).jpeg().toBuffer();
}

async function fails(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (error) {
    return error;
  }
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 100, maxStaff: 20, featureReports: true, featureCsvExport: true } });
  for (const g of [w.gymA, w.gymB]) {
    await db().gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ } });
    await db().gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  const staff = async (email: string, role: "MANAGER" | "FRONT_DESK" | "TRAINER") => {
    const u = await db().user.create({ data: { email, name: email.split("@")[0], passwordHash: "$argon2id$x" } });
    await db().staffMember.create({ data: { gymId: w.gymA.id, userId: u.id, role } });
    return u;
  };
  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  owner = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  desk = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  manager = (await resolveTenant(u(await staff("mani@exp.test", "MANAGER")), "gym-a"))!;
  desk2 = (await resolveTenant(u(await staff("devi@exp.test", "FRONT_DESK")), "gym-a"))!;
  trainer = (await resolveTenant(u(await staff("tara@exp.test", "TRAINER")), "gym-a"))!;
  ownerB = (await resolveTenant(u(w.users.ownerB), "gym-b"))!;
  const opts = await expenseFormOptions(owner);
  for (const c of await db().expenseCategory.findMany({ where: { gymId: w.gymA.id }, select: { id: true, builtinKey: true } })) if (c.builtinKey) cat[c.builtinKey] = c.id;
  expect(opts.categories).toHaveLength(15);
});

beforeEach(async () => {
  await db().expense.deleteMany({});
  await db().expenseBillDue.deleteMany({});
  await db().expenseBill.deleteMany({});
  await db().expenseSettings.deleteMany({});
  await db().notification.deleteMany({});
});

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

describe("adding and approving", () => {
  it("front desk saves small buys, and big ones wait for the owner", async () => {
    expect(await addExpense(desk, form(), { bytes: null }, meta)).toMatchObject({ status: "APPROVED" });
    const big = await addExpense(desk, form({ amount: "3200", title: "Cable" }), { bytes: null }, meta);
    expect(big.status).toBe("PENDING");
    expect((await addExpense(manager, form({ amount: "9000", categoryId: cat.repair }), { bytes: null }, meta)).status).toBe("APPROVED");
    await saveExpenseRules(owner, { deskLimit: 5_000_00, budgetAlerts: true, billReminders: true, warnRepeats: true, receiptRequired: false }, meta);
    expect((await addExpense(desk, form({ amount: "4000", categoryId: cat.cleaning }), { bytes: null }, meta)).status).toBe("APPROVED");

    // The pending one doesn't count; the owner sees it waiting.
    const list = await listExpenses(owner, {});
    expect(list.approvedTotalMinor).toBe(1_500_00 + 9_000_00 + 4_000_00);
    expect(list.pending.map((p) => p.id)).toEqual([big.expenseId]);
    expect(list.summary?.spentMinor).toBe(14_500_00);

    expect(await fails(decideExpense(manager, big.expenseId, { approve: true }, meta))).toBeInstanceOf(ForbiddenError);
    await decideExpense(owner, big.expenseId, { approve: false, reason: "Use the spare cable" }, meta);
    expect(await getExpense(desk, big.expenseId)).toMatchObject({ status: "DECLINED", declineReason: "Use the spare cable" });
    expect(await fails(decideExpense(owner, big.expenseId, { approve: true }, meta))).toBeInstanceOf(ConflictError);
  });

  it("front desk sees only their own; trainers none; another gym nothing", async () => {
    const mine = await addExpense(desk, form(), { bytes: null }, meta);
    await addExpense(owner, form({ amount: "45000", categoryId: cat.rent, title: "Rent" }), { bytes: null }, meta);
    expect((await listExpenses(desk, {})).rows.map((r) => r.id)).toEqual([mine.expenseId]);
    expect((await listExpenses(desk, {})).summary).toBe(null);
    expect((await listExpenses(desk2, {})).rows).toEqual([]);
    expect(await fails(getExpense(desk2, mine.expenseId))).toBeInstanceOf(NotFoundError);
    expect(await fails(listExpenses(trainer, {}))).toBeInstanceOf(ForbiddenError);
    expect(await fails(getExpense(ownerB, mine.expenseId))).toBeInstanceOf(NotFoundError);
    expect((await listExpenses(manager, {})).rows).toHaveLength(2);
  });

  it("warns about a likely repeat until ticked", async () => {
    await addExpense(owner, form({ amount: "6500", vendor: "FitServe Chennai", categoryId: cat.repair }), { bytes: null }, meta);
    const err = await fails(addExpense(manager, form({ amount: "6500", vendor: "fitserve chennai", categoryId: cat.cleaning }), { bytes: null }, meta));
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).fieldErrors.allowRepeat?.[0]).toMatch(/This looks like a repeat: ₹6,500 to FitServe Chennai/);
    expect((await addExpense(desk, form({ amount: "6500", vendor: "FitServe Chennai", allowRepeat: true }), { bytes: null }, meta)).status).toBe("PENDING");
    expect(await db().expenseVendor.count({ where: { gymId: w.gymA.id, name: { equals: "FitServe Chennai", mode: "insensitive" } } })).toBe(1);
  });

  it("rejects future dates and hidden categories", async () => {
    expect(((await fails(addExpense(owner, form({ spentOn: addDays(today(), 1) }), { bytes: null }, meta))) as ValidationError).fieldErrors.spentOn).toBeTruthy();
    await setExpenseCategoryHidden(owner, cat.loan, true, meta);
    expect(await fails(addExpense(owner, form({ categoryId: cat.loan }), { bytes: null }, meta))).toBeInstanceOf(ValidationError);
    await setExpenseCategoryHidden(owner, cat.loan, false, meta);
  });

  it("front desk edits or withdraws their own only while it waits; only owners delete", async () => {
    const small = await addExpense(desk, form(), { bytes: null }, meta);
    const big = await addExpense(desk, form({ amount: "3000", categoryId: cat.repair }), { bytes: null }, meta);
    expect(await fails(updateExpense(desk, small.expenseId, form({ amount: "1400" }), { bytes: null }, meta))).toBeInstanceOf(ForbiddenError);
    // Lowered under the limit, it no longer needs the owner.
    expect((await updateExpense(desk, big.expenseId, form({ amount: "1800", categoryId: cat.repair }), { bytes: null }, meta)).status).toBe("APPROVED");
    expect(await fails(deleteExpense(desk, small.expenseId, meta))).toBeInstanceOf(ForbiddenError);
    expect(await fails(deleteExpense(manager, small.expenseId, meta))).toBeInstanceOf(ForbiddenError);
    const waiting = await addExpense(desk, form({ amount: "2500", categoryId: cat.misc }), { bytes: null }, meta);
    await deleteExpense(desk, waiting.expenseId, meta);
    await deleteExpense(owner, small.expenseId, meta);
    expect(await db().expense.count()).toBe(1);
  });
});

describe("bill photos", () => {
  it("only the person who added it, managers and owners can open it", async () => {
    const e = await addExpense(desk, form(), { bytes: await jpeg() }, meta);
    const row = await getExpense(desk, e.expenseId);
    expect(row.receipt).toMatchObject({ pdf: false });
    const fileId = row.receipt!.id;
    expect((await readGymFile(desk, fileId))?.mimeType).toBe("image/jpeg");
    expect((await readGymFile(manager, fileId))?.mimeType).toBe("image/jpeg");
    expect(await readGymFile(desk2, fileId)).toBe(null);
    expect(await readGymFile(trainer, fileId)).toBe(null);
    expect(await readGymFile(ownerB, fileId)).toBe(null);

    // Replacing it (a manager, once it's saved) removes the old file.
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF");
    const { receiptId } = await setExpenseReceipt(manager, e.expenseId, pdf, meta);
    expect(await db().fileAsset.count({ where: { id: fileId } })).toBe(0);
    expect((await getExpense(owner, e.expenseId)).receipt).toEqual({ id: receiptId, pdf: true });
    expect(await fails(setExpenseReceipt(manager, e.expenseId, Buffer.from("hello"), meta))).toBeInstanceOf(ValidationError);
    await deleteExpense(owner, e.expenseId, meta);
    expect(await db().fileAsset.count({ where: { id: receiptId } })).toBe(0);
  });

  it("with 'Bill photo needed' on, over ₹500 needs one", async () => {
    await saveExpenseRules(owner, { deskLimit: 2_000_00, budgetAlerts: true, billReminders: true, warnRepeats: true, receiptRequired: true }, meta);
    expect(((await fails(addExpense(desk, form({ amount: "600" }), { bytes: null }, meta))) as ValidationError).fieldErrors.receipt).toBeTruthy();
    expect((await addExpense(desk, form({ amount: "400" }), { bytes: null }, meta)).status).toBe("APPROVED");
    expect((await addExpense(desk, form({ amount: "700", categoryId: cat.misc }), { bytes: null, coming: true }, meta)).status).toBe("APPROVED");
  });
});

describe("repeating bills", () => {
  const bill = (over: Record<string, unknown> = {}) => expenseBillSchema.parse({ name: "Shop rent", categoryId: cat.rent, vendor: "Murugan Estates", amount: "45000", frequency: "MONTHLY", firstDueOn: addDays(today(), 3), ...over });

  it("lists dues, takes part payments and reopens when a payment is deleted", async () => {
    const { billId } = await saveBill(owner, null, bill(), meta);
    const list = await listBills(manager);
    const due = list.dues.find((d) => d.billId === billId)!;
    expect(due).toMatchObject({ group: "week", amountMinor: 45_000_00, leftMinor: 45_000_00, vendor: "Murugan Estates" });
    expect(list.bills[0]).toMatchObject({ name: "Shop rent", nextDue: addDays(today(), 3) });

    const part = await payBillDue(manager, { dueId: due.id, billAmount: null, amount: 20_000_00, spentOn: today(), method: "BANK", paidFrom: "GYM_BANK" }, meta);
    expect(part.paidInFull).toBe(false);
    expect(await fails(payBillDue(manager, { dueId: due.id, billAmount: null, amount: 30_000_00, spentOn: today(), method: "BANK", paidFrom: "GYM_BANK" }, meta))).toBeInstanceOf(ValidationError);
    expect((await payBillDue(owner, { dueId: due.id, billAmount: null, amount: 25_000_00, spentOn: today(), method: "BANK", paidFrom: "GYM_BANK" }, meta)).paidInFull).toBe(true);
    expect(await db().expenseBillDue.findUnique({ where: { id: due.id }, select: { status: true, paidMinor: true } })).toEqual({ status: "PAID", paidMinor: 45_000_00 });
    expect((await listExpenses(owner, {})).rows.every((r) => r.fromBill && r.title?.startsWith("Shop rent, "))).toBe(true);

    await deleteExpense(owner, part.expenseId, meta);
    expect(await db().expenseBillDue.findUnique({ where: { id: due.id }, select: { status: true, paidMinor: true } })).toEqual({ status: "OPEN", paidMinor: 25_000_00 });
    expect(await fails(listBills(desk))).toBeInstanceOf(ForbiddenError);
  });

  it("a bill whose amount changes needs it when paid; skip and stop", async () => {
    const eb = await saveBill(owner, null, bill({ name: "EB bill", categoryId: cat.electricity, vendor: "", amount: "", firstDueOn: today(), lastDay: "on" }), meta);
    const dues = (await listBills(owner)).dues.filter((d) => d.billId === eb.billId);
    expect(dues[0]).toMatchObject({ amountMinor: null, leftMinor: null });
    expect(await fails(payBillDue(owner, { dueId: dues[0].id, billAmount: null, amount: 100_00, spentOn: today(), method: "UPI", paidFrom: "GYM_BANK" }, meta))).toBeInstanceOf(ValidationError);
    await payBillDue(owner, { dueId: dues[0].id, billAmount: 18_400_00, amount: 18_400_00, spentOn: today(), method: "UPI", paidFrom: "GYM_BANK" }, meta);

    const rent = await saveBill(owner, null, bill({ firstDueOn: addDays(today(), 10) }), meta);
    const rentDue = (await listBills(owner)).dues.find((d) => d.billId === rent.billId)!;
    await skipBillDue(owner, rentDue.id, meta);
    expect((await listBills(owner)).dues.some((d) => d.id === rentDue.id)).toBe(false);
    await stopBill(owner, rent.billId, meta);
    expect((await listBills(owner)).bills.map((b) => b.id)).toEqual([eb.billId]);
  });

  it("the due day 31 lands on each month's last day; auto-recorded bills save themselves", async () => {
    const start = monthLastDay(monthOf(addDays(today(), -40)));
    const net = await saveBill(owner, null, bill({ name: "Broadband", categoryId: cat.internet, amount: "1499", firstDueOn: start, lastDay: "on", autoRecord: "on", method: "UPI" }), meta);
    const dues = await db().expenseBillDue.findMany({ where: { billId: net.billId }, orderBy: { dueOn: "asc" }, select: { dueOn: true } });
    expect(dues.map((d) => d.dueOn.toISOString().slice(0, 10))).toEqual(dues.map((d) => monthLastDay(d.dueOn.toISOString().slice(0, 7))));
    const recorded = await getOwnerDb().$transaction((tx) => autoRecordBills(tx, w.gymA.id, today()));
    expect(recorded).toBeGreaterThanOrEqual(1);
    const saved = await db().expense.findMany({ where: { gymId: w.gymA.id, billDueId: { not: null } }, select: { amountMinor: true, addedById: true, method: true } });
    expect(saved.every((s) => s.amountMinor === 1_499_00 && s.addedById === null && s.method === "UPI")).toBe(true);
    expect((await listExpenses(owner, { month: monthOf(addDays(today(), -40)) })).rows[0]?.addedBy).toBe("GymPilot");
  });
});

describe("profit", () => {
  it("counts approved expenses in the month they're dated, big purchases apart", async () => {
    const last = addMonths(monthOf(today()), -1);
    await addExpense(owner, form({ amount: "45000", categoryId: cat.rent, spentOn: monthLastDay(last) }), { bytes: null }, meta);
    await addExpense(owner, form({ amount: "60000", categoryId: cat.equipment }), { bytes: null }, meta);
    await addExpense(owner, form({ amount: "2000", categoryId: cat.water }), { bytes: null }, meta);
    await addExpense(desk, form({ amount: "3000", categoryId: cat.repair }), { bytes: null }, meta); // pending

    const report = await profitReport(owner);
    expect(report.figures).toMatchObject({ runningMinor: 2_000_00, bigMinor: 60_000_00, spentMinor: 62_000_00, profitMinor: -62_000_00 });
    expect(report.previous).toMatchObject({ runningMinor: 45_000_00, spentMinor: 45_000_00 });
    expect(report.series).toHaveLength(12);
    expect(report.pending).toEqual({ count: 1, amountMinor: 3_000_00 });
    expect((await profitReport(owner, last)).figures.spentMinor).toBe(45_000_00);

    const snap = await profitSnapshot(manager);
    expect(snap.current.spentMinor).toBe(62_000_00);
    expect(snap.pendingApprovals).toBe(1);
    expect(await fails(profitSnapshot(desk))).toBeInstanceOf(ForbiddenError);
  });
});

describe("setup, import and export", () => {
  it("categories, budgets and rules are the owner's", async () => {
    expect(await fails(getExpenseSetup(manager))).toBeInstanceOf(ForbiddenError);
    const { categoryId } = await saveExpenseCategory(owner, null, { name: "Staff food", countsAs: "RUNNING", budget: 3_000_00 }, meta);
    expect(await fails(saveExpenseCategory(owner, null, { name: "staff FOOD", countsAs: "RUNNING", budget: null }, meta))).toBeInstanceOf(ValidationError);
    const setup = await getExpenseSetup(owner);
    expect(setup.categories.find((c) => c.id === categoryId)).toMatchObject({ budgetMinor: 3_000_00, hidden: false });
    expect(setup.rules.deskLimitMinor).toBe(2_000_00);
  });

  it("imports good rows, skips repeats unless asked, and never imports bad rows", async () => {
    await addExpense(owner, form({ amount: "1200", spentOn: addDays(today(), -2), categoryId: cat.water, vendor: "Aqua" }), { bytes: null }, meta);
    const rows = [
      { line: 2, date: addDays(today(), -2), amount: "1200", category: "water", vendor: "aqua" },
      { line: 3, date: addDays(today(), -1), amount: "45,000", category: "Rent", vendor: "Murugan Estates", method: "NEFT" },
      { line: 4, date: addDays(today(), -1), amount: "45000", category: "Rent", vendor: "Murugan Estates" },
      { line: 5, date: "31/02/2026", amount: "10", category: "Rent" },
      { line: 6, date: addDays(today(), -1), amount: "10", category: "Pizza" },
    ];
    const preview = await previewExpenseImport(owner, rows);
    expect(preview.checks.map((c) => c.state)).toEqual(["repeat", "ok", "repeat", "error", "error"]);
    expect(await fails(previewExpenseImport(manager, rows))).toBeInstanceOf(ForbiddenError);
    expect(await importExpenses(owner, rows, false, meta)).toEqual({ imported: 1, skippedRepeats: 2, errors: 2 });
    expect(await db().expense.count({ where: { imported: true, method: "BANK", amountMinor: 45_000_00 } })).toBe(1);
  });

  it("exports the filtered month as CSV", async () => {
    await addExpense(owner, form({ amount: "1200", vendor: "Aqua, Fresh", gst: "100" }), { bytes: null }, meta);
    const out = await exportExpenses(manager, {}, meta);
    expect(out.csv).toContain('"Aqua, Fresh"');
    expect(out.csv.split("\r\n")[0]).toContain("Date,Amount,Category");
    expect(await fails(exportExpenses(desk, {}, meta))).toBeInstanceOf(ForbiddenError);
  });
});

describe("alerts to owners", () => {
  it("an expense to approve, a bill due, and a budget nearly used: each once", async () => {
    await saveExpenseCategory(owner, cat.water, { name: "Water", countsAs: "RUNNING", budget: 1_000_00 }, meta);
    await addExpense(owner, form({ amount: "850" }), { bytes: null }, meta);
    await addExpense(desk, form({ amount: "2500", categoryId: cat.repair }), { bytes: null }, meta);
    await saveBill(owner, null, expenseBillSchema.parse({ name: "Shop rent", categoryId: cat.rent, amount: "45000", frequency: "MONTHLY", firstDueOn: addDays(today(), 2) }), meta);
    await getOwnerDb().$transaction((tx) => generateGymNotifications(tx, w.gymA.id));
    await getOwnerDb().$transaction((tx) => generateGymNotifications(tx, w.gymA.id));
    const sent = await db().notification.findMany({ where: { gymId: w.gymA.id, type: { in: ["EXPENSE_APPROVAL", "BILL_DUE", "BUDGET_NEAR"] } }, select: { type: true, title: true, body: true, recipientUserId: true } });
    expect(sent.map((n) => n.type).sort()).toEqual(["BILL_DUE", "BUDGET_NEAR", "EXPENSE_APPROVAL"]);
    expect(sent.every((n) => n.recipientUserId === w.users.ownerA.id)).toBe(true);
    expect(sent.find((n) => n.type === "BILL_DUE")?.body).toMatch(/Shop rent \(₹45,000\) is due on/);
    expect(sent.find((n) => n.type === "BUDGET_NEAR")?.body).toBe("Water has used 85% of its ₹1,000 budget this month.");

    await db().notification.deleteMany({});
    await saveExpenseRules(owner, { deskLimit: 2_000_00, budgetAlerts: false, billReminders: false, warnRepeats: true, receiptRequired: false }, meta);
    await getOwnerDb().$transaction((tx) => generateGymNotifications(tx, w.gymA.id));
    expect((await db().notification.findMany({ where: { gymId: w.gymA.id, type: { in: ["EXPENSE_APPROVAL", "BILL_DUE", "BUDGET_NEAR"] } }, select: { type: true } })).map((n) => n.type)).toEqual(["EXPENSE_APPROVAL"]);
  });
});

describe("review fixes", () => {
  const rent = (over: Record<string, unknown> = {}) => expenseBillSchema.parse({ name: "Shop rent", categoryId: cat.rent, vendor: "", amount: "45000", frequency: "MONTHLY", firstDueOn: addDays(today(), 3), ...over });
  const pay = (ctx: TenantContext, dueId: string, amount: number) => payBillDue(ctx, { dueId, billAmount: null, amount, spentOn: today(), method: "BANK", paidFrom: "GYM_BANK" }, meta);
  const dueOf = async (billId: string) => (await db().expenseBillDue.findFirst({ where: { billId }, orderBy: { dueOn: "asc" }, select: { id: true } }))!.id;
  const paidAgainst = async (dueId: string) => (await db().expense.aggregate({ where: { billDueId: dueId }, _sum: { amountMinor: true } }))._sum.amountMinor ?? 0;

  it("two people paying the same bill at once pay it only once", async () => {
    const { billId } = await saveBill(owner, null, rent(), meta);
    const dueId = await dueOf(billId);
    const results = await Promise.allSettled([pay(owner, dueId, 45_000_00), pay(manager, dueId, 45_000_00)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await paidAgainst(dueId)).toBe(45_000_00);
    expect(await db().expenseBillDue.findUnique({ where: { id: dueId }, select: { status: true, paidMinor: true } })).toEqual({ status: "PAID", paidMinor: 45_000_00 });
  });

  it("two part payments at once both count", async () => {
    const { billId } = await saveBill(owner, null, rent(), meta);
    const dueId = await dueOf(billId);
    await Promise.all([pay(owner, dueId, 20_000_00), pay(manager, dueId, 25_000_00)]);
    expect(await db().expenseBillDue.findUnique({ where: { id: dueId }, select: { status: true, paidMinor: true } })).toEqual({ status: "PAID", paidMinor: 45_000_00 });
  });

  it("the jobs run recording a bill while someone pays it by hand records it once", async () => {
    const { billId } = await saveBill(owner, null, rent({ firstDueOn: today(), autoRecord: "on" }), meta);
    const dueId = await dueOf(billId);
    await Promise.allSettled([getOwnerDb().$transaction((tx) => autoRecordBills(tx, w.gymA.id, today())), pay(manager, dueId, 45_000_00)]);
    expect(await paidAgainst(dueId)).toBe(45_000_00);
    expect(await db().expenseBillDue.findUnique({ where: { id: dueId }, select: { status: true, paidMinor: true } })).toEqual({ status: "PAID", paidMinor: 45_000_00 });
  });

  it("approving and declining at once: only one decision sticks", async () => {
    const e = await addExpense(desk, form({ amount: "3200", title: "Cable" }), { bytes: null }, meta);
    const results = await Promise.allSettled([decideExpense(owner, e.expenseId, { approve: true }, meta), decideExpense(owner, e.expenseId, { approve: false, reason: "No" }, meta)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db().auditLog.count({ where: { entityId: e.expenseId, action: { in: ["expense.approve", "expense.decline"] } } })).toBe(1);
  });

  it("the CSV never starts a cell with a formula", async () => {
    await addExpense(desk, form({ amount: "450", title: "=HYPERLINK(\"https://x.test\",\"Bill\")", vendor: "+SUM(1,1)", billNumber: "@cmd" }), { bytes: null }, meta);
    const csv = (await exportExpenses(owner, {}, meta)).csv;
    expect(csv).toContain("'+SUM(1");
    expect(csv).toContain('"\'=HYPERLINK(""https://x.test"",""Bill"")"');
    expect(csv).toContain("'@cmd");
    expect(csv).toMatch(/,450\.00,/);
  });

  it("front desk can't swap the bill photo once the owner has approved it", async () => {
    const e = await addExpense(desk, form({ amount: "3000", title: "Cable" }), { bytes: await jpeg() }, meta);
    const before = (await db().expense.findUnique({ where: { id: e.expenseId }, select: { receipt: { select: { id: true, storageKey: true } } } }))!.receipt!;
    await decideExpense(owner, e.expenseId, { approve: true }, meta);
    expect(await fails(setExpenseReceipt(desk, e.expenseId, await jpeg(), meta))).toBeInstanceOf(ForbiddenError);
    expect((await db().expense.findUnique({ where: { id: e.expenseId }, select: { receiptId: true } }))!.receiptId).toBe(before.id);
    expect(await db().fileAsset.count({ where: { id: before.id } })).toBe(1);
    // The phone's save-then-send flow still works: a saved one with no photo yet takes one, once.
    const small = await addExpense(desk, form({ amount: "450" }), { bytes: null, coming: true }, meta);
    expect(small.status).toBe("APPROVED");
    await setExpenseReceipt(desk, small.expenseId, await jpeg(), meta);
    expect(await fails(setExpenseReceipt(desk, small.expenseId, await jpeg(), meta))).toBeInstanceOf(ForbiddenError);
    // Owners and managers still replace it.
    await setExpenseReceipt(manager, e.expenseId, await jpeg(), meta);
  });

  it("the repeat warning doesn't tell front desk about someone else's expense", async () => {
    await addExpense(owner, form({ amount: "6500", vendor: "FitServe Chennai", categoryId: cat.repair }), { bytes: null }, meta);
    const err = (await fails(addExpense(desk, form({ amount: "6500", vendor: "FitServe Chennai", categoryId: cat.cleaning }), { bytes: null }, meta))) as ValidationError;
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fieldErrors.allowRepeat?.[0]).toMatch(/^This looks like a repeat/);
    expect(err.fieldErrors.allowRepeat?.[0]).not.toMatch(/FitServe|6,500/);
    // Their own earlier one is named.
    await addExpense(desk, form({ amount: "700", vendor: "Aqua" }), { bytes: null }, meta);
    expect(((await fails(addExpense(desk, form({ amount: "700", vendor: "Aqua" }), { bytes: null }, meta))) as ValidationError).fieldErrors.allowRepeat?.[0]).toMatch(/₹700 to Aqua/);
  });

  it("moving a bill's due day keeps one due a month", async () => {
    const m = monthOf(addDays(today(), -35));
    const monthsWithTwo = async (billId: string) => {
      const dues = await db().expenseBillDue.findMany({ where: { billId }, select: { dueOn: true } });
      const months = dues.map((d) => d.dueOn.toISOString().slice(0, 7));
      return months.filter((x, i) => months.indexOf(x) !== i);
    };
    const open = await saveBill(owner, null, rent({ name: "Open rent", firstDueOn: `${m}-05` }), meta);
    await saveBill(owner, open.billId, rent({ name: "Open rent", firstDueOn: `${m}-10` }), meta);
    expect(await monthsWithTwo(open.billId)).toEqual([]);
    expect((await db().expenseBillDue.findFirst({ where: { billId: open.billId }, orderBy: { dueOn: "asc" }, select: { dueOn: true } }))!.dueOn.toISOString().slice(0, 10)).toBe(`${m}-10`);

    const paid = await saveBill(owner, null, rent({ name: "Paid rent", firstDueOn: `${m}-05` }), meta);
    await pay(owner, await dueOf(paid.billId), 45_000_00);
    await saveBill(owner, paid.billId, rent({ name: "Paid rent", firstDueOn: `${m}-10` }), meta);
    expect(await monthsWithTwo(paid.billId)).toEqual([]);
    await listBills(owner);
    expect(await monthsWithTwo(paid.billId)).toEqual([]);
  });
});
