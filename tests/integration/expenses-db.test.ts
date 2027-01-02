import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTwoGyms, type World } from "../support/fixtures";
import { asApp, disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/**
 * Expenses at the database: only the gym's staff read or write them (members never do), another
 * gym sees nothing, and the stored values stay sane (amounts, GST, a decline needs a reason).
 */

let w: World;
const db = () => getOwnerDb();
const ids = { cat: "", catB: "", expense: "", bill: "", due: "", aliceUser: "" };

const as = {
  owner: () => ({ userId: w.users.ownerA.id, gymId: w.gymA.id }),
  desk: () => ({ userId: w.users.deskA.id, gymId: w.gymA.id }),
  ownerB: () => ({ userId: w.users.ownerB.id, gymId: w.gymB.id }),
  alice: () => ({ userId: ids.aliceUser, gymId: w.gymA.id, memberId: w.memberA.id }),
};

async function fails(p: Promise<unknown>) {
  try {
    await p;
    return "";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  ids.aliceUser = createId();
  await db().user.create({ data: { id: ids.aliceUser, email: "alice-app@example.com", name: "Alice", passwordHash: "x" } });
  await db().memberAccount.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, userId: ids.aliceUser } });
  ids.cat = createId();
  ids.catB = createId();
  await db().expenseCategory.createMany({
    data: [
      { id: ids.cat, gymId: w.gymA.id, name: "Rent", builtinKey: "rent", monthlyBudgetMinor: 45_000_00 },
      { id: ids.catB, gymId: w.gymB.id, name: "Rent", builtinKey: "rent" },
    ],
  });
  ids.expense = createId();
  await db().expense.create({ data: { id: ids.expense, gymId: w.gymA.id, categoryId: ids.cat, amountMinor: 45_000_00, spentOn: new Date("2026-12-05"), method: "BANK", addedById: w.staff.ownerA.id } });
  ids.bill = createId();
  await db().expenseBill.create({ data: { id: ids.bill, gymId: w.gymA.id, name: "Shop rent", categoryId: ids.cat, amountMinor: 45_000_00, frequency: "MONTHLY", dueDay: 5, startsOn: new Date("2027-01-05") } });
  ids.due = createId();
  await db().expenseBillDue.create({ data: { id: ids.due, gymId: w.gymA.id, billId: ids.bill, dueOn: new Date("2027-01-05"), amountMinor: 45_000_00 } });
  await db().expenseSettings.create({ data: { gymId: w.gymA.id } });
});

afterAll(disconnectAll);

describe("expenses: who can read", () => {
  it("staff of the gym read its expenses, bills and settings", async () => {
    for (const who of [as.owner(), as.desk()]) {
      const seen = await asApp(who, async (tx) => ({
        expenses: await tx.expense.count(),
        categories: await tx.expenseCategory.count(),
        dues: await tx.expenseBillDue.count(),
        settings: await tx.expenseSettings.count(),
      }));
      expect(seen).toEqual({ expenses: 1, categories: 1, dues: 1, settings: 1 });
    }
  });

  it("members never see a gym's spending", async () => {
    const seen = await asApp(as.alice(), async (tx) => [await tx.expense.count(), await tx.expenseCategory.count(), await tx.expenseBill.count(), await tx.expenseSettings.count()]);
    expect(seen).toEqual([0, 0, 0, 0]);
    expect(await fails(asApp(as.alice(), (tx) => tx.expenseVendor.create({ data: { gymId: w.gymA.id, name: "X" } })))).toMatch(/row-level security/);
  });

  it("another gym sees nothing and can't write into this one", async () => {
    expect(await asApp(as.ownerB(), (tx) => tx.expense.count())).toBe(0);
    expect(await fails(asApp(as.ownerB(), (tx) => tx.expense.create({ data: { gymId: w.gymA.id, categoryId: ids.cat, amountMinor: 1_00, spentOn: new Date("2027-01-01"), method: "CASH" } })))).toMatch(/row-level security/);
    // Gym B's own expense can't point at gym A's category.
    expect(await fails(asApp(as.ownerB(), (tx) => tx.expense.create({ data: { gymId: w.gymB.id, categoryId: ids.cat, amountMinor: 1_00, spentOn: new Date("2027-01-01"), method: "CASH" } })))).toMatch(/foreign key|violates/i);
  });
});

describe("expenses: stored values", () => {
  const add = (data: Record<string, unknown>) =>
    asApp(as.owner(), (tx) => tx.expense.create({ data: { gymId: w.gymA.id, categoryId: ids.cat, amountMinor: 1_000_00, spentOn: new Date("2027-01-01"), method: "CASH", ...data } }));

  it("rejects a zero amount and GST above the amount", async () => {
    expect(await fails(add({ amountMinor: 0 }))).toMatch(/Expense_values/);
    expect(await fails(add({ gstMinor: 1_000_01 }))).toMatch(/Expense_values/);
  });

  it("a declined expense needs a reason, and only a declined one has one", async () => {
    expect(await fails(add({ status: "DECLINED" }))).toMatch(/Expense_values/);
    expect(await fails(add({ declineReason: "why" }))).toMatch(/Expense_values/);
    expect(await fails(add({ status: "DECLINED", declineReason: "Not a gym expense" }))).toBe("");
  });

  it("a bill recorded by itself needs a fixed amount, and due days stay 1-31", async () => {
    const bill = (data: Record<string, unknown>) =>
      asApp(as.owner(), (tx) => tx.expenseBill.create({ data: { gymId: w.gymA.id, name: "EB", categoryId: ids.cat, frequency: "MONTHLY", dueDay: 20, startsOn: new Date("2027-01-20"), ...data } }));
    expect(await fails(bill({ autoRecord: true }))).toMatch(/ExpenseBill_values/);
    expect(await fails(bill({ dueDay: 32 }))).toMatch(/ExpenseBill_values/);
    expect(await fails(bill({}))).toBe("");
  });

  it("one due per bill and date", async () => {
    expect(await fails(asApp(as.owner(), (tx) => tx.expenseBillDue.create({ data: { gymId: w.gymA.id, billId: ids.bill, dueOn: new Date("2027-01-05") } })))).toMatch(/Unique constraint|unique/i);
  });

  it("the gym of a row can't be changed", async () => {
    expect(await fails(db().expense.update({ where: { id: ids.expense }, data: { gymId: w.gymB.id } }))).toMatch(/cannot be changed|foreign key|violates/i);
  });
});
