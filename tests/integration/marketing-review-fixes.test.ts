import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, fromDateString, localDate } from "@/domain/dates";
import { joinFormSchema, leadInputSchema } from "@/lib/validation/marketing";
import { memberSchema } from "@/lib/validation/members";
import { encryptField, phoneBlindIndex } from "@/server/crypto";
import { ValidationError } from "@/server/errors";
import { voidInvoice } from "@/server/services/billing/payments";
import { sellMembership } from "@/server/services/billing/sell";
import { completeDeletionRequest } from "@/server/services/deletion-requests";
import { submitJoinForm } from "@/server/services/marketing/join-form";
import { createLead } from "@/server/services/marketing/leads";
import { getLead } from "@/server/services/marketing/queries";
import { bookTrial } from "@/server/services/marketing/trial";
import { createMember } from "@/server/services/members/commands";
import { previewMemberImport } from "@/server/services/members/import";
import { markNotificationRead } from "@/server/services/notifications";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Findings from the final review: member numbers and lead credit in everyday desk flows. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
const today = () => localDate(new Date(), TZ);
let w: World;
let owner: TenantContext;
let desk: TenantContext;
let monthlyId = "";
const db = () => getOwnerDb();
const u = (x: { id: string; name: string; email: string }) => ({ ...x, isSuperAdmin: false });
const lead = (phone: string, firstName = "Lee") => createLead(desk, leadInputSchema.parse({ firstName, lastName: "L", phone, source: "INSTAGRAM" }), meta);
const person = (firstName: string, phone: string) =>
  memberSchema.parse({ firstName, lastName: "M", dateOfBirth: "", healthNotes: "", email: "", phone, address: "", emergencyContact: { name: "", phone: "", relation: "" } });
const sale = (memberId: string, startDate = today()) => ({ memberId, planId: monthlyId, startDate, payNow: "none" as const, amount: "", method: "CASH" as const, reference: null, amountMinor: null });
const withPhone = (id: string, phone: string) => db().member.update({ where: { id }, data: { phoneEnc: encryptField(phone, { gymId: w.gymA.id, model: "Member", field: "phone", recordId: id }), phoneBlindIndex: phoneBlindIndex(w.gymA.id, phone) } });

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 100 } });
  await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: TZ, joinFormEnabled: true } });
  await db().gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  await db().gymCounter.createMany({ data: [{ gymId: w.gymA.id, key: "member", value: 1 }, { gymId: w.gymA.id, key: "invoice", value: 0 }] });
  monthlyId = (await db().membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 200000, durationDays: 30 } })).id;
  // Alice pays monthly; her phone is the family phone.
  await db().membership.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, planId: monthlyId, startDate: fromDateString(addDays(today(), -5)), endDate: fromDateString(addDays(today(), 24)), priceMinor: 200000 } });
  await withPhone(w.memberA.id, "+91 93000 00000");
  owner = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  desk = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
});

afterAll(disconnectAll);

let walkInMember = "";
let walkInLead = "";

it("voiding the sale to a walk-in added as a member doesn't turn them into a trial visitor", async () => {
  walkInLead = (await lead("93000 00001", "Walk")).leadId;
  walkInMember = (await createMember(owner, person("Walk", "+91 93000 00001"), meta)).id;
  const { invoiceId } = await sellMembership(desk, sale(walkInMember), meta);
  expect((await db().lead.findUniqueOrThrow({ where: { id: walkInLead } })).stage).toBe("JOINED");
  await voidInvoice(owner, invoiceId, "Mistake", meta);
  expect((await db().member.findUniqueOrThrow({ where: { id: walkInMember } })).prospect).toBe(false);
});

it("Add member refuses someone who is on a free trial (sell them a membership instead)", async () => {
  const { leadId } = await lead("93000 00002", "Tri");
  await bookTrial(desk, { leadId, startDate: today(), managerOverride: false }, meta);
  await expect(createMember(owner, person("Tri", "93000 00002"), meta)).rejects.toThrow(ValidationError);
  await expect(createMember(owner, person("Tri", "93000 00002"), meta)).rejects.toThrow(/free trial/);
});

it("a join-page lead is credited when the desk sells to the existing (ex-)member", async () => {
  const ex = await db().member.create({ data: { gymId: w.gymA.id, memberNumber: 40, firstName: "Ex", lastName: "M", checkInCode: "EXMB000040" } });
  await withPhone(ex.id, "+91 93000 00003");
  await submitJoinForm("gym-a", joinFormSchema.parse({ name: "Ex M", phone: "93000 00003", consent: false, website: "", src: "ig", c: "" }), { ip: "198.51.100.77", userAgent: "vitest" });
  const formLead = await db().lead.findFirstOrThrow({ where: { phoneBlindIndex: phoneBlindIndex(w.gymA.id, "93000 00003")! } });
  await sellMembership(desk, sale(ex.id), meta);
  expect(await db().lead.findUniqueOrThrow({ where: { id: formLead.id } })).toMatchObject({ stage: "JOINED", memberId: ex.id, source: "INSTAGRAM" });
});

it("a lead on a paying member's phone isn't linked to them, and their renewal isn't credited", async () => {
  const { leadId } = await lead("93000 00000", "Kid");
  const l = await getLead(desk, leadId);
  expect(l.memberId).toBeNull();
  expect(l.matchingMembers.map((m) => m.id)).toEqual([w.memberA.id]);
  await sellMembership(desk, sale(w.memberA.id, addDays(today(), 25)), meta);
  expect((await db().lead.findUniqueOrThrow({ where: { id: leadId } })).stage).toBe("NEW");
});

it("the member-import preview doesn't count trial visitors toward the limit", async () => {
  const real = await db().member.count({ where: { gymId: w.gymA.id, deletedAt: null, prospect: false } });
  expect(await db().member.count({ where: { gymId: w.gymA.id, deletedAt: null, prospect: true } })).toBeGreaterThan(0);
  await db().platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: real + 1 } });
  const fresh = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  const p = await previewMemberImport(fresh, []);
  expect(p.limit.remaining).toBe(1);
  await db().platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 100 } });
});

it("erasing a member removes their leads too", async () => {
  const req = await db().accountDeletionRequest.create({ data: { gymId: w.gymA.id, memberId: walkInMember, userId: w.users.ownerA.id } });
  await completeDeletionRequest(owner, req.id, null, meta);
  expect(await db().lead.count({ where: { id: walkInLead } })).toBe(0);
});

it("a lead alert in the web inbox opens the lead", async () => {
  const { leadId } = await lead("93000 00005");
  const n = await db().notification.create({ data: { gymId: w.gymA.id, recipientUserId: w.users.ownerA.id, type: "LEAD_NEW", title: "New lead", body: "Lee L", entityType: "Lead", entityId: leadId, dedupeKey: `t:${leadId}` } });
  expect((await markNotificationRead(owner, n.id))?.href).toBe(`/g/gym-a/marketing/leads/${leadId}`);
});

describe("unchanged", () => {
  it("a lead on an ex-member's phone (no paid membership now) is still linked", async () => {
    const ex = await db().member.create({ data: { gymId: w.gymA.id, memberNumber: 41, firstName: "Old", lastName: "M", checkInCode: "OLDM000041" } });
    await withPhone(ex.id, "+91 93000 00006");
    const { leadId } = await lead("93000 00006", "Old");
    expect((await getLead(desk, leadId)).memberId).toBe(ex.id);
  });
});
