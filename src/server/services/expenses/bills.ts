import "server-only";
import { addDays, type DateString } from "@/domain/dates";
import { BILL_FREQUENCY_LABELS, billDuesBetween, billLookaheadEnd, dueGroup, monthFirstDay, monthName, monthOf, type BillFrequency, type DueGroup, type ExpenseMethod } from "@/domain/expenses";
import type { ExpenseBillInput, PayBillDueInput } from "@/lib/validation/expenses";
import { recordAudit } from "@/server/audit/tenant-audit";
import type { Tx } from "@/server/db/context";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { todayFor } from "@/server/services/members/shared";
import { assertCan, assertWritable, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { dateOf, dbDate, ensureCategories, vendorFor } from "./common";
import { lockDue, syncDue } from "./expenses";

/**
 * Repeating bills (rent, salaries, EB, licences). Each bill's dues are put on the list up to a month
 * ahead, by the jobs run and whenever Bills opens; paying one (in full or in parts) records expenses
 * linked to it. Works in the gym's own transaction, or the jobs run's (owner role, gymId given).
 */

/**
 * Put any missing due on the list, from each running bill's first due date to a month ahead. A bill
 * has at most one due a month: after its due day moves, a month it was already paid (or skipped) in
 * doesn't get a second one.
 */
export async function ensureBillDues(tx: Tx, gymId: string, today: DateString) {
  const bills = await tx.expenseBill.findMany({ where: { gymId, stoppedAt: null }, select: { id: true, startsOn: true, dueDay: true, frequency: true, amountMinor: true } });
  if (!bills.length) return 0;
  const existing = await tx.expenseBillDue.findMany({ where: { gymId, billId: { in: bills.map((b) => b.id) } }, select: { billId: true, dueOn: true } });
  const taken = new Set(existing.map((d) => `${d.billId}|${monthOf(dateOf(d.dueOn))}`));
  const data = bills.flatMap((b) =>
    billDuesBetween({ startsOn: dateOf(b.startsOn), dueDay: b.dueDay, frequency: b.frequency }, dateOf(b.startsOn), billLookaheadEnd(today))
      .filter((dueOn) => !taken.has(`${b.id}|${monthOf(dueOn)}`))
      .map((dueOn) => ({ gymId, billId: b.id, dueOn: dbDate(dueOn), amountMinor: b.amountMinor }))
  );
  if (!data.length) return 0;
  return (await tx.expenseBillDue.createMany({ data, skipDuplicates: true })).count;
}

/** Bills set to "record it by itself": on the due day, the full amount is saved as paid. */
export async function autoRecordBills(tx: Tx, gymId: string, today: DateString) {
  const dues = await tx.expenseBillDue.findMany({
    where: { gymId, status: "OPEN", paidMinor: 0, dueOn: { lte: dbDate(today) }, bill: { autoRecord: true, stoppedAt: null, amountMinor: { not: null } } },
    take: 200,
    select: { id: true, dueOn: true, bill: { select: { name: true, categoryId: true, vendorId: true, amountMinor: true, method: true } } },
  });
  let recorded = 0;
  for (const d of dues) {
    const amount = d.bill.amountMinor!;
    // Claim the due first. Someone paying it by hand right now holds its row: Postgres re-checks
    // "still open, nothing paid" once they're done, so the claim then matches nothing. (The jobs
    // run's role has no search_path for the app schema, so no raw FOR UPDATE here.)
    const claimed = await tx.expenseBillDue.updateMany({ where: { id: d.id, status: "OPEN", paidMinor: 0 }, data: { paidMinor: amount, amountMinor: amount, status: "PAID" } });
    if (claimed.count !== 1) continue;
    await tx.expense.create({
      data: { gymId, categoryId: d.bill.categoryId, vendorId: d.bill.vendorId, title: `${d.bill.name}, ${monthName(monthOf(dateOf(d.dueOn)))}`, amountMinor: amount, spentOn: d.dueOn, method: d.bill.method ?? "BANK", paidFrom: "GYM_BANK", billDueId: d.id },
      select: { id: true },
    });
    recorded++;
  }
  return recorded;
}

/** The jobs run, per gym: new dues, then bills that record themselves. */
export async function runExpenseJobs(tx: Tx, gymId: string, today: DateString) {
  return { dues: await ensureBillDues(tx, gymId, today), autoRecorded: await autoRecordBills(tx, gymId, today) };
}

const earliest = (a: DateString, b: DateString) => (a < b ? a : b);

function repeatsLabel(frequency: BillFrequency, dueDay: number, startsOn: DateString) {
  const day = dueDay >= 31 ? "last day" : `on the ${ordinal(dueDay)}`;
  if (frequency === "MONTHLY") return `Monthly, ${day}`;
  const month = new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "UTC" }).format(dbDate(startsOn));
  if (frequency === "YEARLY") return `Yearly, ${dueDay >= 31 ? "end of" : dueDay} ${month}`;
  return `${BILL_FREQUENCY_LABELS[frequency]}, ${day}`;
}
function ordinal(n: number) {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${s}`;
}

/** Bills to pay: open dues by overdue / this week / later, and the repeating bills. */
export async function listBills(ctx: TenantContext) {
  assertCan(ctx, "expenses.manage");
  const today = todayFor(ctx);
  return inTenant(ctx, async (tx) => {
    await ensureBillDues(tx, ctx.gym.id, today);
    const dues = await tx.expenseBillDue.findMany({
      where: { status: "OPEN", dueOn: { lte: dbDate(billLookaheadEnd(today)) } },
      orderBy: [{ dueOn: "asc" }],
      take: 200,
      select: { id: true, dueOn: true, amountMinor: true, paidMinor: true, bill: { select: { id: true, name: true, amountMinor: true, method: true, stoppedAt: true, category: { select: { name: true } }, vendor: { select: { name: true } } } } },
    });
    const bills = await tx.expenseBill.findMany({
      where: { stoppedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, amountMinor: true, frequency: true, dueDay: true, startsOn: true, autoRecord: true, method: true, category: { select: { id: true, name: true } }, vendor: { select: { name: true } } },
    });
    const next = new Map<string, DateString>();
    for (const d of dues) if (!next.has(d.bill.id)) next.set(d.bill.id, dateOf(d.dueOn));
    const paidThisMonth = await tx.expenseBillDue.count({ where: { status: "PAID", dueOn: { gte: dbDate(`${monthOf(today)}-01`), lte: dbDate(today) } } });
    return {
      today,
      currency: ctx.gym.currency,
      paidThisMonth,
      dues: dues
        .filter((d) => !d.bill.stoppedAt)
        .map((d) => {
          const amountMinor = d.amountMinor ?? d.bill.amountMinor;
          return {
            id: d.id,
            billId: d.bill.id,
            name: d.bill.name,
            category: d.bill.category.name,
            vendor: d.bill.vendor?.name ?? null,
            dueOn: dateOf(d.dueOn),
            group: dueGroup(dateOf(d.dueOn), today) as DueGroup,
            amountMinor,
            paidMinor: d.paidMinor,
            leftMinor: amountMinor === null ? null : Math.max(0, amountMinor - d.paidMinor),
            method: d.bill.method as ExpenseMethod | null,
          };
        }),
      bills: bills.map((b) => ({
        id: b.id,
        name: b.name,
        category: b.category,
        vendor: b.vendor?.name ?? null,
        amountMinor: b.amountMinor,
        frequency: b.frequency,
        dueDay: b.dueDay,
        repeats: repeatsLabel(b.frequency, b.dueDay, dateOf(b.startsOn)),
        autoRecord: b.autoRecord,
        method: b.method,
        nextDue: next.get(b.id) ?? null,
      })),
    };
  });
}

export async function getBill(ctx: TenantContext, billId: string) {
  assertCan(ctx, "expenses.manage");
  const today = todayFor(ctx);
  const bill = await inTenant(ctx, async (tx) => {
    const b = await tx.expenseBill.findFirst({ where: { id: billId, stoppedAt: null }, select: { id: true, name: true, categoryId: true, amountMinor: true, frequency: true, dueDay: true, startsOn: true, method: true, autoRecord: true, vendor: { select: { name: true } } } });
    if (!b) return null;
    const next = await tx.expenseBillDue.findFirst({ where: { billId, status: "OPEN", dueOn: { gte: dbDate(today) } }, orderBy: { dueOn: "asc" }, select: { dueOn: true } });
    return { ...b, vendor: b.vendor?.name ?? null, startsOn: dateOf(b.startsOn), nextDue: next ? dateOf(next.dueOn) : null };
  });
  if (!bill) throw new NotFoundError("Bill not found.");
  return bill;
}

/**
 * Add a bill, or change one. A change applies from the first due date given: unpaid dues from that
 * month on (or from today, if sooner) are replaced; earlier dues and paid ones stay as they were.
 */
export async function saveBill(ctx: TenantContext, billId: string | null, input: ExpenseBillInput, meta: RequestMeta) {
  assertCan(ctx, "expenses.manage");
  assertWritable(ctx);
  const today = todayFor(ctx);
  if (input.firstDueOn < addDays(today, -62)) throw new ValidationError("Choose a due date from the last two months or later.", { firstDueOn: ["Choose a due date from the last two months or later."] });
  if (input.firstDueOn > addDays(today, 400)) throw new ValidationError("Choose a due date within the next year.", { firstDueOn: ["Choose a due date within the next year."] });
  const dueDay = input.lastDay ? 31 : Number(input.firstDueOn.slice(8, 10));
  return inTenant(ctx, async (tx) => {
    await ensureCategories(tx, ctx.gym.id);
    const cat = await tx.expenseCategory.findFirst({ where: { id: input.categoryId, archivedAt: null }, select: { id: true } });
    if (!cat) throw new ValidationError("Choose a category.", { categoryId: ["Choose a category."] });
    const vendorId = await vendorFor(tx, ctx.gym.id, input.vendor);
    const data = { name: input.name, categoryId: input.categoryId, vendorId, amountMinor: input.amount, frequency: input.frequency, dueDay, startsOn: dbDate(input.firstDueOn), method: input.method, autoRecord: input.autoRecord };
    let id = billId;
    if (id) {
      if (!(await tx.expenseBill.count({ where: { id, stoppedAt: null } }))) throw new NotFoundError("Bill not found.");
      await tx.expenseBill.update({ where: { id }, data, select: { id: true } });
      await tx.expenseBillDue.deleteMany({ where: { billId: id, status: "OPEN", paidMinor: 0, dueOn: { gte: dbDate(earliest(today, monthFirstDay(monthOf(input.firstDueOn)))) }, payments: { none: {} } } });
    } else id = (await tx.expenseBill.create({ data: { gymId: ctx.gym.id, ...data }, select: { id: true } })).id;
    await ensureBillDues(tx, ctx.gym.id, today);
    await recordAudit(tx, ctx, { action: billId ? "expense_bill.update" : "expense_bill.create", entityType: "ExpenseBill", entityId: id, changes: { name: input.name, amountMinor: input.amount, frequency: input.frequency } }, meta);
    return { billId: id };
  });
}

/** Stop a bill: no more dues; open ones nothing was paid against go. Paid history stays. */
export async function stopBill(ctx: TenantContext, billId: string, meta: RequestMeta) {
  assertCan(ctx, "expenses.manage");
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    if (!(await tx.expenseBill.count({ where: { id: billId, stoppedAt: null } }))) throw new NotFoundError("Bill not found.");
    await tx.expenseBill.update({ where: { id: billId }, data: { stoppedAt: new Date() }, select: { id: true } });
    await tx.expenseBillDue.deleteMany({ where: { billId, status: "OPEN", paidMinor: 0, payments: { none: {} } } });
    await recordAudit(tx, ctx, { action: "expense_bill.stop", entityType: "ExpenseBill", entityId: billId }, meta);
  });
}

/** Pay a due in full or in part: the payment is saved as an expense linked to it. */
export async function payBillDue(ctx: TenantContext, input: PayBillDueInput, meta: RequestMeta) {
  assertCan(ctx, "expenses.manage");
  assertWritable(ctx);
  const today = todayFor(ctx);
  if (input.spentOn > today) throw new ValidationError("The date can't be in the future.", { spentOn: ["The date can't be in the future."] });
  return inTenant(ctx, async (tx) => {
    await lockDue(tx, input.dueId);
    const due = await tx.expenseBillDue.findFirst({
      where: { id: input.dueId },
      select: { id: true, dueOn: true, status: true, amountMinor: true, paidMinor: true, bill: { select: { name: true, categoryId: true, vendorId: true, amountMinor: true } } },
    });
    if (!due) throw new NotFoundError("Bill not found.");
    if (due.status !== "OPEN") throw new ConflictError("This bill is already paid.");
    let amount = due.amountMinor ?? due.bill.amountMinor;
    if (amount === null) {
      if (!input.billAmount) throw new ValidationError("Enter the bill's amount this time.", { billAmount: ["Enter the bill's amount this time."] });
      amount = input.billAmount;
      await tx.expenseBillDue.update({ where: { id: due.id }, data: { amountMinor: amount }, select: { id: true } });
    }
    const left = amount - due.paidMinor;
    if (input.amount > left) throw new ValidationError(`Only ${(left / 100).toLocaleString("en-IN")} is left to pay.`, { amount: ["That's more than what's left to pay."] });
    const expense = await tx.expense.create({
      data: { gymId: ctx.gym.id, categoryId: due.bill.categoryId, vendorId: due.bill.vendorId, title: `${due.bill.name}, ${monthName(monthOf(dateOf(due.dueOn)))}`, amountMinor: input.amount, spentOn: dbDate(input.spentOn), method: input.method, paidFrom: input.paidFrom, billDueId: due.id, addedById: ctx.staffId },
      select: { id: true },
    });
    await syncDue(tx, due.id);
    await recordAudit(tx, ctx, { action: "expense_bill.pay", entityType: "ExpenseBillDue", entityId: due.id, changes: { amountMinor: input.amount, expenseId: expense.id } }, meta);
    return { expenseId: expense.id, paidInFull: input.amount === left };
  });
}

/** Not paying this one (the shop was closed, the bill was waived): it leaves the list. */
export async function skipBillDue(ctx: TenantContext, dueId: string, meta: RequestMeta) {
  assertCan(ctx, "expenses.manage");
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    await lockDue(tx, dueId);
    const due = await tx.expenseBillDue.findFirst({ where: { id: dueId }, select: { status: true, paidMinor: true } });
    if (!due) throw new NotFoundError("Bill not found.");
    if (due.status !== "OPEN" || due.paidMinor > 0) throw new ConflictError("Only an unpaid bill can be skipped.");
    await tx.expenseBillDue.update({ where: { id: dueId }, data: { status: "SKIPPED" }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "expense_bill.skip", entityType: "ExpenseBillDue", entityId: dueId }, meta);
  });
}
