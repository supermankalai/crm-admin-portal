import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withAnonymous, withUser } from "@/server/db/context";
import { NotFoundError } from "@/server/errors";
import { createDemoRequest, listDemoRequests, newDemoRequestCount, setDemoRequestStatus } from "@/server/services/demo-requests";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Book a demo: visitors leave a request; only platform admins see it and mark it contacted. */

let w: World;
const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const request = (email: string) => ({
  contactName: "Kavya Raman",
  gymName: "Iron Works Fitness",
  phone: "98765 43210",
  email,
  city: "Madurai",
  bestTime: "Evening" as const,
  message: "Two branches, about 400 members.",
});

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
});
afterAll(disconnectAll);

describe("demo requests", () => {
  let kavya = "";

  it("a visitor's request is saved as new, with an audit entry", async () => {
    const r = await createDemoRequest(request("kavya@ironworks.example"), meta);
    kavya = r.requestId;
    expect(r.created).toBe(true);
    const owner = getOwnerDb();
    expect(await owner.demoRequest.findUniqueOrThrow({ where: { id: r.requestId } })).toMatchObject({
      contactName: "Kavya Raman",
      gymName: "Iron Works Fitness",
      phone: "98765 43210",
      email: "kavya@ironworks.example",
      city: "Madurai",
      bestTime: "Evening",
      message: "Two branches, about 400 members.",
      status: "NEW",
      contactedAt: null,
      ip: "127.0.0.1",
    });
    expect(await owner.platformAuditLog.count({ where: { action: "demo_request.create", targetId: r.requestId } })).toBe(1);
  });

  it("pressing the button twice doesn't make a second request", async () => {
    const again = await createDemoRequest(request("kavya@ironworks.example"), meta);
    expect(again).toEqual({ requestId: kavya, created: false });
    expect(await getOwnerDb().demoRequest.count()).toBe(1);
  });

  it("gym owners and visitors can't read requests or write to the table", async () => {
    expect(await withUser(w.users.ownerA.id, (tx) => tx.demoRequest.findMany())).toEqual([]);
    expect(await withAnonymous((tx) => tx.demoRequest.findMany())).toEqual([]);
    await expect(
      withAnonymous((tx) =>
        tx.demoRequest.create({ data: { contactName: "Spam", gymName: "Spam Gym", phone: "9876543210", email: "spam@x.example", city: "Nowhere", bestTime: "Morning" } }),
      ),
    ).rejects.toThrow();
    const listed = await listDemoRequests(w.users.ownerA.id, "NEW");
    expect(listed.rows).toEqual([]);
    expect(await newDemoRequestCount(w.users.ownerA.id)).toBe(0);
    await expect(setDemoRequestStatus(w.users.ownerA.id, kavya, "CONTACTED", meta)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("platform admins list new requests with counts", async () => {
    await createDemoRequest(request("arun@flexzone.example"), meta);
    const admin = w.users.superAdmin.id;
    const listed = await listDemoRequests(admin, "NEW");
    expect(listed.rows.map((r) => r.email).sort()).toEqual(["arun@flexzone.example", "kavya@ironworks.example"]);
    expect(listed.counts).toEqual({ NEW: 2 });
    expect(await newDemoRequestCount(admin)).toBe(2);
  });

  it("marking contacted records who and when; it can go back to new", async () => {
    const admin = w.users.superAdmin.id;
    await setDemoRequestStatus(admin, kavya, "CONTACTED", meta);
    const owner = getOwnerDb();
    const row = await owner.demoRequest.findUniqueOrThrow({ where: { id: kavya } });
    expect(row).toMatchObject({ status: "CONTACTED", contactedById: admin });
    expect(row.contactedAt).toBeInstanceOf(Date);
    expect((await listDemoRequests(admin, "CONTACTED")).rows.map((r) => r.id)).toEqual([kavya]);
    expect(await newDemoRequestCount(admin)).toBe(1);

    await setDemoRequestStatus(admin, kavya, "NEW", meta);
    expect(await owner.demoRequest.findUniqueOrThrow({ where: { id: kavya } })).toMatchObject({ status: "NEW", contactedAt: null, contactedById: null });
    expect(await owner.platformAuditLog.count({ where: { action: "demo_request.contacted", targetId: kavya } })).toBe(1);
    expect(await owner.platformAuditLog.count({ where: { action: "demo_request.reopened", targetId: kavya } })).toBe(1);
  });

  it("a contacted person can ask again and gets a fresh request", async () => {
    const admin = w.users.superAdmin.id;
    await setDemoRequestStatus(admin, kavya, "CONTACTED", meta);
    const again = await createDemoRequest(request("kavya@ironworks.example"), meta);
    expect(again.created).toBe(true);
    expect(again.requestId).not.toBe(kavya);
  });
});
