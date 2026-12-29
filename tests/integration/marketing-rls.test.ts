import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTwoGyms, type World } from "../support/fixtures";
import { asApp, disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Marketing tables: tenant isolation, append-only history, the device's narrow rights, the join-page functions. */

let w: World;
let deviceA = "";
const lead = (gymId: string, phoneBlindIndex = "bi-1", over: object = {}) => ({
  id: createId(),
  gymId,
  firstName: "Priya",
  phoneEnc: "v1.x.y.z",
  phoneBlindIndex,
  source: "WALK_IN" as const,
  ...over,
});
let leadA = "";

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const plan = await db.platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db.gym.update({ where: { id: g.id }, data: { status: "ACTIVE" } });
    await db.gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  const loc = await db.location.create({ data: { gymId: w.gymA.id, name: "Main" } });
  deviceA = (await db.accessDevice.create({ data: { gymId: w.gymA.id, locationId: loc.id, serialNumber: "RLSDEV0001", name: "Door" } })).id;
  leadA = (await db.lead.create({ data: lead(w.gymA.id) })).id;
  await db.leadActivity.create({ data: { gymId: w.gymA.id, leadId: leadA, kind: "CREATED" } });
});

afterAll(disconnectAll);

describe("tenant isolation", () => {
  it("staff of another gym can't see or change a lead", async () => {
    const asB = { userId: w.users.ownerB.id, gymId: w.gymB.id };
    expect(await asApp(asB, (tx) => tx.lead.count())).toBe(0);
    const updated = await asApp(asB, (tx) => tx.lead.updateMany({ where: { id: leadA }, data: { firstName: "X" } }));
    expect(updated.count).toBe(0);
  });

  it("staff of the gym can read its leads", async () => {
    expect(await asApp({ userId: w.users.deskA.id, gymId: w.gymA.id }, (tx) => tx.lead.count())).toBe(1);
  });

  it("history can't be edited", async () => {
    const changed = await asApp({ userId: w.users.ownerA.id, gymId: w.gymA.id }, (tx) => tx.leadActivity.updateMany({ where: { leadId: leadA }, data: { body: "edited" } }));
    expect(changed.count).toBe(0);
  });
});

describe("device context (fingerprint punch)", () => {
  const asDevice = () => ({ gymId: w.gymA.id, deviceId: deviceA });

  it("may move the lead and add an automatic history entry", async () => {
    await asApp(asDevice(), async (tx) => {
      const r = await tx.lead.updateMany({ where: { id: leadA }, data: { trialVisitedAt: new Date() } });
      expect(r.count).toBe(1);
      // createMany: the device may add history but not read it back (no RETURNING).
      await tx.leadActivity.createMany({ data: [{ gymId: w.gymA.id, leadId: leadA, kind: "TRIAL_VISIT", automatic: true }] });
    });
  });

  it("may not add a staff-written entry", async () => {
    await expect(asApp(asDevice(), (tx) => tx.leadActivity.createMany({ data: [{ gymId: w.gymA.id, leadId: leadA, kind: "NOTE", automatic: false }] }))).rejects.toThrow();
  });
});

describe("uniqueness", () => {
  it("allows one open lead per phone", async () => {
    await expect(getOwnerDb().lead.create({ data: lead(w.gymA.id) })).rejects.toThrow();
  });

  it("allows a new lead once the old one is lost", async () => {
    const db = getOwnerDb();
    const old = await db.lead.create({ data: lead(w.gymA.id, "bi-2") });
    await db.lead.update({ where: { id: old.id }, data: { stage: "LOST", lostReason: "PRICE" } });
    await expect(db.lead.create({ data: lead(w.gymA.id, "bi-2") })).resolves.toBeTruthy();
  });

  it("a lost lead needs a reason", async () => {
    await expect(getOwnerDb().lead.create({ data: lead(w.gymA.id, "bi-3", { stage: "LOST" }) })).rejects.toThrow();
  });
});

describe("join-page functions", () => {
  const submit = (id: string) =>
    asApp({}, (tx) =>
      tx.$queryRaw<{ r: string }[]>`SELECT app_join_form_submit(${id}, ${w.gymA.id}, 'Meera', '', 'v1.a.b.c', 'bi-form', 'WEIGHT_LOSS', 'MORNING', true, 'WEBSITE_FORM', NULL, false, NULL::integer, NULL) AS r`
    ).then((rows) => rows[0].r);

  it("looks up the gym's public fields by slug", async () => {
    const rows = await asApp({}, (tx) => tx.$queryRaw<{ gym_id: string; form_enabled: boolean; feature: boolean }[]>`SELECT * FROM app_join_form_lookup('gym-a')`);
    expect(rows[0]).toMatchObject({ gym_id: w.gymA.id, form_enabled: false, feature: true });
  });

  it("refuses while the form is off", async () => {
    expect(await submit(createId())).toBe("closed");
  });

  it("creates a lead, then adds to it for the same phone", async () => {
    await getOwnerDb().gym.update({ where: { id: w.gymA.id }, data: { joinFormEnabled: true } });
    const first = createId();
    expect(await submit(first)).toBe("created");
    expect(await submit(createId())).toBe("resubmitted");
    const db = getOwnerDb();
    const created = await db.lead.findUniqueOrThrow({ where: { id: first } });
    expect(created).toMatchObject({ createdVia: "JOIN_FORM", source: "WEBSITE_FORM", marketingConsent: true, stage: "NEW" });
    expect((await db.leadActivity.findMany({ where: { leadId: first } })).map((a) => a.kind).sort()).toEqual(["CREATED", "FORM_RESUBMITTED"]);
  });
});
