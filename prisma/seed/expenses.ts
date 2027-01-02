import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { addDays, type DateString } from "@/domain/dates";
import { addMonths, billDuesBetween, DEFAULT_EXPENSE_CATEGORIES, monthFirstDay, monthOf, type BillFrequency, type ExpenseMethod } from "@/domain/expenses";
import { GYMS } from "./config";
import { at, id, localDay } from "./lib";

/**
 * Expenses: every gym gets the ready-made categories (a few with budgets), its rules, four vendors,
 * three months of spending (rent, salaries, EB, broadband and small cash buys), one front-desk
 * expense waiting for the owner, and four repeating bills with their dues (past ones paid).
 * Deterministic (no faker).
 */

const BUDGETS: Record<string, number> = { rent: 45_000_00, salary: 65_000_00, electricity: 20_000_00, water: 1_500_00, internet: 1_500_00, cleaning: 8_000_00, repair: 8_000_00, "shop-stock": 15_000_00, marketing: 6_000_00, misc: 3_000_00 };

const date = (d: DateString) => new Date(`${d}T00:00:00Z`);

export async function seedExpenses(db: PrismaClient) {
  const t = localDay(0);
  const today: DateString = `${t.y}-${String(t.m + 1).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`;
  const thisMonth = monthOf(today);

  for (const spec of GYMS) {
    const gym = await db.gym.findUniqueOrThrow({ where: { slug: spec.slug }, select: { id: true } });
    const gymId = gym.id;
    const staff = await db.staffMember.findMany({ where: { gymId, status: "ACTIVE", role: { in: ["OWNER", "FRONT_DESK"] } }, select: { id: true, role: true } });
    const owner = staff.find((s) => s.role === "OWNER");
    const desk = staff.find((s) => s.role === "FRONT_DESK") ?? owner;
    if (!owner || !desk) continue;

    await db.expenseSettings.create({ data: { gymId } });
    const cats = DEFAULT_EXPENSE_CATEGORIES.map((c, i) => ({ id: id(), gymId, builtinKey: c.key, name: c.name, countsAs: c.countsAs, monthlyBudgetMinor: BUDGETS[c.key] ?? null, sortOrder: i, createdAt: at(-100, 9) }));
    await db.expenseCategory.createMany({ data: cats });
    const cat = (key: string) => cats.find((c) => c.builtinKey === key)!.id;

    const vendors = { landlord: id(), eb: id(), net: id(), supplier: id() };
    await db.expenseVendor.createMany({
      data: [
        { id: vendors.landlord, gymId, name: "Murugan Estates", note: "Rent to bank account ending 2211" },
        { id: vendors.eb, gymId, name: "TANGEDCO", note: "Consumer no. saved" },
        { id: vendors.net, gymId, name: "ACT Fibernet" },
        { id: vendors.supplier, gymId, name: "Protein Hub", gstin: "33AAFCP1234A1Z2" },
      ],
    });

    // Repeating bills, and their dues from two months back to a month ahead.
    type BillSpec = { name: string; key: string; vendorId: string | null; amountMinor: number | null; frequency: BillFrequency; dueDay: number; startsOn: DateString; method: ExpenseMethod; autoRecord: boolean };
    const firstMonth = addMonths(thisMonth, -2);
    const bills: BillSpec[] = [
      { name: "Shop rent", key: "rent", vendorId: vendors.landlord, amountMinor: 45_000_00, frequency: "MONTHLY", dueDay: 5, startsOn: `${firstMonth}-05`, method: "BANK", autoRecord: false },
      { name: "Broadband", key: "internet", vendorId: vendors.net, amountMinor: 1_499_00, frequency: "MONTHLY", dueDay: 8, startsOn: `${firstMonth}-08`, method: "UPI", autoRecord: true },
      { name: "EB bill", key: "electricity", vendorId: vendors.eb, amountMinor: null, frequency: "MONTHLY", dueDay: 20, startsOn: `${firstMonth}-20`, method: "UPI", autoRecord: false },
      { name: "Fire and trade licence", key: "licences", vendorId: null, amountMinor: 3_500_00, frequency: "YEARLY", dueDay: 1, startsOn: addDays(today, 20), method: "BANK", autoRecord: false },
    ];
    const ebAmounts = [16_900_00, 18_400_00, 17_200_00];
    for (const b of bills) {
      const billId = id();
      await db.expenseBill.create({ data: { id: billId, gymId, name: b.name, categoryId: cat(b.key), vendorId: b.vendorId, amountMinor: b.amountMinor, frequency: b.frequency, dueDay: b.dueDay, startsOn: date(b.startsOn), method: b.method, autoRecord: b.autoRecord, createdAt: at(-70, 10) } });
      const dues = billDuesBetween(b, b.startsOn, addDays(today, 31));
      for (const [i, dueOn] of dues.entries()) {
        const paid = dueOn < today;
        const amount = b.amountMinor ?? (paid ? ebAmounts[i % ebAmounts.length] : null);
        const dueId = id();
        await db.expenseBillDue.create({ data: { id: dueId, gymId, billId, dueOn: date(dueOn), amountMinor: amount, paidMinor: paid && amount ? amount : 0, status: paid ? "PAID" : "OPEN" } });
        if (paid && amount)
          await db.expense.create({
            data: { gymId, categoryId: cat(b.key), vendorId: b.vendorId, title: `${b.name}, ${new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "UTC" }).format(date(dueOn))}`, amountMinor: amount, spentOn: date(dueOn), method: b.method, paidFrom: "GYM_BANK", addedById: b.autoRecord ? null : owner.id, billDueId: dueId, createdAt: date(dueOn) },
          });
      }
    }

    // Salaries at each month's end, and everyday spending through the months.
    const expenses: Prisma.ExpenseCreateManyInput[] = [];
    const add = (spentOn: DateString, key: string, title: string, amountMinor: number, method: ExpenseMethod, by: string, extra: Record<string, unknown> = {}) => {
      if (spentOn > today) return;
      expenses.push({ id: id(), gymId, categoryId: cat(key), title, amountMinor, spentOn: date(spentOn), method, paidFrom: method === "CASH" ? "CASH_DRAWER" : "GYM_BANK", addedById: by, createdAt: date(spentOn), ...extra });
    };
    for (const back of [2, 1, 0]) {
      const month = addMonths(thisMonth, -back);
      const day = (n: number) => `${month}-${String(n).padStart(2, "0")}`;
      if (back > 0) add(addDays(monthFirstDay(addMonths(month, 1)), -1), "salary", `Salaries, ${new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "UTC" }).format(date(day(1)))}`, 62_000_00, "BANK", owner.id);
      add(day(2), "water", "Drinking water cans", 1_200_00, "CASH", desk.id);
      add(day(9), "cleaning", "Housekeeping, monthly contract", 8_000_00, "UPI", owner.id);
      add(day(12), "cleaning", "Phenyl and mops", 1_350_00, "CASH", desk.id);
      add(day(15), "shop-stock", "Whey and bottles for the shop", 12_300_00, "BANK", owner.id, { vendorId: vendors.supplier, gstMinor: 1_476_00, billNumber: `PH-${back}41` });
      add(day(18), "marketing", "Meta ads", 5_000_00, "CARD", owner.id);
      add(day(24), "repair", "Treadmill belt replaced", back === 1 ? 6_500_00 : 2_200_00, "UPI", owner.id);
      add(day(26), "misc", "Tea and snacks for staff", 900_00, "CASH", desk.id);
    }
    // A front-desk buy over the limit, waiting for the owner.
    expenses.push({ id: id(), gymId, categoryId: cat("repair"), title: "Cable for the lat pulldown", amountMinor: 3_200_00, spentOn: date(today), method: "CASH", paidFrom: "CASH_DRAWER", status: "PENDING", addedById: desk.id, createdAt: at(0, 9) });
    await db.expense.createMany({ data: expenses });
  }
}
