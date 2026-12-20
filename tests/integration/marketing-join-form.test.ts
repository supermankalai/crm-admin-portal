import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { joinFormSchema } from "@/lib/validation/marketing";
import { phoneBlindIndex } from "@/server/crypto";
import { RateLimitError } from "@/server/security/rate-limit";
import { joinFormGym, submitJoinForm } from "@/server/services/marketing/join-form";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** The public join page: closed unless switched on and in the plan, spam guards, one lead per phone. */

let w: World;
let ipN = 0;
const db = () => getOwnerDb();
/** A fresh IP per test so the per-IP limit only bites where a test means it to. */
const meta = () => ({ ip: `198.51.100.${++ipN}`, userAgent: "vitest" });
const form = (over: Record<string, unknown> = {}) =>
  joinFormSchema.parse({ name: "Nisha Rao", phone: "98111 22233", goal: "WEIGHT_LOSS", preferredTime: "MORNING", consent: false, website: "", src: "", c: "", ...over });
const leadsA = () => db().lead.findMany({ where: { gymId: w.gymA.id }, orderBy: { createdAt: "asc" } });

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db().gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: "Asia/Kolkata" } });
    await db().gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
});

beforeEach(async () => {
  await db().leadActivity.deleteMany({});
  await db().lead.deleteMany({});
  await db().rateLimitBucket.deleteMany({});
  await db().gym.update({ where: { id: w.gymA.id }, data: { joinFormEnabled: true, status: "ACTIVE" } });
});

afterAll(disconnectAll);

describe("the join page", () => {
  it("is closed until the gym switches it on", async () => {
    await db().gym.update({ where: { id: w.gymA.id }, data: { joinFormEnabled: false } });
    expect((await joinFormGym("gym-a"))?.open).toBe(false);
    expect(await submitJoinForm("gym-a", form(), meta())).toBe("ok");
    expect(await leadsA()).toHaveLength(0);
  });

  it("doesn't exist for an unknown gym", async () => {
    expect(await joinFormGym("nope")).toBeNull();
    expect(await submitJoinForm("nope", form(), meta())).toBe("ok");
  });

  it("creates a website lead, unassigned, consent only when ticked", async () => {
    expect((await joinFormGym("gym-a"))).toMatchObject({ name: "Gym A", open: true });
    expect(await submitJoinForm("gym-a", form(), meta())).toBe("ok");
    const [lead] = await leadsA();
    expect(lead).toMatchObject({ firstName: "Nisha", lastName: "Rao", source: "WEBSITE_FORM", createdVia: "JOIN_FORM", marketingConsent: false, consentAt: null, assignedToStaffId: null, goal: "WEIGHT_LOSS", preferredTime: "MORNING" });
    expect(lead.phoneBlindIndex).toBe(phoneBlindIndex(w.gymA.id, "+91 98111 22233"));
    expect(lead.phoneEnc).not.toContain("98111");
    await submitJoinForm("gym-a", form({ phone: "98111 22244", consent: true }), meta());
    expect((await leadsA())[1]).toMatchObject({ marketingConsent: true });
  });

  it("records the ad source and campaign from the link", async () => {
    await submitJoinForm("gym-a", form({ src: "ig", c: "newyear" }), meta());
    expect((await leadsA())[0]).toMatchObject({ source: "INSTAGRAM", sourceDetail: "newyear" });
  });

  it("quietly drops bots that fill the hidden field", async () => {
    expect(await submitJoinForm("gym-a", form({ website: "http://spam" }), meta())).toBe("ok");
    expect(await leadsA()).toHaveLength(0);
  });

  it("the same phone twice is one lead with a note", async () => {
    await submitJoinForm("gym-a", form(), meta());
    await submitJoinForm("gym-a", form({ phone: "+91 9811122233" }), meta());
    const leads = await leadsA();
    expect(leads).toHaveLength(1);
    expect(await db().leadActivity.count({ where: { leadId: leads[0].id, kind: "FORM_RESUBMITTED" } })).toBe(1);
  });

  it("limits one address to 5 a hour", async () => {
    const m = meta();
    for (let i = 0; i < 5; i++) await submitJoinForm("gym-a", form({ phone: `98000 0000${i}` }), m);
    await expect(submitJoinForm("gym-a", form({ phone: "98000 00009" }), m)).rejects.toThrow(RateLimitError);
  });

  it("limits one phone to 3 a day", async () => {
    for (let i = 0; i < 3; i++) await submitJoinForm("gym-a", form(), meta());
    await expect(submitJoinForm("gym-a", form(), meta())).rejects.toThrow(RateLimitError);
  });

  it("stays closed when the plan lacks marketing or the gym is suspended", async () => {
    await db().gym.update({ where: { id: w.gymA.id }, data: { status: "SUSPENDED" } });
    expect((await joinFormGym("gym-a"))?.open).toBe(false);
    await submitJoinForm("gym-a", form(), meta());
    expect(await leadsA()).toHaveLength(0);
    await db().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE" } });
    await db().platformPlan.update({ where: { code: "TEST" }, data: { featureMarketing: false } });
    expect((await joinFormGym("gym-a"))?.open).toBe(false);
    await submitJoinForm("gym-a", form(), meta());
    expect(await leadsA()).toHaveLength(0);
    await db().platformPlan.update({ where: { code: "TEST" }, data: { featureMarketing: true } });
  });
});
