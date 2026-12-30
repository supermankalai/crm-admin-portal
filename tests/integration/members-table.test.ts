import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, dayBounds, fromDateString, localDate } from "@/domain/dates";
import { ForbiddenError } from "@/server/errors";
import { browserList } from "@/server/services/members/browser";
import { exportMembers } from "@/server/services/members/export";
import { listMembers } from "@/server/services/members/list";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);
const meta = { ip: "127.0.0.1", userAgent: "vitest" };

let w: World;
let ownerA: TenantContext;
let deskA: TenantContext;
let monthly: string;
let yearly: string;
let trainerId: string;
let locationA: string;
const ids: Record<string, string> = {};

async function addMember(key: string, firstName: string, lastName: string, joinedDaysAgo = 0) {
  const id = createId();
  const n = await getOwnerDb().member.count({ where: { gymId: w.gymA.id } });
  await getOwnerDb().member.create({
    data: { id, gymId: w.gymA.id, memberNumber: 200 + n, firstName, lastName, checkInCode: `T${id.slice(0, 9).toUpperCase()}`, joinedAt: new Date(Date.now() - joinedDaysAgo * 86_400_000) },
  });
  ids[key] = id;
  return id;
}

async function giveMembership(memberId: string, planId: string, start: string, end: string) {
  await getOwnerDb().membership.create({ data: { id: createId(), gymId: w.gymA.id, memberId, planId, startDate: fromDateString(start), endDate: fromDateString(end), priceMinor: 180_000, status: "ACTIVE" } });
}

async function checkIn(memberId: string, daysAgo: number) {
  const at = new Date(dayBounds(today(), TZ).start.getTime() - daysAgo * 86_400_000 + 7 * 3_600_000);
  await getOwnerDb().checkIn.create({ data: { gymId: w.gymA.id, memberId, locationId: locationA, method: "NAME_SEARCH", result: "ALLOWED", checkedInAt: at } });
}

const names = (rows: { name: string }[]) => rows.map((r) => r.name).sort();

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const owner = getOwnerDb();
  const test = await owner.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await owner.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ } });
    await owner.gymSubscription.create({ data: { gymId: g.id, planId: test.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  const trainerUser = await owner.user.create({ data: { email: "trainer.table@test.example", name: "Trainer T", passwordHash: "$argon2id$x" } });
  trainerId = (await owner.staffMember.create({ data: { gymId: w.gymA.id, userId: trainerUser.id, role: "TRAINER" } })).id;
  const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  deskA = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  monthly = (await owner.membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 180_000, durationDays: 30 } })).id;
  yearly = (await owner.membershipPlan.create({ data: { gymId: w.gymA.id, name: "Yearly", type: "YEARLY", priceMinor: 1_500_000, durationDays: 365 } })).id;
  locationA = (await owner.location.create({ data: { gymId: w.gymA.id, name: "Main" } })).id;

  const t = today();
  await giveMembership(await addMember("asha", "Asha", "Monthly"), monthly, addDays(t, -10), addDays(t, 20));
  await giveMembership(await addMember("bala", "Bala", "Yearly", 120), yearly, addDays(t, -100), addDays(t, 265));
  await giveMembership(await addMember("chitra", "Chitra", "Lapsed", 200), monthly, addDays(t, -60), addDays(t, -30)); // expired Monthly
  await addMember("deepa", "Deepa", "Never", 200);
  await checkIn(ids.asha, 2);
  await checkIn(ids.bala, 40);
  await checkIn(ids.chitra, 20);
  await owner.trainerClient.create({ data: { gymId: w.gymA.id, trainerId, memberId: ids.bala } });
});

afterAll(async () => {
  await disconnectAll();
});

describe("members list: more filters", () => {
  it("plan: members with a current or upcoming membership on that plan", async () => {
    expect(names((await listMembers(ownerA, { planId: monthly })).rows)).toEqual(["Asha Monthly"]);
    expect(names((await listMembers(ownerA, { planId: yearly })).rows)).toEqual(["Bala Yearly"]);
  });

  it("last visit: nobody who came in the window, and 'never' means no visit at all", async () => {
    const r14 = names((await listMembers(ownerA, { lastVisit: "14" })).rows);
    expect(r14).toContain("Bala Yearly");
    expect(r14).toContain("Chitra Lapsed");
    expect(r14).toContain("Deepa Never");
    expect(r14).not.toContain("Asha Monthly");
    const r30 = names((await listMembers(ownerA, { lastVisit: "30" })).rows);
    expect(r30).toContain("Bala Yearly");
    expect(r30).not.toContain("Chitra Lapsed");
    const never = names((await listMembers(ownerA, { lastVisit: "never" })).rows);
    expect(never).toContain("Deepa Never");
    expect(never).not.toContain("Bala Yearly");
  });

  it("joined: in the last 90 days", async () => {
    const r = names((await listMembers(ownerA, { joined: "90" })).rows);
    expect(r).toContain("Asha Monthly");
    expect(r).not.toContain("Bala Yearly");
    expect(r).not.toContain("Deepa Never");
  });

  it("trainer: only that trainer's clients, and it combines with the status filter", async () => {
    expect(names((await listMembers(ownerA, { trainerId })).rows)).toEqual(["Bala Yearly"]);
    expect((await listMembers(ownerA, { trainerId, status: "expired" })).rows).toEqual([]);
  });
});

describe("members table rows", () => {
  it("carry the plan, end date, last visit and joined date", async () => {
    const r = await browserList(ownerA, { planId: monthly });
    expect(r.rows).toHaveLength(1);
    const row = r.rows[0];
    expect(row).toMatchObject({ name: "Asha Monthly", plan: "Monthly", endDate: addDays(today(), 20) });
    expect(row.lastVisit).toBe(localDate(new Date(dayBounds(today(), TZ).start.getTime() - 2 * 86_400_000 + 7 * 3_600_000), TZ));
    expect(row.joined).toBe(today());
  });
});

describe("member export", () => {
  it("is a CSV of every member in the filtered list, and is audited without the contents", async () => {
    const r = await exportMembers(ownerA, { planId: monthly }, meta);
    const lines = r.csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
    expect(lines[0]).toBe("Member ID,Name,Phone,Email,Plan,Ends,Status,Last visit,Joined,Pending");
    expect(lines[1]).toMatch(/,0\.00$/);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("Asha Monthly");
    expect(r.filename).toMatch(/^gym-a-members-\d{4}-\d{2}-\d{2}\.csv$/);
    const audit = await getOwnerDb().auditLog.findFirstOrThrow({ where: { gymId: w.gymA.id, action: "member.export" } });
    expect(audit.changes).toMatchObject({ rows: 1, planId: monthly });
    expect(JSON.stringify(audit.changes)).not.toContain("Asha");
  });

  it("is refused to staff without the export permission", async () => {
    await expect(exportMembers(deskA, {}, meta)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
