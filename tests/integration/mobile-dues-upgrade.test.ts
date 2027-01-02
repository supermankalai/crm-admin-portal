import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createMemberResponseSchema,
  sellResponseSchema,
  staffDuesResponseSchema,
  staffExtendOptionsSchema,
  staffExtendResponseSchema,
  staffMemberProfileSchema,
  staffPlansResponseSchema,
  staffTransferOptionsSchema,
  staffTransferResponseSchema,
  staffUpgradeOptionsSchema,
  staffUpgradeResponseSchema,
} from "@fitcrm/shared/api/schemas";
import * as loginRoute from "@/app/api/mobile/v1/auth/login/route";
import * as selectGymRoute from "@/app/api/mobile/v1/auth/select-gym/route";
import * as duesRoute from "@/app/api/mobile/v1/staff/dues/route";
import * as memberRoute from "@/app/api/mobile/v1/staff/members/[memberId]/route";
import * as membersRoute from "@/app/api/mobile/v1/staff/members/route";
import * as sellRoute from "@/app/api/mobile/v1/staff/memberships/sell/route";
import * as transferRoute from "@/app/api/mobile/v1/staff/memberships/transfer/route";
import * as extendRoute from "@/app/api/mobile/v1/staff/memberships/extend/route";
import * as extendOptionsRoute from "@/app/api/mobile/v1/staff/memberships/[membershipId]/extend/route";
import * as transferOptionsRoute from "@/app/api/mobile/v1/staff/memberships/[membershipId]/transfer/route";
import * as upgradeRoute from "@/app/api/mobile/v1/staff/memberships/upgrade/route";
import * as upgradeOptionsRoute from "@/app/api/mobile/v1/staff/memberships/[membershipId]/upgrade/route";
import * as plansRoute from "@/app/api/mobile/v1/staff/plans/route";
import { addDays, fromDateString, localDate } from "@/domain/dates";
import { hashPassword } from "@/server/auth/password";
import { appDb } from "@/server/db/client";
import { createTwoGyms, type World } from "../support/fixtures";
import { callApi, device } from "../support/mobile-api";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** The staff app's Pending payments, discount on a sale, Upgrade and Transfer: same rules as the web. */

const PASSWORD = "Dues-Upgrade-2026";
const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);
const db = () => getOwnerDb();
let w: World;
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};

async function token(email: string) {
  const login = await callApi<{ accessToken: string }>(loginRoute.POST, { body: { identifier: email, password: PASSWORD, device: device() } });
  const scoped = await callApi<{ accessToken: string }>(selectGymRoute.POST, { token: login.body.accessToken, body: { gymSlug: "gym-a" } });
  if (scoped.status !== 200) throw new Error(`select-gym ${scoped.status} ${JSON.stringify(scoped.body)}`);
  return scoped.body.accessToken;
}

const NO_PAY = { payNow: "none", amount: "", method: "CASH", reference: "" } as const;
const FULL = { payNow: "full", amount: "", method: "CASH", reference: "" } as const;

async function newMember(firstName: string, phone: string) {
  const r = await callApi(membersRoute.POST, {
    token: tokens.owner,
    body: { firstName, lastName: "Test", dateOfBirth: "", healthNotes: "", email: "", phone, address: "", emergencyContact: { name: "", phone: "", relation: "" } },
  });
  if (r.status !== 201) throw new Error(`member ${r.status} ${JSON.stringify(r.body)}`);
  return createMemberResponseSchema.parse(r.body).memberId;
}

async function sell(tok: string, body: Record<string, unknown>) {
  return callApi(sellRoute.POST, { token: tok, body: { startDate: today(), discount: "", discountReason: "", ...body } });
}

async function profile(tok: string, memberId: string) {
  const r = await callApi(memberRoute.GET, { token: tok, params: { memberId } });
  expect(r.status).toBe(200);
  return staffMemberProfileSchema.parse(r.body);
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 100 } });
  await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: TZ } });
  await db().gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  await db().gymCounter.createMany({ data: [{ gymId: w.gymA.id, key: "member", value: 1 }, { gymId: w.gymA.id, key: "invoice", value: 0 }] });
  await db().user.updateMany({ data: { passwordHash: await hashPassword(PASSWORD) } });
  ids.monthly = (
    await db().membershipPlan.create({
      data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 250000, durationDays: 30, maxDiscountPct: 10, allowTransfer: true, transferFeeMinor: 50000, transferMinDaysLeft: 5 },
    })
  ).id;
  ids.quarterly = (await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Quarterly", type: "QUARTERLY", priceMinor: 550000, durationDays: 90 } })).id;
  tokens.owner = await token(w.users.ownerA.email);
  tokens.desk = await token(w.users.deskA.email);
  ids.divya = await newMember("Divya", "+91 98400 12345");
  ids.karthik = await newMember("Karthik", "+91 98400 54321");
  ids.neha = await newMember("Neha", "+91 98400 11111");
}, 60_000);

afterAll(async () => {
  await appDb.$disconnect();
  await disconnectAll();
});

describe("pending payments on the phone", () => {
  it("lists who owes money, overdue first, with a WhatsApp reminder link; Overdue filters", async () => {
    const sold = await sell(tokens.owner, { memberId: ids.karthik, planId: ids.quarterly, payNow: "partial", amount: "2500", method: "CASH", reference: "" });
    expect(sold.status).toBe(201);
    const sale = sellResponseSchema.parse(sold.body);
    // Make it overdue: due yesterday.
    await db().invoice.update({ where: { id: sale.invoiceId }, data: { dueDate: fromDateString(addDays(today(), -1)) } });
    // A second, not yet due: Divya's Monthly, paid later.
    const later = await sell(tokens.owner, { memberId: ids.divya, planId: ids.monthly, ...NO_PAY });
    expect(later.status).toBe(201);

    const all = staffDuesResponseSchema.parse((await callApi(duesRoute.GET, { token: tokens.desk })).body);
    expect(all.counts).toEqual({ all: 2, overdue: 1, soon: 1 });
    expect(all.rows.map((r) => r.name)).toEqual(["Karthik Test", "Divya Test"]);
    const k = all.rows[0];
    expect(k).toMatchObject({ overdue: true, paidMinor: 250000, pendingMinor: sale.totalMinor - 250000, due: { text: "1 day overdue", tone: "bad" } });
    expect(k.reminderUrl).toMatch(/^https:\/\/wa\.me\/91984005432\d\?text=Hi%20Karthik/);
    expect(k.invoices).toEqual([expect.objectContaining({ id: sale.invoiceId, pendingMinor: sale.totalMinor - 250000, overdue: true })]);
    expect(all.totals.pendingMinor).toBe(all.rows.reduce((s, r) => s + r.pendingMinor, 0));
    expect(all.canRecord).toBe(true);

    const overdue = staffDuesResponseSchema.parse((await callApi(duesRoute.GET, { token: tokens.desk, query: { view: "overdue" } })).body);
    expect(overdue.rows.map((r) => r.name)).toEqual(["Karthik Test"]);

    // Divya pays, so her membership can change later.
    const d = all.rows[1].invoices[0];
    await db().invoice.update({ where: { id: d.id }, data: { amountPaidMinor: d.totalMinor, status: "PAID" } });
  });
});

describe("discount when selling on the phone", () => {
  it("shows each plan's limit; the front desk can't go above it, the owner can", async () => {
    const desk = staffPlansResponseSchema.parse((await callApi(plansRoute.GET, { token: tokens.desk })).body);
    expect(desk.canExceedDiscount).toBe(false);
    expect(desk.plans.find((p) => p.name === "Monthly")?.maxDiscountPct).toBe(10);
    expect(staffPlansResponseSchema.parse((await callApi(plansRoute.GET, { token: tokens.owner })).body).canExceedDiscount).toBe(true);

    const deskTry = await sell(tokens.desk, { memberId: ids.neha, planId: ids.monthly, ...FULL, discount: "300" });
    expect(deskTry.status).toBe(422);
    expect(deskTry.body.error?.fieldErrors?.discount?.[0]).toMatch(/up to 10% \(₹250\)/);

    const owner = await sell(tokens.owner, { memberId: ids.neha, planId: ids.monthly, ...FULL, discount: "300", discountReason: "Came back" });
    expect(owner.status).toBe(201);
    const invoice = await db().invoice.findUniqueOrThrow({ where: { id: sellResponseSchema.parse(owner.body).invoiceId } });
    expect(invoice.subtotalMinor).toBe(250000 - 30000);
  });
});

describe("upgrade on the phone", () => {
  it("the member page offers it; the options list plans and ways; upgrading ends the old plan as Upgraded", async () => {
    const before = await profile(tokens.desk, ids.divya);
    const monthly = before.memberships.find((m) => m.state === "active")!;
    expect(monthly).toMatchObject({ planName: "Monthly", canUpgrade: true, canTransfer: false, endReason: null });
    expect((await profile(tokens.owner, ids.divya)).memberships[0].canTransfer).toBe(true);

    const optsDesk = staffUpgradeOptionsSchema.parse((await callApi(upgradeOptionsRoute.GET, { token: tokens.desk, params: { membershipId: monthly.id } })).body);
    expect(optsDesk.blocked).toBeNull();
    expect(optsDesk.ways.map((x) => x.way)).toEqual(["UNUSED_DAYS", "FROM_START"]);
    const q = optsDesk.plans.find((p) => p.name === "Quarterly")!;
    expect(q.ways.map((x) => x.way)).toEqual(["UNUSED_DAYS", "FROM_START"]);
    expect(q.ways[0]).toMatchObject({ creditMinor: 250000, startDate: today(), problem: null });

    const up = await callApi(upgradeRoute.POST, { token: tokens.desk, body: { membershipId: monthly.id, planId: ids.quarterly, credit: "UNUSED_DAYS", ...FULL } });
    expect(up.status).toBe(201);
    expect(staffUpgradeResponseSchema.parse(up.body)).toMatchObject({ creditMinor: 250000, startDate: today() });

    const after = await profile(tokens.desk, ids.divya);
    expect(after.memberships.find((m) => m.id === monthly.id)?.endReason).toBe("UPGRADED");
    expect(after.memberships.find((m) => m.planName === "Quarterly")).toMatchObject({ state: "active", endReason: null });
  });
});

describe("transfer on the phone", () => {
  it("owners only; moves the days to a new person with the fee; the old plan shows Transferred", async () => {
    const neha = (await profile(tokens.owner, ids.neha)).memberships.find((m) => m.state === "active")!;
    expect(neha.canTransfer).toBe(true);

    expect((await callApi(transferOptionsRoute.GET, { token: tokens.desk, params: { membershipId: neha.id } })).status).toBe(403);
    const opts = staffTransferOptionsSchema.parse((await callApi(transferOptionsRoute.GET, { token: tokens.owner, params: { membershipId: neha.id } })).body);
    expect(opts).toMatchObject({ blocked: null, rules: { feeMinor: 50000, minDaysLeft: 5, maxTransfers: 1, transfersSoFar: 0 }, current: { planName: "Monthly", daysLeft: 30 } });

    const body = { membershipId: neha.id, to: { kind: "new", firstName: "Ravi", lastName: "Kumar", phone: "+91 98888 22222" }, feePaidBy: "giver", ...FULL, agreed: true };
    expect((await callApi(transferRoute.POST, { token: tokens.desk, body })).status).toBe(403);
    const moved = await callApi(transferRoute.POST, { token: tokens.owner, body });
    expect(moved.status).toBe(201);
    const r = staffTransferResponseSchema.parse(moved.body);
    expect(r).toMatchObject({ receiverName: "Ravi Kumar", daysLeft: 30, fee: { paidMinor: r.fee?.totalMinor } });
    expect(r.fee?.totalMinor).toBeGreaterThanOrEqual(50000);

    expect((await profile(tokens.owner, ids.neha)).memberships.find((m) => m.id === neha.id)?.endReason).toBe("TRANSFERRED");
  });
});

describe("offers and extending on the phone", () => {
  it("lists a plan's offers for a new member, sells with one, and extends from the member page", async () => {
    const join = await db().planOffer.create({ data: { gymId: w.gymA.id, planId: ids.monthly, name: "Join bonus", extraCount: 15, extraUnit: "DAYS", audiences: ["NEW_MEMBERS"] } });
    const ext = await db().planOffer.create({ data: { gymId: w.gymA.id, planId: ids.monthly, name: "Extend a week", extraCount: 1, extraUnit: "WEEKS", extraPriceMinor: 20000, audiences: ["EXTENDING"] } });
    const fresh = await newMember("Priya", "+91 98400 77777");

    const plans = staffPlansResponseSchema.parse((await callApi(plansRoute.GET, { token: tokens.desk, query: { memberId: fresh } })).body);
    expect(plans.audience).toBe("NEW_MEMBERS");
    expect(plans.offers.map((o) => o.id)).toEqual([join.id]);
    expect(plans.plans.find((p) => p.id === ids.monthly)).toMatchObject({ allowCustomExtend: true, extendMinMonthMinor: 0 });
    expect(staffPlansResponseSchema.parse((await callApi(plansRoute.GET, { token: tokens.desk, query: { memberId: ids.karthik } })).body).audience).toBe("RENEWALS");

    const sold = await sell(tokens.desk, { memberId: fresh, planId: ids.monthly, ...FULL, offer: join.id });
    expect(sold.status).toBe(201);
    const sale = sellResponseSchema.parse(sold.body);
    expect(sale.bonusDays).toBe(15);
    expect(sale.endDate).toBe(addDays(today(), 44));

    const m = (await profile(tokens.desk, fresh)).memberships.find((x) => x.id === sale.membershipId)!;
    expect(m).toMatchObject({ bonusDays: 15, canExtend: true });

    const opts = staffExtendOptionsSchema.parse((await callApi(extendOptionsRoute.GET, { token: tokens.desk, params: { membershipId: sale.membershipId } })).body);
    expect(opts.blocked).toBeNull();
    expect(opts.offers.map((o) => o.id)).toEqual([ext.id]);

    const done = await callApi(extendRoute.POST, { token: tokens.desk, body: { membershipId: sale.membershipId, offer: ext.id, ...FULL } });
    expect(done.status).toBe(201);
    const r = staffExtendResponseSchema.parse(done.body);
    // ₹200 + 18% tax.
    expect(r).toMatchObject({ days: 7, endDate: addDays(today(), 51), totalMinor: 23600, paidMinor: 23600 });
  });
});
