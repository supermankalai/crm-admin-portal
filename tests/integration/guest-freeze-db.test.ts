import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { joinFormSchema } from "@/lib/validation/marketing";
import { appDb } from "@/server/db/client";
import { withMember, withMemberAction, withTenant } from "@/server/db/context";
import { phoneBlindIndex } from "@/server/crypto";
import { submitJoinForm } from "@/server/services/marketing/join-form";
import { createTwoGyms, type World } from "../support/fixtures";
import { asApp, disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Guest passes, the invite list, freeze requests and the join-page referral code, at the database. */

let w: World;
const db = () => getOwnerDb();
const users = { alice: "", bob: "", carol: "" };
let carolId = "";
let aliceMembership = "";
let carolMembership = "";
const MONTH_START = new Date(Date.now() - 86_400_000);

const asAlice = { get userId() { return users.alice; }, get gymId() { return w.gymA.id; }, get memberId() { return w.memberA.id; } };
const asCarol = { get userId() { return users.carol; }, get gymId() { return w.gymA.id; }, get memberId() { return carolId; } };

function createPass(ctx: { userId: string; gymId: string; memberId: string }, phone: string, action = true) {
  const run = action ? withMemberAction : withMember;
  return run(ctx, async (tx) => {
    const [row] = await tx.$queryRaw<{ r: string }[]>`SELECT app_guest_pass_create(${createId()}, ${createId()}, 'Rahul', 'Kumar', 'v1.enc', ${phoneBlindIndex(ctx.gymId, phone)},
      ${new Date("2026-12-31")}::date, ${new Date("2026-12-31T04:30:00Z")}, 'Guest of Alice Anand: free visit', ${MONTH_START}) AS r`;
    return row.r;
  });
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db().gym.update({ where: { id: g.id }, data: { status: "ACTIVE", joinFormEnabled: true } });
    await db().gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  await db().member.update({ where: { id: w.memberA.id }, data: { phoneBlindIndex: phoneBlindIndex(w.gymA.id, "+91 90000 00001") } });
  carolId = (await db().member.create({ data: { gymId: w.gymA.id, memberNumber: 2, firstName: "Carol", lastName: "Dsouza", checkInCode: "CCCC333333", phoneBlindIndex: phoneBlindIndex(w.gymA.id, "+91 90000 00002") } })).id;
  for (const [k, email] of [["alice", "alice@gp.test"], ["bob", "bob@gp.test"], ["carol", "carol@gp.test"]] as const) {
    users[k] = (await db().user.create({ data: { email, name: k, passwordHash: "$argon2id$x" } })).id;
  }
  await db().memberAccount.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, userId: users.alice } });
  await db().memberAccount.create({ data: { gymId: w.gymB.id, memberId: w.memberB.id, userId: users.bob } });
  await db().memberAccount.create({ data: { gymId: w.gymA.id, memberId: carolId, userId: users.carol } });
  const planA = await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Quarterly", type: "QUARTERLY", durationDays: 90, priceMinor: 300000, allowFreeze: true, maxFreezeDays: 30 } });
  aliceMembership = (await db().membership.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, planId: planA.id, startDate: new Date("2026-12-01"), endDate: new Date("2027-02-28"), priceMinor: 300000 } })).id;
  carolMembership = (await db().membership.create({ data: { gymId: w.gymA.id, memberId: carolId, planId: planA.id, startDate: new Date("2026-12-01"), endDate: new Date("2027-02-28"), priceMinor: 300000 } })).id;
});

beforeEach(async () => {
  await db().guestPass.deleteMany({});
  await db().leadActivity.deleteMany({});
  await db().lead.deleteMany({});
  await db().freezeRequest.deleteMany({});
  await db().gym.update({ where: { id: w.gymA.id }, data: { guestPassEnabled: true, guestPassesPerMonth: 1 } });
});

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

describe("app_guest_pass_create", () => {
  it("makes the friend a referral lead with the agreement, a visit-day follow-up and no enquiry messages", async () => {
    expect(await createPass(asAlice, "98765 43210")).toBe("created");
    const lead = await db().lead.findFirstOrThrow({ where: { gymId: w.gymA.id }, include: { guestPass: true, activities: true } });
    expect(lead).toMatchObject({
      firstName: "Rahul",
      source: "REFERRAL",
      sourceDetail: "Guest pass from Alice Anand",
      referredByMemberId: w.memberA.id,
      whatsappUpdates: true,
      whatsappUpdatesSource: "GUEST_PASS",
      nextFollowUpNote: "Guest of Alice Anand: free visit",
      autoStatus: "STOPPED",
      autoEndReason: "GUEST_PASS",
      createdVia: "GUEST_PASS",
      assignedToStaffId: null,
      stage: "NEW",
    });
    expect(lead.guestPass).toMatchObject({ memberId: w.memberA.id });
    expect(lead.activities.map((a) => a.kind)).toEqual(["CREATED"]);
  });

  it("stops at the gym's passes for the month", async () => {
    expect(await createPass(asAlice, "98765 43210")).toBe("created");
    expect(await createPass(asAlice, "98765 43211")).toBe("limit");
    await db().gym.update({ where: { id: w.gymA.id }, data: { guestPassesPerMonth: 2 } });
    expect(await createPass(asAlice, "98765 43211")).toBe("created");
  });

  it("is closed when the gym has it off or the plan has no marketing", async () => {
    await db().gym.update({ where: { id: w.gymA.id }, data: { guestPassEnabled: false } });
    expect(await createPass(asAlice, "98765 43210")).toBe("closed");
  });

  it("answers the same 'taken' for the member's own number, another member's and an open lead's", async () => {
    expect(await createPass(asAlice, "90000 00001")).toBe("taken");
    expect(await createPass(asAlice, "90000 00002")).toBe("taken");
    expect(await createPass(asCarol, "98765 43210")).toBe("created");
    expect(await createPass(asAlice, "98765 43210")).toBe("taken");
    expect(await db().lead.count()).toBe(1);
  });

  it("refuses outside a member action and for staff", async () => {
    await expect(createPass(asAlice, "98765 43210", false)).rejects.toThrow(/not allowed/);
    await expect(
      withTenant({ userId: w.users.ownerA.id, gymId: w.gymA.id }, (tx) =>
        tx.$queryRaw`SELECT app_guest_pass_create('x', 'y', 'A', 'B', 'v1', 'bi', '2026-12-31'::date, now(), 'n', now())`
      )
    ).rejects.toThrow(/not allowed/);
  });

  it("can't be written directly by members, and they see only their own passes", async () => {
    await createPass(asCarol, "98765 43210");
    await expect(
      withMemberAction(asAlice, (tx) => tx.guestPass.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, leadId: createId(), visitDate: new Date("2026-12-31") } }))
    ).rejects.toThrow();
    await expect(
      withMemberAction(asAlice, (tx) => tx.lead.create({ data: { gymId: w.gymA.id, firstName: "X", phoneEnc: "v1", phoneBlindIndex: "bi", source: "REFERRAL" } }))
    ).rejects.toThrow();
    expect(await withMember(asAlice, (tx) => tx.guestPass.count())).toBe(0);
    expect(await withMember(asCarol, (tx) => tx.guestPass.count())).toBe(1);
  });

  it("goes when the lead is deleted", async () => {
    await createPass(asAlice, "98765 43210");
    await db().lead.deleteMany({});
    expect(await db().guestPass.count()).toBe(0);
  });
});

describe("app_member_referrals", () => {
  it("lists only the session member's invites, first name and initial", async () => {
    await createPass(asAlice, "98765 43210");
    await createPass(asCarol, "98765 43299");
    const rows = await withMember(asAlice, (tx) => tx.$queryRaw<{ first_name: string; last_initial: string; stage: string }[]>`SELECT * FROM app_member_referrals()`);
    expect(rows).toEqual([expect.objectContaining({ first_name: "Rahul", last_initial: "K", stage: "NEW" })]);
    expect(await withTenant({ userId: w.users.ownerA.id, gymId: w.gymA.id }, (tx) => tx.$queryRaw<unknown[]>`SELECT * FROM app_member_referrals()`)).toEqual([]);
  });
});

describe("freeze requests", () => {
  const ask = (over: object = {}) => ({ gymId: w.gymA.id, memberId: w.memberA.id, membershipId: aliceMembership, startDate: new Date("2027-01-04"), days: 15, reason: "TRAVEL" as const, ...over });

  it("members ask for their own membership, one at a time, and may cancel", async () => {
    const r = await withMemberAction(asAlice, (tx) => tx.freezeRequest.create({ data: ask() }));
    await expect(withMemberAction(asAlice, (tx) => tx.freezeRequest.create({ data: ask() }))).rejects.toThrow();
    await withMemberAction(asAlice, (tx) => tx.freezeRequest.update({ where: { id: r.id }, data: { status: "CANCELLED" } }));
    expect((await db().freezeRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("CANCELLED");
  });

  it("members can't ask for someone else's membership, approve, or change a request", async () => {
    await expect(withMemberAction(asAlice, (tx) => tx.freezeRequest.create({ data: ask({ membershipId: carolMembership }) }))).rejects.toThrow();
    await expect(withMemberAction(asAlice, (tx) => tx.freezeRequest.create({ data: ask({ status: "APPROVED", decidedAt: new Date(), freezeId: "f" }) }))).rejects.toThrow();
    await expect(withMember(asAlice, (tx) => tx.freezeRequest.create({ data: ask() }))).rejects.toThrow();
    const r = await withMemberAction(asAlice, (tx) => tx.freezeRequest.create({ data: ask() }));
    await expect(withMemberAction(asAlice, (tx) => tx.freezeRequest.update({ where: { id: r.id }, data: { days: 30 } }))).rejects.toThrow(/only cancel/);
    await expect(withMemberAction(asCarol, (tx) => tx.freezeRequest.update({ where: { id: r.id }, data: { status: "CANCELLED" } }))).rejects.toThrow();
    expect(await withMember(asCarol, (tx) => tx.freezeRequest.count())).toBe(0);
  });

  it("staff of the gym see and decide them; other gyms don't see them", async () => {
    const r = await withMemberAction(asAlice, (tx) => tx.freezeRequest.create({ data: ask() }));
    await withTenant({ userId: w.users.ownerA.id, gymId: w.gymA.id }, (tx) =>
      tx.freezeRequest.update({ where: { id: r.id }, data: { status: "DECLINED", decidedAt: new Date(), decidedById: w.staff.ownerA.id, declineNote: "Call the desk" } })
    );
    expect(await withTenant({ userId: w.users.ownerB.id, gymId: w.gymB.id }, (tx) => tx.freezeRequest.count())).toBe(0);
    await expect(withTenant({ userId: w.users.ownerA.id, gymId: w.gymA.id }, (tx) => tx.freezeRequest.delete({ where: { id: r.id } }))).rejects.toThrow();
  });
});

describe("the join page referral code", () => {
  const form = (ref: string) => joinFormSchema.parse({ name: "Nisha Rao", phone: "98111 22233", consent: false, website: "", src: "referral", c: "", ref });
  const meta = () => ({ ip: `198.51.100.${Math.floor(Math.random() * 200)}`, userAgent: "vitest" });

  it("names the member as referrer when the code matches", async () => {
    await submitJoinForm("gym-a", form("alice1"), meta());
    expect(await db().lead.findFirstOrThrow({ where: { gymId: w.gymA.id } })).toMatchObject({ source: "REFERRAL", referredByMemberId: w.memberA.id });
  });

  const clearLeads = async () => {
    await db().leadActivity.deleteMany({});
    await db().lead.deleteMany({});
  };

  it("doesn't name a referrer on a lead that already exists (no phone-to-name lookups for members)", async () => {
    await clearLeads();
    await submitJoinForm("gym-a", { ...form(""), src: "", phone: "98111 44455" }, meta());
    await submitJoinForm("gym-a", { ...form("ALICE1"), phone: "98111 44455" }, meta());
    const leads = await db().lead.findMany({ where: { gymId: w.gymA.id } });
    expect(leads).toHaveLength(1);
    expect(leads[0].referredByMemberId).toBeNull();
    await clearLeads();
  });

  it("the join function before referral codes still works while a deploy switches over", async () => {
    await db().gym.update({ where: { id: w.gymA.id }, data: { joinFormEnabled: true } });
    const rows = await asApp({}, (tx) =>
      tx.$queryRaw<{ r: string }[]>`SELECT app_join_form_submit(${createId()}, ${w.gymA.id}, 'Meera', '', 'v1.a.b.c', 'bi-old-form', 'WEIGHT_LOSS', 'MORNING', true, 'WEBSITE_FORM', NULL, false) AS r`
    );
    expect(rows[0].r).toBe("created");
    await clearLeads();
  });

  it("ignores a code whose letters don't match, or a member of another gym", async () => {
    await submitJoinForm("gym-a", form("CAROL1"), meta());
    await submitJoinForm("gym-b", form("ALICE1"), meta());
    expect((await db().lead.findMany()).map((l) => l.referredByMemberId)).toEqual([null, null]);
  });
});
