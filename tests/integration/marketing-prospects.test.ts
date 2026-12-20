import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, fromDateString, localDate } from "@/domain/dates";
import { generateGymNotifications } from "@/server/notifications";
import { getUsage } from "@/server/plan/limits";
import { getDashboard } from "@/server/services/dashboard";
import { listMembershipPlans } from "@/server/services/membership-plans";
import { listMembers, memberStatusCounts } from "@/server/services/members/list";
import { createMember } from "@/server/services/members/commands";
import { memberSchema } from "@/lib/validation/members";
import { retentionReport } from "@/server/services/reports";
import { searchMembersForPicker } from "@/server/services/billing/queries";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Trial visitors (prospects) must not count as members anywhere: limits, dashboard, lists, alerts, reports. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);
let w: World;
let owner: TenantContext;
let prospectId = "";
const person = (firstName: string) => memberSchema.parse({ firstName, lastName: "Test", dateOfBirth: "", healthNotes: "", email: "", phone: "", address: "", emergencyContact: { name: "", phone: "", relation: "" } });

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const plan = await db.platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 3 } });
  await db.gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: TZ } });
  await db.gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });

  // Alice: a real member with a monthly membership. Tara: a trial visitor whose trial ends tomorrow.
  const monthly = await db.membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 200000, durationDays: 30 } });
  const trial = await db.membershipPlan.create({ data: { gymId: w.gymA.id, name: "Free trial", type: "TRIAL", priceMinor: 0, durationDays: 3, isActive: false } });
  await db.membership.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, planId: monthly.id, startDate: fromDateString(addDays(today(), -40)), endDate: fromDateString(addDays(today(), 20)), priceMinor: 200000 } });
  prospectId = (await db.member.create({ data: { gymId: w.gymA.id, memberNumber: 2, firstName: "Tara", lastName: "Trial", checkInCode: "TARA000002", prospect: true } })).id;
  await db.membership.create({ data: { gymId: w.gymA.id, memberId: prospectId, planId: trial.id, startDate: fromDateString(addDays(today(), -1)), endDate: fromDateString(addDays(today(), 1)), priceMinor: 0 } });
  await db.gymCounter.create({ data: { gymId: w.gymA.id, key: "member", value: 2 } });
  owner = (await resolveTenant({ id: w.users.ownerA.id, name: w.users.ownerA.name, email: w.users.ownerA.email, isSuperAdmin: false }, "gym-a"))!;
});

afterAll(disconnectAll);

describe("member limit", () => {
  it("doesn't count trial visitors", async () => {
    expect((await getUsage(owner)).members.used).toBe(1);
  });

  it("lets the gym fill its real member places", async () => {
    await createMember(owner, person("Bea"), meta);
    await createMember(owner, person("Cal"), meta);
    await expect(createMember(owner, person("Dee"), meta)).rejects.toThrow(/limit|plan/i);
  });
});

describe("numbers and lists", () => {
  it("dashboard active members leaves out trial visitors", async () => {
    expect((await getDashboard(owner)).activeMembers).toBe(1);
  });

  it("the members list hides them by default", async () => {
    const { rows } = await listMembers(owner, {});
    expect(rows.map((r) => r.id)).not.toContain(prospectId);
  });

  it("the Trial visitors filter shows only them", async () => {
    const { rows } = await listMembers(owner, { status: "trial" });
    expect(rows.map((r) => r.id)).toEqual([prospectId]);
  });

  it("status counts leave them out", async () => {
    const counts = await memberStatusCounts(owner);
    expect(counts.total).toBe(3); // Alice, Bea, Cal
  });

  it("the free-trial plan isn't listed for sale", async () => {
    const plans = await listMembershipPlans(owner, { includeArchived: true });
    expect(plans.map((p) => p.name)).not.toContain("Free trial");
  });

  it("a trial ending raises no 'membership expiring' alert", async () => {
    await getOwnerDb().$transaction((tx) => generateGymNotifications(tx, w.gymA.id));
    const alerts = await getOwnerDb().notification.findMany({ where: { gymId: w.gymA.id, type: "MEMBERSHIP_EXPIRING" } });
    expect(alerts.filter((a) => a.body.includes("Tara"))).toEqual([]);
  });

  it("retention leaves them out", async () => {
    const r = await retentionReport(owner, { from: addDays(today(), -5), to: today() });
    expect(r.series.at(-1)!.activeAtEnd).toBe(1);
  });
});

describe("finding a trial visitor", () => {
  it("the member picker (sell membership) finds them, so they can be sold a membership", async () => {
    const found = await searchMembersForPicker(owner, "M-2");
    expect(found.map((m) => m.id)).toContain(prospectId);
    expect((await searchMembersForPicker(owner, "Tara")).map((m) => m.id)).toContain(prospectId);
  });
});
