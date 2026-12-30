import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, fromDateString, localDate } from "@/domain/dates";
import { FeatureNotInPlanError, ForbiddenError } from "@/server/errors";
import { duesSummary, exportDues, listDues } from "@/server/services/billing/dues";
import { memberCrypto } from "@/server/services/members/shared";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);

let w: World;
let ownerA: TenantContext;
let deskA: TenantContext;
let trainerA: TenantContext;
let seq = 500;
let invoiceNo = 0;
const ids: Record<string, string> = {};
let arjunInvoice: string;

async function member(key: string, firstName: string, phone: string | null = null) {
  const id = createId();
  seq += 1;
  await getOwnerDb().member.create({
    data: { id, gymId: w.gymA.id, memberNumber: seq, firstName, lastName: "Test", checkInCode: `P${id.slice(0, 9).toUpperCase()}`, phoneEnc: memberCrypto(w.gymA.id, id).enc("phone", phone) },
  });
  ids[key] = id;
  return id;
}

async function invoice(memberId: string, totalMinor: number, paidMinor: number, dueInDays: number, extra: { status?: "OPEN" | "PAID" | "VOID"; isTest?: boolean; gymId?: string } = {}) {
  invoiceNo += 1;
  const id = createId();
  await getOwnerDb().invoice.create({
    data: {
      id,
      gymId: extra.gymId ?? w.gymA.id,
      number: invoiceNo,
      description: "Monthly membership",
      memberId,
      status: extra.status ?? "OPEN",
      currency: "INR",
      subtotalMinor: totalMinor,
      taxMinor: 0,
      totalMinor,
      amountPaidMinor: paidMinor,
      issuedAt: new Date(),
      dueDate: fromDateString(addDays(today(), dueInDays)),
      isTest: extra.isTest ?? false,
    },
  });
  if (paidMinor > 0) {
    await getOwnerDb().payment.create({
      data: { gymId: extra.gymId ?? w.gymA.id, memberId, invoiceId: id, amountMinor: paidMinor, currency: "INR", method: "CASH", receivedAt: new Date(), recordedById: extra.gymId ? w.staff.ownerB.id : w.staff.ownerA.id, isTest: extra.isTest ?? false },
    });
  }
  return id;
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const owner = getOwnerDb();
  const test = await owner.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await owner.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ } });
    await owner.gymSubscription.create({ data: { gymId: g.id, planId: test.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  const trainerUser = await owner.user.create({ data: { email: "trainer.dues@test.example", name: "Trainer T", passwordHash: "$argon2id$x" } });
  const trainerStaff = await owner.staffMember.create({ data: { gymId: w.gymA.id, userId: trainerUser.id, role: "TRAINER" } });
  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  deskA = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  trainerA = (await resolveTenant(u(trainerUser), "gym-a"))!;

  // Arjun: part-paid, 15 days overdue. Sneha: one overdue, one due in 7 days. Meena: due in 3 days.
  arjunInvoice = await invoice(await member("arjun", "Arjun", "+919003177812"), 1_200_000, 600_000, -15);
  await invoice(await member("sneha", "Sneha"), 250_000, 0, -25);
  await invoice(ids.sneha, 400_000, 200_000, 7);
  await invoice(await member("meena", "Meena"), 250_000, 100_000, 3);
  // Not pending: paid, void, test data, deleted member, another gym.
  await invoice(await member("paid", "Paid"), 250_000, 250_000, -5, { status: "PAID" });
  await invoice(await member("void", "Void"), 250_000, 0, -5, { status: "VOID" });
  await invoice(await member("test", "Testy"), 250_000, 0, -5, { isTest: true });
  await invoice(await member("gone", "Gone"), 250_000, 0, -5);
  await owner.member.update({ where: { id: ids.gone }, data: { deletedAt: new Date() } });
  await invoice(w.memberB.id, 999_900, 0, -5, { gymId: w.gymB.id });
  // A refunded payment after Arjun's real one: not his "last payment", and marked in the panel.
  await owner.payment.create({
    data: { gymId: w.gymA.id, memberId: ids.arjun, invoiceId: arjunInvoice, amountMinor: 50_000, currency: "INR", method: "CARD", status: "REFUNDED", receivedAt: new Date(Date.now() + 60_000), recordedById: w.staff.ownerA.id },
  });
  // The trainer's only client is Meena.
  await owner.trainerClient.create({ data: { gymId: w.gymA.id, trainerId: trainerStaff.id, memberId: ids.meena } });
});

afterAll(async () => {
  await disconnectAll();
});

describe("listDues", () => {
  it("lists one row per member who still owes, with the totals", async () => {
    const r = await listDues(ownerA, {});
    expect(r.rows.map((x) => x.memberId)).toEqual([ids.sneha, ids.arjun, ids.meena]);
    expect(r.totals).toEqual({ pendingMinor: 1_200_000, overdueMinor: 850_000, dueSoonMinor: 350_000, members: 3, overdueMembers: 2, invoices: 4 });
    expect(r.counts).toEqual({ all: 3, overdue: 2, soon: 1 });
  });

  it("shows the decrypted phone, the due label, the last payment and each invoice's payments", async () => {
    const arjun = (await listDues(ownerA, { q: "9003177812" })).rows;
    expect(arjun).toHaveLength(1);
    expect(arjun[0].phone).toBe("+919003177812");
    expect(arjun[0].due.text).toBe("15 days overdue");
    expect(arjun[0].lastPayment?.amountMinor).toBe(600_000);
    expect(arjun[0].invoices[0].payments.map((p) => [p.amountMinor, p.status])).toEqual([
      [600_000, "COMPLETED"],
      [50_000, "REFUNDED"],
    ]);
  });

  it("filters and sorts like the page", async () => {
    expect((await listDues(ownerA, { view: "soon" })).rows.map((x) => x.memberId)).toEqual([ids.meena]);
    expect((await listDues(ownerA, { sort: "amount" })).rows.map((x) => x.memberId)).toEqual([ids.arjun, ids.sneha, ids.meena]);
    // The totals stay those of everyone, whatever the filter.
    expect((await listDues(ownerA, { view: "soon" })).totals.pendingMinor).toBe(1_200_000);
  });

  it("is open to front desk; a trainer is refused", async () => {
    expect((await listDues(deskA, {})).rows).toHaveLength(3);
    await expect(listDues(trainerA, {})).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("duesSummary", () => {
  it("gives the Desk card's totals and the three who owe the most", async () => {
    const s = await duesSummary(ownerA);
    expect(s.totals.pendingMinor).toBe(1_200_000);
    expect(s.top.map((t) => [t.memberId, t.pendingMinor])).toEqual([
      [ids.arjun, 600_000],
      [ids.sneha, 450_000],
      [ids.meena, 150_000],
    ]);
  });
});

describe("exportDues", () => {
  it("writes one CSV row per open invoice and records the export without names", async () => {
    const r = await exportDues(ownerA, { view: "overdue", q: "Sneha" }, meta);
    expect(r.rows).toBe(2);
    expect(r.csv.split("\n")[0]).toContain("Member ID,Name,Phone,Invoice,For,Total,Paid,Pending,Due date,Status");
    expect(r.csv).toContain("25 days overdue");
    const audit = await getOwnerDb().auditLog.findFirstOrThrow({ where: { gymId: w.gymA.id, action: "dues.export" }, orderBy: { createdAt: "desc" } });
    expect(audit.changes).toEqual({ view: "overdue", search: true, rows: 2 });
  });

  it("needs the export permission and the plan's CSV feature", async () => {
    await expect(exportDues(deskA, {}, meta)).rejects.toBeInstanceOf(ForbiddenError);
    const noCsv = { ...ownerA, plan: { ...ownerA.plan!, features: { ...ownerA.plan!.features, csvExport: false } } };
    await expect(exportDues(noCsv, {}, meta)).rejects.toBeInstanceOf(FeatureNotInPlanError);
  });
});
