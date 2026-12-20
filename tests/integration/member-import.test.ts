import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, localDate } from "@/domain/dates";
import type { ImportRow } from "@/domain/member-import";
import { appDb } from "@/server/db/client";
import { ForbiddenError, PlanLimitError, ValidationError } from "@/server/errors";
import { createMembershipPlan } from "@/server/services/membership-plans";
import { importMembers, previewMemberImport } from "@/server/services/members/import";
import { getMemberProfile } from "@/server/services/members/profile";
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
let managerA: TenantContext;
let ownerB: TenantContext;

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const owner = getOwnerDb();
  const test = await owner.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await owner.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ } });
    await owner.gymSubscription.create({ data: { gymId: g.id, planId: test.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
    await owner.gymCounter.createMany({ data: [{ gymId: g.id, key: "member", value: 1 }, { gymId: g.id, key: "invoice", value: 0 }] });
  }
  const managerUser = await owner.user.create({ data: { email: "manager.a@test.example", name: "Manager A", passwordHash: "$argon2id$x" } });
  await owner.staffMember.create({ data: { gymId: w.gymA.id, userId: managerUser.id, role: "MANAGER" } });

  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  deskA = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  managerA = (await resolveTenant(u(managerUser), "gym-a"))!;
  ownerB = (await resolveTenant(u(w.users.ownerB), "gym-b"))!;
  await createMembershipPlan(ownerA, { name: "Quarterly", description: null, type: "QUARTERLY", price: 675_000, durationDays: 90, classCredits: null, allowFreeze: true, maxFreezeDays: 14, cancellationNoticeDays: 7, cancellationFee: 50_000, isActive: true }, meta);
  await createMembershipPlan(ownerA, { name: "10 Classes", description: null, type: "CLASS_PACK", price: 200_000, durationDays: 60, classCredits: 10, allowFreeze: false, maxFreezeDays: 0, cancellationNoticeDays: 0, cancellationFee: 0, isActive: true }, meta);
});

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

const dmy = (iso: string) => iso.split("-").reverse().join("/");

describe("bulk member import", () => {
  it("is for owners only", async () => {
    const rows: ImportRow[] = [{ line: 2, firstName: "A", lastName: "B" }];
    await expect(previewMemberImport(managerA, rows)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(importMembers(deskA, rows, meta)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("previews row by row without writing anything", async () => {
    const before = await getOwnerDb().member.count({ where: { gymId: w.gymA.id } });
    const start = addDays(today(), -10);
    const preview = await previewMemberImport(ownerA, [
      { line: 2, firstName: "Ravi", lastName: "Kumar", email: "ravi@import.example", phone: "9876543210", plan: "quarterly", membershipStart: dmy(start) },
      { line: 3, fullName: "Anand", email: "RAVI@import.example" },
      { line: 4, firstName: "Meena", lastName: "R", plan: "Gold", membershipStart: "01/01/2026" },
      { line: 5, firstName: "Sita", lastName: "P", dateOfBirth: "31/02/1990", membershipEnd: "01/01/2026" },
      { line: 6, firstName: "Gopal", lastName: "V", phone: "+91 98765 43210" },
    ]);
    expect(await getOwnerDb().member.count({ where: { gymId: w.gymA.id } })).toBe(before);
    const byLine = Object.fromEntries(preview.rows.map((r) => [r.line, r]));
    expect(byLine[2]).toMatchObject({ status: "ready", name: "Ravi Kumar", plan: { name: "Quarterly", startDate: start, endDate: addDays(start, 89), state: "active" } });
    expect(byLine[3].status).toBe("error");
    expect(byLine[3].messages.join()).toMatch(/same as row 2/);
    expect(byLine[3].messages.join()).toMatch(/one word only/);
    expect(byLine[4].messages.join()).toMatch(/"Gold" is not one of your plans/);
    expect(byLine[5].messages.join()).toMatch(/Date of birth/);
    expect(byLine[5].messages.join()).toMatch(/give the plan name/);
    expect(byLine[6]).toMatchObject({ status: "warning", messages: [expect.stringMatching(/same number as row 2/)] });
    expect(preview).toMatchObject({ importable: 2, withMembership: 1, limit: { allowed: true } });
  });

  it("imports the valid rows with encrypted details and their membership, and skips the rest", async () => {
    const start = addDays(today(), -100);
    const result = await importMembers(
      ownerA,
      [
        { line: 2, firstName: "Ravi", lastName: "Kumar", email: "ravi@import.example", phone: "9876543210", address: "12 MG Road", healthNotes: "Asthma", memberSince: "01/01/2024", plan: "Quarterly", membershipStart: dmy(today()), membershipEnd: dmy(addDays(today(), 29)) },
        { line: 3, firstName: "Lakshmi", lastName: "N", plan: "10 classes", membershipStart: dmy(start), classCredits: "4" },
        { line: 4, firstName: "", lastName: "Nobody" },
      ],
      meta
    );
    expect(result).toMatchObject({ imported: 2, memberships: 2, firstNumber: 2, lastNumber: 3 });
    expect(result.skipped).toEqual([expect.objectContaining({ line: 4, status: "error" })]);

    const owner = getOwnerDb();
    const ravi = await owner.member.findFirstOrThrow({ where: { gymId: w.gymA.id, email: "ravi@import.example" }, include: { memberships: true } });
    expect(ravi.memberNumber).toBe(2);
    expect(JSON.stringify(ravi)).not.toContain("MG Road");
    expect(ravi.memberships).toHaveLength(1);
    expect(ravi.memberships[0].endDate.toISOString().slice(0, 10)).toBe(addDays(today(), 29));
    expect(localDate(ravi.joinedAt, TZ)).toBe("2024-01-01");
    expect(await owner.invoice.count({ where: { memberId: ravi.id } })).toBe(0);

    const profile = await getMemberProfile(ownerA, ravi.id);
    expect(profile.member).toMatchObject({ phone: "9876543210", address: "12 MG Road", healthNotes: "Asthma" });

    const lakshmi = await owner.member.findFirstOrThrow({ where: { gymId: w.gymA.id, firstName: "Lakshmi" }, include: { memberships: true } });
    expect(lakshmi.memberships[0]).toMatchObject({ classCreditsRemaining: 4 });
    expect(lakshmi.memberships[0].endDate.toISOString().slice(0, 10)).toBe(addDays(start, 59));

    expect(await owner.auditLog.count({ where: { gymId: w.gymA.id, action: "member.import" } })).toBe(1);
    expect(await owner.auditLog.count({ where: { gymId: w.gymA.id, action: "member.create", changes: { path: ["source"], equals: "import" } } })).toBe(2);
  });

  it("skips emails that already exist in the gym, but not in another gym", async () => {
    const rows: ImportRow[] = [{ line: 2, firstName: "Ravi", lastName: "Again", email: "ravi@import.example" }];
    const preview = await previewMemberImport(ownerA, rows);
    expect(preview.rows[0].messages[0]).toMatch(/already exists \(M-000002\)/);
    await expect(importMembers(ownerA, rows, meta)).rejects.toBeInstanceOf(ValidationError);
    await expect(importMembers(ownerB, rows, meta)).resolves.toMatchObject({ imported: 1 });
  });

  it("refuses a file that would go over the plan's member limit", async () => {
    const used = await getOwnerDb().member.count({ where: { gymId: w.gymA.id, deletedAt: null } });
    const rows: ImportRow[] = Array.from({ length: 10 - used + 1 }, (_, i) => ({ line: i + 2, firstName: "Bulk", lastName: `M${i}` }));
    expect((await previewMemberImport(ownerA, rows)).limit.allowed).toBe(false);
    await expect(importMembers(ownerA, rows, meta)).rejects.toBeInstanceOf(PlanLimitError);
    expect(await getOwnerDb().member.count({ where: { gymId: w.gymA.id, deletedAt: null } })).toBe(used);
  });
});
