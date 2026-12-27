import { TZDate } from "@date-fns/tz";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as cdataAspx from "@/app/iclock/cdata.aspx/route";
import * as devicecmdAspx from "@/app/iclock/devicecmd.aspx/route";
import * as getrequestAspx from "@/app/iclock/getrequest.aspx/route";
import * as cdataRoute from "@/app/iclock/cdata/route";
import * as devicecmdRoute from "@/app/iclock/devicecmd/route";
import * as getrequestRoute from "@/app/iclock/getrequest/route";
import { addDays, fromDateString, localDate } from "@/domain/dates";
import type { DeviceCommandKind } from "@/generated/prisma/client";
import { approveRemovals, enrollmentStatus, memberDeviceAccess, saveDevice, setDoorAccess, startEnrollment } from "@/server/services/biometric/devices";
import { listMembers } from "@/server/services/members/list";
import { memberFilterCounts } from "@/server/services/members/overview";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/**
 * Biometric part 1b: enrolling from the app, blocked device groups, the daily user check
 * (docs/superpowers/specs/2026-12-27-biometric-enroll-block-design.md). The device is driven
 * through the real /iclock routes, as in biometric.test.ts.
 */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
const SERIAL = "JJA1260500543";
const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });

let w: World;
let ownerA: TenantContext;
let deskA: TenantContext;
let deviceA: string;
let membershipPlanA: string;

function local(d: Date) {
  const t = new TZDate(d.getTime(), TZ);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}`;
}
function req(path: string, init: { method?: string; body?: string } = {}) {
  return new NextRequest(`http://localhost${path}`, { method: init.method ?? "GET", body: init.body, headers: { "x-forwarded-for": "203.0.113.7" } });
}
/** The F22 calls the .aspx paths; most firmware calls the plain ones. Both are served. */
let aspx = false;
async function hello() {
  const r = await (aspx ? cdataAspx : cdataRoute).GET(req(`/iclock/cdata${aspx ? ".aspx" : ""}?SN=${SERIAL}&options=all&pushver=2.4.1`));
  return { status: r.status, text: await r.text() };
}
async function upload(table: string, body: string) {
  const r = await (aspx ? cdataAspx : cdataRoute).POST(req(`/iclock/cdata${aspx ? ".aspx" : ""}?SN=${SERIAL}&table=${table}`, { method: "POST", body }));
  return { status: r.status, text: await r.text() };
}
async function poll() {
  const r = await (aspx ? getrequestAspx : getrequestRoute).GET(req(`/iclock/getrequest${aspx ? ".aspx" : ""}?SN=${SERIAL}&INFO=Ver%208.0.4.3,854,359,15288,192.168.31.100`));
  return { status: r.status, text: await r.text() };
}
async function results(body: string) {
  const r = await (aspx ? devicecmdAspx : devicecmdRoute).POST(req(`/iclock/devicecmd${aspx ? ".aspx" : ""}?SN=${SERIAL}`, { method: "POST", body }));
  return { status: r.status, text: await r.text() };
}
/** Answer every command in a poll reply with the given return code. */
async function answer(reply: string, code = 0) {
  const seqs = [...reply.matchAll(/^C:(\d+):/gm)].map((m) => m[1]);
  if (seqs.length) await results(seqs.map((s) => `ID=${s}&Return=${code}&CMD=DATA`).join("\n"));
  return seqs.length;
}
const device = () => getOwnerDb().accessDevice.findUniqueOrThrow({ where: { id: deviceA } });
const deviceUser = (pin: string) => getOwnerDb().deviceUser.findUnique({ where: { deviceId_pin: { deviceId: deviceA, pin } } });

/** Queue a command the way the app does (next sequence number), as the database owner. */
async function queue(kind: DeviceCommandKind, data: { pin?: string; name?: string; grp?: number; fid?: number; status?: "QUEUED" | "SENT"; createdAt?: Date; sentAt?: Date; attempts?: number } = {}) {
  const db = getOwnerDb();
  const { nextCommandSeq } = await db.accessDevice.update({ where: { id: deviceA }, data: { nextCommandSeq: { increment: 1 } } });
  return db.deviceCommand.create({ data: { gymId: w.gymA.id, deviceId: deviceA, seq: nextCommandSeq - 1, kind, ...data } });
}

const today = () => localDate(new Date(), TZ);
async function member(number: number, first: string, membership: "active" | "expired" | "none" | "frozen") {
  const db = getOwnerDb();
  const m = await db.member.create({ data: { gymId: w.gymA.id, memberNumber: number, firstName: first, lastName: "Test", checkInCode: `CODE${String(number).padStart(6, "0")}` } });
  if (membership !== "none") {
    const [start, end] = membership === "expired" ? [addDays(today(), -40), addDays(today(), -3)] : [addDays(today(), -5), addDays(today(), 25)];
    const s = await db.membership.create({ data: { gymId: w.gymA.id, memberId: m.id, planId: membershipPlanA, startDate: fromDateString(start), endDate: fromDateString(end), priceMinor: 100 } });
    if (membership === "frozen") await db.membershipFreeze.create({ data: { gymId: w.gymA.id, membershipId: s.id, startDate: fromDateString(addDays(today(), -1)), endDate: fromDateString(addDays(today(), 5)) } });
  }
  return m.id;
}
/** Put members on the device as it would list them (group 1, one finger). */
const onDevice = (...pins: number[]) => upload("OPERLOG", pins.flatMap((p) => [`USER PIN=${p}\tName=Member ${p}\tPri=0\tGrp=1`, `FP PIN=${p}\tFID=0\tSize=9\tValid=1\tTMP=x`]).join("\n"));
/** The next poll compares the device with memberships. */
async function sync() {
  await getOwnerDb().accessDevice.update({ where: { id: deviceA }, data: { accessSyncedAt: null } });
  return (await poll()).text;
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const plan = await db.platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 500, maxLocations: 3 } });
  await db.gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE", timezone: TZ } });
  await db.gymSubscription.create({ data: { gymId: w.gymA.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  const locationA = (await db.location.create({ data: { gymId: w.gymA.id, name: "Main" } })).id;
  membershipPlanA = (await db.membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 100, durationDays: 30 } })).id;
  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  deskA = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  deviceA = (await saveDevice(ownerA, { name: "Main entrance", serialNumber: SERIAL, locationId: locationA, allowedIp: null, removeExpired: true, removeGraceDays: 0, blockGroup: null, allowGroup: 1 }, meta)).deviceId;
  await db.accessDevice.updateMany({ data: { createdAt: new Date(Date.now() - 2 * 86_400_000) } });
});

afterAll(disconnectAll);

describe("the device side", () => {
  // Door syncing is covered below; here the device only reports, so nobody is moved.
  beforeAll(() => getOwnerDb().accessDevice.update({ where: { id: deviceA }, data: { removeExpired: false } }));
  afterAll(() => getOwnerDb().accessDevice.update({ where: { id: deviceA }, data: { removeExpired: true } }));

  it("/iclock/cdata.aspx, getrequest.aspx and devicecmd.aspx work like the plain paths", async () => {
    aspx = true;
    try {
      const h = await hello();
      expect(h.status).toBe(200);
      expect(h.text).toContain(`GET OPTION FROM: ${SERIAL}`);
      const p = await poll();
      expect(p.text).toMatch(/^C:1:DATA QUERY USERINFO$/);
      expect(await answer(p.text)).toBe(1);
      expect((await getOwnerDb().deviceCommand.findFirstOrThrow({ where: { deviceId: deviceA, seq: 1 } })).status).toBe("DONE");
      expect((await upload("OPERLOG", "OPLOG 4\t1\t2026-12-27 16:53:00\t0\t0\t0\t0")).text).toBe("OK");
    } finally {
      aspx = false;
    }
  });

  it("user lines record group, admin flag and when they were seen, and nothing of the fingerprint", async () => {
    const r = await upload("OPERLOG", ["USER PIN=1\tName=Alice A\tPri=0\tGrp=1", "USER PIN=9\tName=Boss\tPri=14\tGrp=1", "FP PIN=1\tFID=2\tSize=1816\tValid=1\tTMP=SECRETTEMPLATE"].join("\n"));
    expect(r.text).toBe("OK");
    expect(await deviceUser("1")).toMatchObject({ grp: 1, fingerIds: [2], isAdmin: false, access: "ACTIVE" });
    expect((await deviceUser("1"))?.seenAt).not.toBeNull();
    expect(await deviceUser("9")).toMatchObject({ isAdmin: true, grp: 1 });
    const all = await getOwnerDb().deviceUser.findMany({ where: { deviceId: deviceA } });
    expect(JSON.stringify(all)).not.toContain("SECRET");
  });

  it("a user listed in the blocked group is BLOCKED; listed outside it again, ACTIVE", async () => {
    await getOwnerDb().accessDevice.update({ where: { id: deviceA }, data: { blockGroup: 100 } });
    await upload("OPERLOG", "USER PIN=1\tName=Alice A\tPri=0\tGrp=100");
    expect(await deviceUser("1")).toMatchObject({ access: "BLOCKED", grp: 100 });
    await upload("OPERLOG", "USER PIN=1\tName=Alice A\tPri=0\tGrp=1");
    expect(await deviceUser("1")).toMatchObject({ access: "ACTIVE", grp: 1 });
    await getOwnerDb().accessDevice.update({ where: { id: deviceA }, data: { blockGroup: null } });
  });

  it("a full user query marks users it didn't list as gone, but not ones added after it was sent", async () => {
    const db = getOwnerDb();
    await db.deviceUser.create({ data: { gymId: w.gymA.id, deviceId: deviceA, pin: "50", name: "Gone", fingerIds: [0], seenAt: new Date(Date.now() - 3_600_000) } });
    await queue("QUERY_USERS");
    const p = await poll();
    expect(p.text).toMatch(/DATA QUERY USERINFO/);
    const sent = await db.deviceCommand.findFirstOrThrow({ where: { deviceId: deviceA, kind: "QUERY_USERS", status: "SENT" } });
    // Added to the device after the query went out (an enrollment), so not in its answer.
    await db.deviceUser.create({ data: { gymId: w.gymA.id, deviceId: deviceA, pin: "51", name: "New", createdAt: new Date(sent.sentAt!.getTime() + 1000) } });
    await upload("OPERLOG", "USER PIN=1\tName=Alice A\tPri=0\tGrp=1\nUSER PIN=9\tName=Boss\tPri=14\tGrp=1");
    await answer(p.text);
    expect(await deviceUser("50")).toMatchObject({ access: "REMOVED", fingerIds: [] });
    expect((await deviceUser("50"))?.removedAt).not.toBeNull();
    expect(await deviceUser("51")).toMatchObject({ access: "ACTIVE" });
    expect(await deviceUser("1")).toMatchObject({ access: "ACTIVE", fingerIds: [2] });
  });

  it("asks for the user list again once a day", async () => {
    await getOwnerDb().accessDevice.update({ where: { id: deviceA }, data: { usersQueriedAt: new Date(Date.now() - 49 * 3_600_000) } });
    const p = await poll();
    expect(p.text).toMatch(/DATA QUERY USERINFO/);
    expect((await device()).usersQueriedAt!.getTime()).toBeGreaterThan(Date.now() - 60_000);
    await answer(p.text, -1002); // refused: nothing is marked gone
    expect((await poll()).text).toBe("OK");
    expect(await deviceUser("1")).toMatchObject({ access: "ACTIVE" });
  });

  it("an enroll result 0 records the finger; 6 records not finished", async () => {
    await queue("ADD_USER", { pin: "60", name: "Enroll Me", grp: 1 });
    await queue("ENROLL_FINGER", { pin: "60", fid: 0 });
    const p = await poll();
    expect(p.text.split("\n")).toEqual([expect.stringMatching(/^C:\d+:DATA UPDATE USERINFO PIN=60\tName=Enroll Me\tPri=0\tGrp=1$/), expect.stringMatching(/^C:\d+:ENROLL_FP PIN=60\tFID=0\tRETRY=3\tOVERWRITE=0$/)]);
    await answer(p.text);
    expect(await deviceUser("60")).toMatchObject({ access: "ACTIVE", fingerIds: [0], needsEnroll: false, grp: 1 });

    const second = await queue("ENROLL_FINGER", { pin: "60", fid: 1 });
    const p2 = await poll();
    expect(p2.text).toContain("ENROLL_FP PIN=60\tFID=1");
    await answer(p2.text, 6);
    expect(await getOwnerDb().deviceCommand.findUniqueOrThrow({ where: { id: second.id } })).toMatchObject({ status: "FAILED", returnCode: 6 });
    expect((await deviceUser("60"))?.fingerIds).toEqual([0]);
  });

  it("drops an enroll request the device didn't pick up in 2 minutes, and never resends one it didn't answer", async () => {
    const stale = await queue("ENROLL_FINGER", { pin: "60", fid: 2, createdAt: new Date(Date.now() - 3 * 60_000) });
    const unanswered = await queue("ENROLL_FINGER", { pin: "61", fid: 0, status: "SENT", sentAt: new Date(Date.now() - 4 * 60_000), attempts: 1 });
    const p = await poll();
    expect(p.text).not.toContain("ENROLL_FP");
    const db = getOwnerDb();
    expect(await db.deviceCommand.findUniqueOrThrow({ where: { id: stale.id } })).toMatchObject({ status: "FAILED", returnCode: null, sentAt: null });
    expect(await db.deviceCommand.findUniqueOrThrow({ where: { id: unanswered.id } })).toMatchObject({ status: "FAILED", returnCode: null, attempts: 1 });
  });
});


describe("the blocked group", () => {
  beforeAll(async () => {
    const db = getOwnerDb();
    await db.accessDevice.update({ where: { id: deviceA }, data: { blockGroup: 100, allowGroup: 1 } });
    // Alice (device user 1) trains: give her a plan so she stays in.
    await db.membership.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, planId: membershipPlanA, startDate: fromDateString(addDays(today(), -5)), endDate: fromDateString(addDays(today(), 25)), priceMinor: 100 } });
    expect(await sync()).toBe("OK");
  });

  it("moves an expired member to the blocked group, and back after renewal, keeping the finger", async () => {
    const ed = await member(20, "Ed", "expired");
    await onDevice(20);
    const p = await sync();
    expect(p).toMatch(/^C:\d+:DATA UPDATE USERINFO PIN=20\tName=Ed Test\tPri=0\tGrp=100$/);
    expect(await deviceUser("20")).toMatchObject({ access: "BLOCKING" });
    await answer(p);
    expect(await deviceUser("20")).toMatchObject({ access: "BLOCKED", grp: 100, fingerIds: [0] });
    expect(await sync()).toBe("OK");

    await getOwnerDb().membership.create({ data: { gymId: w.gymA.id, memberId: ed, planId: membershipPlanA, startDate: fromDateString(today()), endDate: fromDateString(addDays(today(), 30)), priceMinor: 100 } });
    const back = await sync();
    expect(back).toMatch(/^C:\d+:DATA UPDATE USERINFO PIN=20\tName=Ed Test\tPri=0\tGrp=1$/);
    expect(await deviceUser("20")).toMatchObject({ access: "UNBLOCKING" });
    await answer(back);
    expect(await deviceUser("20")).toMatchObject({ access: "ACTIVE", grp: 1, needsEnroll: false, fingerIds: [0] });
    // The same finger works again at once: no new enrollment.
    await upload("ATTLOG", `20\t${local(new Date())}\t0\t1\t0`);
    expect(await getOwnerDb().checkIn.count({ where: { memberId: ed, result: "ALLOWED" } })).toBe(1);
  });

  it("also keeps frozen members and members with no plan out", async () => {
    await member(21, "Fz", "frozen");
    await member(22, "Nn", "none");
    await onDevice(21, 22);
    const p = await sync();
    expect(p).toContain("DATA UPDATE USERINFO PIN=21\tName=Fz Test\tPri=0\tGrp=100");
    expect(p).toContain("DATA UPDATE USERINFO PIN=22\tName=Nn Test\tPri=0\tGrp=100");
    await answer(p);
  });

  it("follows the owner: always allow keeps an expired member in, block now keeps an active one out", async () => {
    const db = getOwnerDb();
    const al = await member(23, "Al", "expired");
    const bn = await member(24, "Bn", "active");
    await db.member.update({ where: { id: al }, data: { doorAccess: "ALWAYS_ALLOW" } });
    await db.member.update({ where: { id: bn }, data: { doorAccess: "BLOCKED" } });
    await onDevice(23, 24);
    const p = await sync();
    expect(p).toMatch(/^C:\d+:DATA UPDATE USERINFO PIN=24\tName=Bn Test\tPri=0\tGrp=100$/);
    await answer(p);
  });

  it("never touches a device admin", async () => {
    await member(9, "Boss", "expired");
    expect(await deviceUser("9")).toMatchObject({ isAdmin: true, access: "ACTIVE" });
    expect(await sync()).toBe("OK");
  });

  it("deletes a deleted member from the device even in block mode", async () => {
    const id = await member(25, "Del", "active");
    await onDevice(25);
    await getOwnerDb().member.update({ where: { id }, data: { deletedAt: new Date() } });
    const p = await sync();
    expect(p).toMatch(/^C:\d+:DATA DELETE USERINFO PIN=25$/);
    await answer(p);
    expect(await deviceUser("25")).toMatchObject({ access: "REMOVED", fingerIds: [] });
  });

  it("holds members going out in bulk, blocks and removals together, until an owner confirms", async () => {
    const db = getOwnerDb();
    for (let n = 30; n < 36; n++) await member(n, `Old${n}`, "expired");
    await onDevice(30, 31, 32, 33, 34, 35);
    await db.member.updateMany({ where: { gymId: w.gymA.id, memberNumber: { in: [34, 35] } }, data: { deletedAt: new Date() } });
    expect(await sync()).toBe("OK");
    expect((await device()).removalHeldCount).toBe(6);
    const result = await approveRemovals(ownerA, { deviceId: deviceA }, meta);
    expect(result).toMatchObject({ blocked: 4, removed: 2 });
    const p = (await poll()).text;
    expect(p.match(/Grp=100/g)).toHaveLength(4);
    expect(p.match(/DATA DELETE USERINFO/g)).toHaveLength(2);
    await answer(p);
    expect((await device()).removalHeldAt).toBeNull();
  });

  it("without a blocked group, removes instead and leaves frozen members alone", async () => {
    await getOwnerDb().accessDevice.update({ where: { id: deviceA }, data: { blockGroup: null } });
    await member(26, "Fr2", "frozen");
    await onDevice(26);
    const p = await sync();
    expect(p).not.toContain("PIN=26");
    // Blocked before and now allowed by delete mode's rules (frozen): back in group 1.
    expect(p).toContain("DATA UPDATE USERINFO PIN=21\tName=Fz Test\tPri=0\tGrp=1");
    // Blocked by the owner: removed, as this device can't block.
    expect(p).toContain("DATA DELETE USERINFO PIN=24");
    await answer(p);
  });
});

describe("enrolling from the member page", () => {
  /** Answer whatever the device has waiting until nothing is left. */
  async function drain() {
    for (let i = 0; i < 5; i++) {
      const p = await sync();
      if (p === "OK") return;
      await answer(p);
    }
  }
  const ready = () => getOwnerDb().accessDevice.update({ where: { id: deviceA }, data: { lastSeenAt: new Date() } });
  let riya: string;

  beforeAll(async () => {
    await getOwnerDb().accessDevice.update({ where: { id: deviceA }, data: { blockGroup: null } });
    await drain();
    riya = await member(70, "Riya", "active");
  });

  it("front desk enrolls a member: the device gets the user, then the enroll screen, and the card shows it done", async () => {
    await ready();
    const started = await startEnrollment(deskA, { memberId: riya, deviceId: deviceA }, meta);
    expect(started).toMatchObject({ fid: 0, blocked: false });
    expect((await enrollmentStatus(deskA, { commandId: started.commandId })).state).toBe("sending");
    const p = await poll();
    expect(p.text.split("\n")).toEqual([
      expect.stringMatching(/^C:\d+:DATA UPDATE USERINFO PIN=70\tName=Riya Test\tPri=0\tGrp=1$/),
      expect.stringMatching(/^C:\d+:ENROLL_FP PIN=70\tFID=0\tRETRY=3\tOVERWRITE=0$/),
    ]);
    const waiting = await enrollmentStatus(deskA, { commandId: started.commandId });
    expect(waiting.state).toBe("waiting");
    expect(waiting.secondsLeft).toBeGreaterThan(50);
    await answer(p.text);
    expect((await enrollmentStatus(deskA, { commandId: started.commandId })).state).toBe("done");
    const card = await memberDeviceAccess(deskA, riya);
    expect(card?.devices[0]).toMatchObject({ name: "Main entrance", ready: true, blockMode: false, user: { access: "ACTIVE", fingers: 1, needsEnroll: false }, enrollment: { state: "done" } });
    expect(await getOwnerDb().auditLog.count({ where: { gymId: w.gymA.id, action: "device.enroll_start", entityId: riya } })).toBe(1);
  });

  it("a second finger uses the next slot and doesn't add the user again", async () => {
    await ready();
    expect((await startEnrollment(deskA, { memberId: riya, deviceId: deviceA }, meta)).fid).toBe(1);
    const p = await poll();
    expect(p.text).toMatch(/^C:\d+:ENROLL_FP PIN=70\tFID=1\tRETRY=3\tOVERWRITE=0$/);
    await answer(p.text);
    expect((await memberDeviceAccess(deskA, riya))?.devices[0].user?.fingers).toBe(2);
  });

  it("refuses while the device is busy or offline, and for trial visitors and deleted members", async () => {
    const db = getOwnerDb();
    await ready();
    const other = await member(71, "Busy", "active");
    const first = await startEnrollment(deskA, { memberId: other, deviceId: deviceA }, meta);
    await expect(startEnrollment(deskA, { memberId: riya, deviceId: deviceA }, meta)).rejects.toThrow(/busy with another enrollment/);
    // Pressing again for the same member while it's waiting returns the same request.
    expect((await startEnrollment(deskA, { memberId: other, deviceId: deviceA }, meta)).commandId).toBe(first.commandId);
    await answer((await poll()).text, 6);
    expect((await enrollmentStatus(deskA, { commandId: first.commandId })).state).toBe("not_finished");

    await db.accessDevice.update({ where: { id: deviceA }, data: { lastSeenAt: new Date(Date.now() - 5 * 60_000) } });
    await expect(startEnrollment(deskA, { memberId: riya, deviceId: deviceA }, meta)).rejects.toThrow(/looks offline/);
    await ready();

    const trial = await member(73, "Trial", "none");
    await db.member.update({ where: { id: trial }, data: { prospect: true } });
    await expect(startEnrollment(deskA, { memberId: trial, deviceId: deviceA }, meta)).rejects.toThrow(/Make them a member/);
    const gone = await member(74, "Gone", "active");
    await db.member.update({ where: { id: gone }, data: { deletedAt: new Date() } });
    await expect(startEnrollment(deskA, { memberId: gone, deviceId: deviceA }, meta)).rejects.toThrow(/not found/i);
  });

  it("a device that removes refuses an expired member; one with a blocked group adds them into it", async () => {
    await ready();
    const exp = await member(72, "Exp", "expired");
    await expect(startEnrollment(deskA, { memberId: exp, deviceId: deviceA }, meta)).rejects.toThrow(/Renew their membership first/);
    await getOwnerDb().accessDevice.update({ where: { id: deviceA }, data: { blockGroup: 100 } });
    expect(await startEnrollment(deskA, { memberId: exp, deviceId: deviceA }, meta)).toMatchObject({ blocked: true, fid: 0 });
    const p = await poll();
    expect(p.text).toContain("DATA UPDATE USERINFO PIN=72\tName=Exp Test\tPri=0\tGrp=100");
    await answer(p.text);
    expect(await deviceUser("72")).toMatchObject({ access: "BLOCKED", fingerIds: [0] });
    await drain();
  });

  it("trainers can't enroll, and front desk can't change door access", async () => {
    const db = getOwnerDb();
    const user = await db.user.create({ data: { email: "coach.a@test.example", name: "Coach A", passwordHash: "$argon2id$placeholder" } });
    await db.staffMember.create({ data: { gymId: w.gymA.id, userId: user.id, role: "TRAINER" } });
    const coach = (await resolveTenant(u({ ...user, email: user.email }), "gym-a"))!;
    await expect(startEnrollment(coach, { memberId: riya, deviceId: deviceA }, meta)).rejects.toThrow(/permission/);
    await expect(setDoorAccess(deskA, { memberId: riya, access: "BLOCKED", note: null }, meta)).rejects.toThrow(/permission/);
  });

  it("an owner's door override is saved, audited and applied at the next poll", async () => {
    expect(await setDoorAccess(ownerA, { memberId: riya, access: "BLOCKED", note: "Dues pending" }, meta)).toEqual({ changed: true });
    expect(await setDoorAccess(ownerA, { memberId: riya, access: "BLOCKED", note: "Dues pending" }, meta)).toEqual({ changed: false });
    expect(await getOwnerDb().auditLog.count({ where: { gymId: w.gymA.id, action: "member.door_access", entityId: riya } })).toBe(1);
    expect((await memberDeviceAccess(ownerA, riya))?.door).toEqual({ access: "BLOCKED", note: "Dues pending" });
    const p = await poll();
    expect(p.text).toMatch(/^C:\d+:DATA UPDATE USERINFO PIN=70\tName=Riya Test\tPri=0\tGrp=100$/);
    await answer(p.text);

    await setDoorAccess(ownerA, { memberId: riya, access: "AUTO", note: "ignored" }, meta);
    expect((await memberDeviceAccess(ownerA, riya))?.door).toEqual({ access: "AUTO", note: null });
    expect((await poll()).text).toMatch(/^C:\d+:DATA UPDATE USERINFO PIN=70\tName=Riya Test\tPri=0\tGrp=1$/);
  });
});

describe("the No fingerprint filter", () => {
  it("lists active members who aren't enrolled on any active device", async () => {
    const missing = await member(80, "Nofp", "active");
    const riya = (await getOwnerDb().member.findFirstOrThrow({ where: { gymId: w.gymA.id, memberNumber: 70 } })).id;
    const expired = (await getOwnerDb().member.findFirstOrThrow({ where: { gymId: w.gymA.id, memberNumber: 72 } })).id;
    const list = await listMembers(ownerA, { status: "nofinger" });
    const ids = list.rows.map((r) => r.id);
    expect(ids).toContain(missing);
    expect(ids).not.toContain(riya); // two fingers on the device
    expect(ids).not.toContain(expired); // not active
    expect((await memberFilterCounts(ownerA)).nofinger).toBe(list.total);
  });

  it("isn't offered when the gym has no active device", async () => {
    await getOwnerDb().accessDevice.update({ where: { id: deviceA }, data: { isActive: false } });
    expect((await memberFilterCounts(ownerA)).nofinger).toBeNull();
    await getOwnerDb().accessDevice.update({ where: { id: deviceA }, data: { isActive: true } });
  });
});

describe("found in review", () => {
  const ready = () => getOwnerDb().accessDevice.update({ where: { id: deviceA }, data: { lastSeenAt: new Date() } });
  async function drain() {
    for (let i = 0; i < 5; i++) {
      const p = await sync();
      if (p === "OK") return;
      await answer(p);
    }
  }
  /** Answer each command line with its own code, in order. */
  async function answerEach(reply: string, codes: number[]) {
    const seqs = [...reply.matchAll(/^C:(\d+):/gm)].map((m) => m[1]);
    await results(seqs.map((s, i) => `ID=${s}&Return=${codes[i] ?? 0}&CMD=DATA`).join("\n"));
  }

  beforeAll(async () => {
    await getOwnerDb().accessDevice.update({ where: { id: deviceA }, data: { blockGroup: null, allowGroup: 1, removalApprovedAt: null } });
    await drain();
  });

  it("won't enroll a member onto a device ID that is linked to someone else", async () => {
    const db = getOwnerDb();
    const ravi = await member(110, "Ravi", "active");
    const sita = await member(111, "Sita", "active");
    // Ravi was moved over from another system under device ID 111, which is Sita's member number.
    await db.biometricLink.create({ data: { gymId: w.gymA.id, pin: "111", memberId: ravi } });
    await onDevice(111);
    await ready();
    await expect(startEnrollment(deskA, { memberId: sita, deviceId: deviceA }, meta)).rejects.toThrow(/Device ID 111 is linked to Ravi Test/);
    const card = await memberDeviceAccess(deskA, sita);
    expect(card?.takenBy).toBe("Ravi Test");
    expect(card?.devices[0].user).toBeNull();
    expect((await memberDeviceAccess(deskA, ravi))?.takenBy).toBeNull();
  });

  it("re-adding a removed member asks for a finger until one is enrolled", async () => {
    const db = getOwnerDb();
    const re = await member(112, "Re", "active");
    await db.deviceUser.create({ data: { gymId: w.gymA.id, deviceId: deviceA, pin: "112", access: "REMOVED", fingerIds: [], needsEnroll: false, lastPunchAt: new Date(Date.now() - 86_400_000) } });
    await ready();
    await startEnrollment(deskA, { memberId: re, deviceId: deviceA }, meta);
    await db.accessDevice.update({ where: { id: deviceA }, data: { accessSyncedAt: new Date() } });
    const p = await poll();
    expect(p.text).toMatch(/^C:\d+:DATA UPDATE USERINFO PIN=112\t[^\n]*\nC:\d+:ENROLL_FP PIN=112\t/);
    await answerEach(p.text, [0, 6]);
    expect(await deviceUser("112")).toMatchObject({ access: "ACTIVE", needsEnroll: true, fingerIds: [] });
    expect((await listMembers(ownerA, { status: "nofinger" })).rows.map((r) => r.id)).toContain(re);
  });

  it("two staff starting enrollments on one device at once: one gets busy", async () => {
    const a = await member(113, "Para", "active");
    const b = await member(114, "Llel", "active");
    for (let round = 0; round < 5; round++) {
      await ready();
      // Open several connections first, so both requests really run side by side.
      await Promise.all(Array.from({ length: 4 }, (_, i) => memberDeviceAccess(i % 2 ? deskA : ownerA, i % 2 ? a : b)));
      const both = await Promise.allSettled([startEnrollment(deskA, { memberId: a, deviceId: deviceA }, meta), startEnrollment(ownerA, { memberId: b, deviceId: deviceA }, meta)]);
      await answer((await poll()).text, 6);
      expect(both.filter((r) => r.status === "fulfilled"), `round ${round}`).toHaveLength(1);
      const refused = both.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(String(refused.reason)).toMatch(/busy with another enrollment/);
    }
  });

  it("a member blocked under an earlier blocked group number stays blocked, and is let back in after renewal", async () => {
    const db = getOwnerDb();
    await db.accessDevice.update({ where: { id: deviceA }, data: { blockGroup: 100 } });
    await drain();
    const ex = await member(115, "Ex", "expired");
    await onDevice(115);
    await answer(await sync());
    expect(await deviceUser("115")).toMatchObject({ access: "BLOCKED", grp: 100 });
    // The owner picks another number; the device still lists them in 100, which keeps them out.
    await db.accessDevice.update({ where: { id: deviceA }, data: { blockGroup: 99 } });
    await upload("OPERLOG", "USER PIN=115\tName=Ex Test\tPri=0\tGrp=100");
    expect(await deviceUser("115")).toMatchObject({ access: "BLOCKED", grp: 100 });
    await db.membership.create({ data: { gymId: w.gymA.id, memberId: ex, planId: membershipPlanA, startDate: fromDateString(today()), endDate: fromDateString(addDays(today(), 30)), priceMinor: 100 } });
    const back = await sync();
    expect(back).toMatch(/^C:\d+:DATA UPDATE USERINFO PIN=115\tName=Ex Test\tPri=0\tGrp=1$/);
    await answer(back);

    // An add queued into the old blocked group, answered after the number changed: still blocked.
    await queue("ADD_USER", { pin: "116", name: "Late Add", grp: 100 });
    await db.accessDevice.update({ where: { id: deviceA }, data: { accessSyncedAt: new Date() } });
    await answer((await poll()).text);
    expect(await deviceUser("116")).toMatchObject({ access: "BLOCKED", grp: 100 });
    await db.deviceUser.delete({ where: { deviceId_pin: { deviceId: deviceA, pin: "116" } } });
    await db.accessDevice.update({ where: { id: deviceA }, data: { blockGroup: 100 } });
    await drain();
  });

  it("the bulk hold counts only people let in, so blocked ex-members don't loosen it", async () => {
    const db = getOwnerDb();
    // A device full of blocked ex-members (not linked to anyone, so never planned).
    await db.deviceUser.createMany({ data: Array.from({ length: 300 }, (_, i) => ({ gymId: w.gymA.id, deviceId: deviceA, pin: String(5000 + i), access: "BLOCKED" as const, grp: 100 })) });
    const letIn = await db.deviceUser.count({ where: { deviceId: deviceA, access: { in: ["ACTIVE", "RESTORING", "UNBLOCKING"] } } });
    expect(letIn).toBeLessThan(60); // so 7 is over max(5, 10%) of them
    const ids: string[] = [];
    for (let n = 120; n < 127; n++) ids.push(await member(n, `Mist${n}`, "active"));
    await onDevice(120, 121, 122, 123, 124, 125, 126);
    expect(await sync()).toBe("OK");
    // A data mistake ends all seven plans at once.
    await db.membership.updateMany({ where: { memberId: { in: ids } }, data: { endDate: fromDateString(addDays(today(), -5)) } });
    expect(await sync()).toBe("OK");
    expect((await device()).removalHeldCount).toBe(7);
    await db.deviceUser.deleteMany({ where: { deviceId: deviceA, pin: { in: Array.from({ length: 300 }, (_, i) => String(5000 + i)) } } });
  });
});
