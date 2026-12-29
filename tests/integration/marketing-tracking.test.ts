import { TZDate } from "@date-fns/tz";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as cdataRoute from "@/app/iclock/cdata/route";
import { addDays, fromDateString, localDate } from "@/domain/dates";
import { leadInputSchema } from "@/lib/validation/marketing";
import { memberSchema } from "@/lib/validation/members";
import { PlanLimitError } from "@/server/errors";
import { getUsage } from "@/server/plan/limits";
import { voidInvoice } from "@/server/services/billing/payments";
import { sellMembership } from "@/server/services/billing/sell";
import { saveDevice } from "@/server/services/biometric/devices";
import { checkInMember } from "@/server/services/checkin";
import { createLead, markLost } from "@/server/services/marketing/leads";
import { bookTrial } from "@/server/services/marketing/trial";
import { createMember } from "@/server/services/members/commands";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Automatic tracking: a trial visit (desk or fingerprint) and a sale move the lead without anyone touching it. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
const SERIAL = "CQZ7224460999";
const today = () => localDate(new Date(), TZ);
let w: World;
let owner: TenantContext;
let desk: TenantContext;
let locationId = "";
let monthlyId = "";
const u = (x: { id: string; name: string; email: string }) => ({ ...x, isSuperAdmin: false });
const db = () => getOwnerDb();

async function trialLead(phone: string, firstName: string) {
  const { leadId } = await createLead(desk, leadInputSchema.parse({ firstName, lastName: "T", phone, source: "INSTAGRAM" }), meta);
  const { memberId } = await bookTrial(desk, { leadId, startDate: today(), managerOverride: false }, meta);
  return { leadId, memberId };
}
const activities = (leadId: string, kind: string) => db().leadActivity.findMany({ where: { leadId, kind: kind as never } });
const sale = (memberId: string) => ({ memberId, planId: monthlyId, startDate: today(), payNow: "none" as const, amount: "", method: "CASH" as const, reference: null, amountMinor: null });

function local(d: Date) {
  const t = new TZDate(d.getTime(), TZ);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}`;
}
const req = (path: string, init: { method?: string; body?: string } = {}) =>
  new NextRequest(`http://localhost${path}`, { method: init.method ?? "GET", body: init.body, headers: { "x-forwarded-for": "203.0.113.9" } });

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  await db().platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 100 } });
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: TZ } });
  await db().gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  await db().gymCounter.createMany({ data: [{ gymId: w.gymA.id, key: "member", value: 1 }, { gymId: w.gymA.id, key: "invoice", value: 0 }] });
  locationId = (await db().location.create({ data: { gymId: w.gymA.id, name: "Main" } })).id;
  monthlyId = (await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 200000, durationDays: 30 } })).id;
  await db().membership.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, planId: monthlyId, startDate: fromDateString(addDays(today(), -5)), endDate: fromDateString(addDays(today(), 25)), priceMinor: 200000 } });
  owner = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  desk = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  await saveDevice(owner, { name: "Door", serialNumber: SERIAL, locationId, allowedIp: null, removeExpired: false, removeGraceDays: 0, blockGroup: null, allowGroup: 1 }, meta);
  await db().accessDevice.updateMany({ data: { createdAt: new Date(Date.now() - 2 * 86_400_000) } });
});

afterAll(disconnectAll);

let deskLead = { leadId: "", memberId: "" };
let punchLead = { leadId: "", memberId: "" };

describe("trial visits", () => {
  it("a desk QR check-in marks the trial as visited", async () => {
    deskLead = await trialLead("95000 00001", "Desk");
    await checkInMember(desk, { memberId: deskLead.memberId, locationId, method: "QR" }, meta);
    const lead = await db().lead.findUniqueOrThrow({ where: { id: deskLead.leadId } });
    expect(lead.stage).toBe("TRIAL_VISITED");
    expect(lead.trialVisitedAt).not.toBeNull();
    const visits = await activities(deskLead.leadId, "TRIAL_VISIT");
    expect(visits).toHaveLength(1);
    expect(visits[0]).toMatchObject({ automatic: true, staffId: null });
    expect(visits[0].body).toContain("QR code");
  });

  it("a second scan within two minutes adds nothing", async () => {
    await checkInMember(desk, { memberId: deskLead.memberId, locationId, method: "QR" }, meta);
    expect(await activities(deskLead.leadId, "TRIAL_VISIT")).toHaveLength(1);
  });

  it("a fingerprint punch (device context) marks the trial as visited", async () => {
    punchLead = await trialLead("95000 00002", "Punch");
    const { memberNumber } = await db().member.findUniqueOrThrow({ where: { id: punchLead.memberId } });
    await cdataRoute.GET(req(`/iclock/cdata?SN=${SERIAL}&options=all&pushver=2.4.1`));
    const r = await cdataRoute.POST(req(`/iclock/cdata?SN=${SERIAL}&table=ATTLOG&Stamp=2001`, { method: "POST", body: `${memberNumber}\t${local(new Date(Date.now() - 60_000))}\t0\t1\t0` }));
    expect(await r.text()).toBe("OK");
    expect((await db().devicePunch.findFirstOrThrow({ where: { pin: String(memberNumber) } })).outcome).toBe("CHECKED_IN");
    expect((await db().lead.findUniqueOrThrow({ where: { id: punchLead.leadId } })).stage).toBe("TRIAL_VISITED");
    const visits = await activities(punchLead.leadId, "TRIAL_VISIT");
    expect(visits).toHaveLength(1);
    expect(visits[0].body).toContain("fingerprint");
  });

  it("a member with no lead checks in as before", async () => {
    const r = await checkInMember(desk, { memberId: w.memberA.id, locationId, method: "MEMBER_ID" }, meta);
    expect(r.result).toBe("ALLOWED");
    expect(await db().lead.count({ where: { memberId: w.memberA.id } })).toBe(0);
  });
});

describe("joining", () => {
  let invoiceId = "";

  it("selling a membership marks the lead Joined with the amount", async () => {
    const before = (await getUsage(owner)).members.used;
    const r = await sellMembership(desk, sale(deskLead.memberId), meta);
    invoiceId = r.invoiceId;
    const lead = await db().lead.findUniqueOrThrow({ where: { id: deskLead.leadId } });
    expect(lead).toMatchObject({ stage: "JOINED", joinedInvoiceId: r.invoiceId, joinedAmountMinor: r.totalMinor, stageBeforeJoin: "TRIAL_VISITED", nextFollowUpAt: null });
    expect((await db().member.findUniqueOrThrow({ where: { id: deskLead.memberId } })).prospect).toBe(false);
    expect((await getUsage(owner)).members.used).toBe(before + 1);
    expect((await activities(deskLead.leadId, "JOINED"))[0]).toMatchObject({ automatic: true });
    // The free trial ends when the paid membership starts.
    const trial = await db().membership.findUniqueOrThrow({ where: { id: lead.trialMembershipId! } });
    expect(trial.status === "CANCELLED" || trial.endDate < fromDateString(today())).toBe(true);
  });

  it("voiding the joining invoice undoes it", async () => {
    await voidInvoice(owner, invoiceId, "Entered by mistake", meta);
    const lead = await db().lead.findUniqueOrThrow({ where: { id: deskLead.leadId } });
    expect(lead).toMatchObject({ stage: "TRIAL_VISITED", joinedAmountMinor: null, joinedInvoiceId: null, joinedAt: null });
    expect((await db().member.findUniqueOrThrow({ where: { id: deskLead.memberId } })).prospect).toBe(true);
    expect(await activities(deskLead.leadId, "JOIN_REVERSED")).toHaveLength(1);
  });

  it("at the member limit, selling to a trial visitor is refused and nothing is written", async () => {
    const used = (await getUsage(owner)).members.used;
    await db().platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: used } });
    const deskNow = (await resolveTenant(u(w.users.deskA), "gym-a"))!; // limits are read when the request starts
    const memberships = await db().membership.count();
    const invoices = await db().invoice.count();
    await expect(sellMembership(deskNow, sale(punchLead.memberId), meta)).rejects.toThrow(PlanLimitError);
    expect(await db().membership.count()).toBe(memberships);
    expect(await db().invoice.count()).toBe(invoices);
    expect((await db().lead.findUniqueOrThrow({ where: { id: punchLead.leadId } })).stage).toBe("TRIAL_VISITED");
    await db().platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 100 } });
  });

  it("a member added with a lead's phone is linked, and the sale marks the lead Joined", async () => {
    const { leadId } = await createLead(desk, leadInputSchema.parse({ firstName: "Walk", lastName: "In", phone: "95000 00003", source: "WALK_IN" }), meta);
    const person = memberSchema.parse({ firstName: "Walk", lastName: "In", dateOfBirth: "", healthNotes: "", email: "", phone: "+91 95000 00003", address: "", emergencyContact: { name: "", phone: "", relation: "" } });
    const { id } = await createMember(owner, person, meta);
    expect((await db().lead.findUniqueOrThrow({ where: { id: leadId } })).memberId).toBe(id);
    expect(await activities(leadId, "MATCHED_MEMBER")).toHaveLength(1);
    await sellMembership(desk, sale(id), meta);
    expect((await db().lead.findUniqueOrThrow({ where: { id: leadId } })).stage).toBe("JOINED");
  });

  it("joining stops the automatic WhatsApp reminders", async () => {
    const { leadId } = await createLead(desk, leadInputSchema.parse({ firstName: "Auto", lastName: "Join", phone: "95000 00004", source: "WALK_IN", whatsappAgreed: true }), meta);
    await db().lead.update({ where: { id: leadId }, data: { autoStatus: "RUNNING", autoStartedAt: new Date() } });
    const person = memberSchema.parse({ firstName: "Auto", lastName: "Join", dateOfBirth: "", healthNotes: "", email: "", phone: "+91 95000 00004", address: "", emergencyContact: { name: "", phone: "", relation: "" } });
    const { id } = await createMember(owner, person, meta);
    await sellMembership(desk, sale(id), meta);
    expect(await db().lead.findUniqueOrThrow({ where: { id: leadId } })).toMatchObject({ stage: "JOINED", autoStatus: "STOPPED", autoEndReason: "JOINED" });
  });

  it("a lost lead stays lost when its member checks in", async () => {
    await markLost(desk, { leadId: punchLead.leadId, reason: "PRICE", note: null }, meta);
    await db().checkIn.deleteMany({ where: { memberId: punchLead.memberId } });
    await checkInMember(desk, { memberId: punchLead.memberId, locationId, method: "NAME_SEARCH" }, meta);
    expect((await db().lead.findUniqueOrThrow({ where: { id: punchLead.leadId } })).stage).toBe("LOST");
    expect(await activities(punchLead.leadId, "TRIAL_VISIT")).toHaveLength(1);
  });
});
