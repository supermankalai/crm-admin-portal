import { TZDate } from "@date-fns/tz";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as cdataRoute from "@/app/iclock/cdata/route";
import * as devicecmdRoute from "@/app/iclock/devicecmd/route";
import * as getrequestRoute from "@/app/iclock/getrequest/route";
import { addDays, fromDateString, localDate } from "@/domain/dates";
import { generateGymNotifications } from "@/server/notifications";
import { approveRemovals, linkPin, listDevices, memberDeviceAccess, saveDevice } from "@/server/services/biometric/devices";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms, type World } from "../support/fixtures";
import { asApp, disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Biometric devices: the /iclock protocol, punches to check-ins, removing expired members, isolation. */

const meta = { ip: "127.0.0.1", userAgent: "vitest" };
const TZ = "Asia/Kolkata";
const SERIAL = "CQZ7224460123";
const SERIAL_B = "BOCK000000001";
const u = (x: { id: string; name: string; email: string | null }) => ({ id: x.id, name: x.name, email: x.email ?? "", isSuperAdmin: false });

let w: World;
let ownerA: TenantContext;
let ownerB: TenantContext;
let locationA: string;
let deviceA: string;
let planId: string;
let membershipPlanA: string;

/** The device clock: gym-local wall time, no zone. */
function local(d: Date) {
  const t = new TZDate(d.getTime(), TZ);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}`;
}
let firstPunchAt: Date;
const minutesAgo = (m: number) => new Date(Math.floor(Date.now() / 1000) * 1000 - m * 60_000);

function req(path: string, init: { method?: string; body?: string; ip?: string } = {}) {
  return new NextRequest(`http://localhost${path}`, { method: init.method ?? "GET", body: init.body, headers: { "x-forwarded-for": init.ip ?? "203.0.113.7" } });
}
async function hello(serial = SERIAL, ip?: string) {
  const r = await cdataRoute.GET(req(`/iclock/cdata?SN=${serial}&options=all&pushver=2.4.1`, { ip }));
  return { status: r.status, text: await r.text() };
}
async function upload(table: string, body: string, serial = SERIAL, stamp?: string) {
  const r = await cdataRoute.POST(req(`/iclock/cdata?SN=${serial}&table=${table}${stamp ? `&Stamp=${stamp}` : ""}`, { method: "POST", body }));
  return { status: r.status, text: await r.text() };
}
async function poll(serial = SERIAL) {
  const r = await getrequestRoute.GET(req(`/iclock/getrequest?SN=${serial}&INFO=Ver%208.0.4.2,12,10,500,192.168.1.20`));
  return { status: r.status, text: await r.text() };
}
async function results(body: string, serial = SERIAL) {
  const r = await devicecmdRoute.POST(req(`/iclock/devicecmd?SN=${serial}`, { method: "POST", body }));
  return { status: r.status, text: await r.text() };
}
/** Answer every command in a poll reply with the given return code. */
async function answer(reply: string, code = 0) {
  const seqs = [...reply.matchAll(/^C:(\d+):/gm)].map((m) => m[1]);
  if (seqs.length) await results(seqs.map((s) => `ID=${s}&Return=${code}&CMD=DATA`).join("\n"));
  return seqs.length;
}
const forceSync = () => getOwnerDb().accessDevice.updateMany({ data: { accessSyncedAt: null } });

async function member(number: number, first: string, membership: "active" | "expired" | "none") {
  const db = getOwnerDb();
  const m = await db.member.create({ data: { gymId: w.gymA.id, memberNumber: number, firstName: first, lastName: "Test", checkInCode: `CODE${String(number).padStart(6, "0")}` } });
  if (membership !== "none") {
    const today = localDate(new Date(), TZ);
    const [start, end] = membership === "active" ? [addDays(today, -5), addDays(today, 25)] : [addDays(today, -40), addDays(today, -3)];
    await db.membership.create({ data: { gymId: w.gymA.id, memberId: m.id, planId: membershipPlanA, startDate: fromDateString(start), endDate: fromDateString(end), priceMinor: 100 } });
  }
  return m.id;
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const plan = await db.platformPlan.update({ where: { code: "TEST" }, data: { maxMembers: 500, maxLocations: 3 } });
  planId = plan.id;
  for (const g of [w.gymA, w.gymB]) {
    await db.gym.update({ where: { id: g.id }, data: { status: "ACTIVE", timezone: TZ } });
    await db.gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 86_400_000), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });
  }
  locationA = (await db.location.create({ data: { gymId: w.gymA.id, name: "Main" } })).id;
  const locationB = (await db.location.create({ data: { gymId: w.gymB.id, name: "Main" } })).id;
  membershipPlanA = (await db.membershipPlan.create({ data: { gymId: w.gymA.id, name: "Monthly", type: "MONTHLY", priceMinor: 100, durationDays: 30 } })).id;
  const today = localDate(new Date(), TZ);
  await db.membership.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, planId: membershipPlanA, startDate: fromDateString(addDays(today, -5)), endDate: fromDateString(addDays(today, 25)), priceMinor: 100 } });

  ownerA = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  ownerB = (await resolveTenant(u(w.users.ownerB), "gym-b"))!;
  // Registered 2 days ago, so the punches below aren't "before setup".
  deviceA = (await saveDevice(ownerA, { name: "Main entrance", serialNumber: SERIAL, locationId: locationA, allowedIp: null, removeExpired: true, removeGraceDays: 0, blockGroup: null, allowGroup: 1 }, meta)).deviceId;
  await saveDevice(ownerB, { name: "B door", serialNumber: SERIAL_B, locationId: locationB, allowedIp: null, removeExpired: true, removeGraceDays: 0, blockGroup: null, allowGroup: 1 }, meta);
  await db.accessDevice.updateMany({ data: { createdAt: new Date(Date.now() - 2 * 86_400_000) } });
});

afterAll(disconnectAll);

describe("connecting", () => {
  it("refuses serial numbers nobody registered", async () => {
    expect((await hello("NOPE00000001")).status).toBe(403);
    expect((await poll("NOPE00000001")).status).toBe(403);
  });

  it("serial numbers are unique across gyms", async () => {
    await expect(saveDevice(ownerB, { name: "Copy", serialNumber: SERIAL, locationId: locationA, allowedIp: null, removeExpired: true, removeGraceDays: 0, blockGroup: null, allowGroup: 1 }, meta)).rejects.toThrow(/location|already registered/i);
    const locationB = (await getOwnerDb().location.findFirstOrThrow({ where: { gymId: w.gymB.id } })).id;
    await expect(saveDevice(ownerB, { name: "Copy", serialNumber: SERIAL, locationId: locationB, allowedIp: null, removeExpired: true, removeGraceDays: 0, blockGroup: null, allowGroup: 1 }, meta)).rejects.toThrow(/already registered/);
  });

  it("replies with options and asks for the user list once", async () => {
    const r = await hello();
    expect(r.status).toBe(200);
    expect(r.text).toContain(`GET OPTION FROM: ${SERIAL}`);
    expect(r.text).toContain("ATTLOGStamp=0");
    await hello();
    const p = await poll();
    expect(p.text).toMatch(/^C:1:DATA QUERY USERINFO$/);
    expect(await answer(p.text)).toBe(1);
    const device = await getOwnerDb().accessDevice.findUniqueOrThrow({ where: { id: deviceA } });
    expect(device).toMatchObject({ firmware: "Ver 8.0.4.2", userCount: 12, lastIp: "203.0.113.7" });
    expect((await getOwnerDb().deviceCommand.findFirstOrThrow({ where: { deviceId: deviceA, seq: 1 } })).status).toBe("DONE");
  });

  it("refuses the device when the plan, the subscription or the IP don't allow it", async () => {
    const db = getOwnerDb();
    await db.platformPlan.update({ where: { id: planId }, data: { featureBiometricDevices: false } });
    expect((await poll()).status).toBe(403);
    await db.platformPlan.update({ where: { id: planId }, data: { featureBiometricDevices: true } });

    await db.gymSubscription.update({ where: { gymId: w.gymA.id }, data: { currentPeriodEnd: new Date(Date.now() - 1000) } });
    expect((await poll()).status).toBe(403);
    await db.gymSubscription.update({ where: { gymId: w.gymA.id }, data: { currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } });

    await db.accessDevice.update({ where: { id: deviceA }, data: { allowedIp: "198.51.100.1" } });
    expect((await hello()).status).toBe(403);
    expect((await hello(SERIAL, "198.51.100.1")).status).toBe(200);
    await db.accessDevice.update({ where: { id: deviceA }, data: { allowedIp: null } });
    expect((await poll()).status).toBe(200);
  });
});

describe("users and punches", () => {
  it("stores device users without any fingerprint or face data", async () => {
    const r = await upload(
      "OPERLOG",
      ["USER PIN=1\tName=Alice A\tPri=0", "FP PIN=1\tFID=6\tSize=1200\tValid=1\tTMP=SECRETTEMPLATE", "FACE PIN=1\tFID=0\tTMP=FACEDATA", "USER PIN=77\tName=Walk In\tPri=0"].join("\n"),
      SERIAL,
      "555"
    );
    expect(r).toEqual({ status: 200, text: "OK" });
    const users = await getOwnerDb().deviceUser.findMany({ where: { deviceId: deviceA }, orderBy: { pin: "asc" } });
    expect(users.map((x) => [x.pin, x.name])).toEqual([
      ["1", "Alice A"],
      ["77", "Walk In"],
    ]);
    expect(JSON.stringify(users)).not.toContain("SECRET");
    expect((await getOwnerDb().accessDevice.findUniqueOrThrow({ where: { id: deviceA } })).operlogStamp).toBe("555");
  });

  it("turns a member's punch into a check-in at the device's location, at the punch time", async () => {
    const at = minutesAgo(1);
    firstPunchAt = at;
    expect((await upload("ATTLOG", `1\t${local(at)}\t0\t1\t0`, SERIAL, "1001")).text).toBe("OK");
    const checkIns = await getOwnerDb().checkIn.findMany({ where: { memberId: w.memberA.id } });
    expect(checkIns).toHaveLength(1);
    expect(checkIns[0]).toMatchObject({ method: "BIOMETRIC", result: "ALLOWED", locationId: locationA, recordedById: null });
    expect(checkIns[0].checkedInAt.getTime()).toBe(at.getTime());
    const punch = await getOwnerDb().devicePunch.findFirstOrThrow({ where: { deviceId: deviceA, pin: "1" } });
    expect(punch).toMatchObject({ outcome: "CHECKED_IN", verifyType: 1, checkInId: checkIns[0].id });
    const device = await getOwnerDb().accessDevice.findUniqueOrThrow({ where: { id: deviceA } });
    expect(device.attlogStamp).toBe("1001");
    expect(Math.abs(device.clockSkewSeconds!)).toBeLessThan(120);
  });

  it("ignores a resent batch, and counts a second punch within 2 minutes once", async () => {
    // Re-send exactly the punch from the test above (recomputing "a minute ago" only matched it
    // when both tests ran within the same second).
    const first = firstPunchAt;
    await upload("ATTLOG", `1\t${local(first)}\t0\t1\t0`);
    await upload("ATTLOG", `1\t${local(new Date(first.getTime() + 30_000))}\t0\t1\t0`);
    expect(await getOwnerDb().checkIn.count({ where: { memberId: w.memberA.id } })).toBe(1);
    expect(await getOwnerDb().devicePunch.count({ where: { deviceId: deviceA, pin: "1" } })).toBe(2);
    expect(await getOwnerDb().devicePunch.count({ where: { deviceId: deviceA, pin: "1", outcome: "DUPLICATE" } })).toBe(1);
  });

  it("records an expired member's punch as denied", async () => {
    const id = await member(2, "Ed", "expired");
    await upload("ATTLOG", `2\t${local(minutesAgo(2))}\t0\t15\t0`);
    const c = await getOwnerDb().checkIn.findFirstOrThrow({ where: { memberId: id } });
    expect(c).toMatchObject({ result: "DENIED_EXPIRED", method: "BIOMETRIC" });
  });

  it("keeps punches it can't use, with the reason", async () => {
    const future = new Date(Date.now() + 60 * 60_000);
    const old = new Date(Date.now() - 5 * 86_400_000);
    await upload("ATTLOG", [`77\t${local(minutesAgo(3))}\t0\t1`, `900001\t${local(minutesAgo(3))}\t0\t1`, `1\t${local(future)}\t0\t1`, `1\t${local(old)}\t0\t1`].join("\n"));
    const outcome = async (pin: string, at?: Date) => (await getOwnerDb().devicePunch.findFirstOrThrow({ where: { deviceId: deviceA, pin, ...(at ? { punchedAt: at } : {}) } })).outcome;
    expect(await outcome("77")).toBe("UNLINKED");
    expect(await outcome("900001")).toBe("STAFF");
    expect(await outcome("1", new Date(Math.floor(future.getTime() / 1000) * 1000))).toBe("FUTURE");
    expect(await outcome("1", new Date(Math.floor(old.getTime() / 1000) * 1000))).toBe("BEFORE_SETUP");
  });

  it("linking a device ID replays its unlinked punches as check-ins", async () => {
    const walkIn = await member(40, "Walker", "active");
    const listed = await listDevices(ownerA);
    expect(listed.unlinked.map((x) => x.pin)).toEqual(["77"]);
    expect((await linkPin(ownerA, { pin: "77", memberId: walkIn }, meta)).replayed).toBe(1);
    expect(await getOwnerDb().checkIn.count({ where: { memberId: walkIn, method: "BIOMETRIC", result: "ALLOWED" } })).toBe(1);
    expect((await listDevices(ownerA)).unlinked).toEqual([]);
    await upload("ATTLOG", `77\t${local(minutesAgo(0))}\t0\t1`);
    expect(await getOwnerDb().checkIn.count({ where: { memberId: walkIn } })).toBe(2);
    await expect(linkPin(ownerA, { pin: "77", memberId: w.memberA.id }, meta)).rejects.toThrow(/already linked/);
  });
});

describe("removing expired members from the door", () => {
  beforeEach(forceSync);

  it("removes an expired member, then adds them back after renewal", async () => {
    const ed = (await getOwnerDb().member.findFirstOrThrow({ where: { gymId: w.gymA.id, memberNumber: 2 } })).id;
    // Ed is on the device (he punched earlier). Alice is active and stays.
    const p = await poll();
    expect(p.text).toMatch(/^C:\d+:DATA DELETE USERINFO PIN=2$/);
    let access = await memberDeviceAccess(ownerA, ed);
    expect(access?.devices[0].user?.access).toBe("REMOVING");
    await answer(p.text);
    access = await memberDeviceAccess(ownerA, ed);
    expect(access).toMatchObject({ pin: "2", linked: false, devices: [{ name: "Main entrance", user: { access: "REMOVED" } }] });
    expect((await poll()).text).toBe("OK"); // nothing more to do (within the sync interval)

    // Renewal: added back, and flagged to enroll again.
    const today = localDate(new Date(), TZ);
    await getOwnerDb().membership.create({ data: { gymId: w.gymA.id, memberId: ed, planId: membershipPlanA, startDate: fromDateString(today), endDate: fromDateString(addDays(today, 30)), priceMinor: 100 } });
    await forceSync();
    const back = await poll();
    expect(back.text).toMatch(/^C:\d+:DATA UPDATE USERINFO PIN=2\tName=Ed Test\tPri=0\tGrp=1$/);
    await answer(back.text);
    expect((await memberDeviceAccess(ownerA, ed))?.devices[0].user).toMatchObject({ access: "ACTIVE", needsEnroll: true });
    // Their first punch afterwards proves they enrolled again.
    await upload("ATTLOG", `2\t${local(minutesAgo(0))}\t0\t1`);
    expect((await memberDeviceAccess(ownerA, ed))?.devices[0].user?.needsEnroll).toBe(false);
  });

  it("a refused removal is retried only after a day", async () => {
    const id = await member(3, "Fay", "expired");
    await upload("OPERLOG", "USER PIN=3\tName=Fay\tPri=0");
    const p = await poll();
    expect(p.text).toContain("DATA DELETE USERINFO PIN=3");
    await answer(p.text, -1004);
    expect((await memberDeviceAccess(ownerA, id))?.devices[0].user?.access).toBe("ACTIVE");
    await forceSync();
    expect((await poll()).text).toBe("OK");
  });

  it("holds a large batch of removals until an owner confirms it", async () => {
    for (let n = 10; n < 16; n++) {
      await member(n, `Old${n}`, "expired");
      await upload("OPERLOG", `USER PIN=${n}\tName=Old ${n}\tPri=0`);
    }
    expect((await poll()).text).toBe("OK");
    const device = await getOwnerDb().accessDevice.findUniqueOrThrow({ where: { id: deviceA } });
    expect(device.removalHeldCount).toBe(6);
    expect((await listDevices(ownerA)).devices.find((d) => d.id === deviceA)?.held).toHaveLength(6);

    const n = await generateGymNotifications(getOwnerDb(), w.gymA.id);
    expect(n.created).toBeGreaterThan(0);
    expect(await getOwnerDb().notification.count({ where: { gymId: w.gymA.id, type: "DEVICE_REVIEW" } })).toBeGreaterThan(0);

    expect((await approveRemovals(ownerA, { deviceId: deviceA }, meta)).removed).toBe(6);
    const p = await poll();
    expect(p.text.match(/DATA DELETE USERINFO/g)).toHaveLength(6);
    await answer(p.text);
    expect((await getOwnerDb().accessDevice.findUniqueOrThrow({ where: { id: deviceA } })).removalHeldAt).toBeNull();
  });

  it("gives up on commands the device never answers, after three tries", async () => {
    const id = await member(4, "Gus", "expired");
    await upload("OPERLOG", "USER PIN=4\tName=Gus\tPri=0");
    const first = await poll();
    expect(first.text).toContain("PIN=4");
    const db = getOwnerDb();
    for (let i = 0; i < 2; i++) {
      await db.deviceCommand.updateMany({ where: { deviceId: deviceA, pin: "4" }, data: { sentAt: new Date(Date.now() - 11 * 60_000) } });
      expect((await poll()).text).toContain("PIN=4");
    }
    await db.deviceCommand.updateMany({ where: { deviceId: deviceA, pin: "4" }, data: { sentAt: new Date(Date.now() - 11 * 60_000) } });
    expect((await poll()).text).toBe("OK");
    expect((await db.deviceCommand.findFirstOrThrow({ where: { deviceId: deviceA, pin: "4" } })).status).toBe("FAILED");
    expect((await memberDeviceAccess(ownerA, id))?.devices[0].user?.access).toBe("ACTIVE");
  });
});

describe("isolation", () => {
  it("a device context sees only its own gym, and writes only biometric check-ins at its location", async () => {
    const deviceB = (await getOwnerDb().accessDevice.findUniqueOrThrow({ where: { serialNumber: SERIAL_B } })).id;
    // Gym B's device claiming gym A: nothing.
    const leaked = await asApp({ gymId: w.gymA.id, deviceId: deviceB }, (tx) => tx.member.count());
    expect(leaked).toBe(0);
    // Its own gym: members readable, gym A's device rows not.
    await asApp({ gymId: w.gymB.id, deviceId: deviceB }, async (tx) => {
      expect(await tx.member.count()).toBe(1);
      expect(await tx.deviceCommand.count({ where: { deviceId: deviceA } })).toBe(0);
      expect(await tx.accessDevice.count()).toBe(1);
    });
    const locationB = (await getOwnerDb().location.findFirstOrThrow({ where: { gymId: w.gymB.id } })).id;
    await expect(
      asApp({ gymId: w.gymB.id, deviceId: deviceB }, (tx) => tx.checkIn.create({ data: { gymId: w.gymB.id, memberId: w.memberB.id, locationId: locationB, method: "QR", result: "ALLOWED" } }))
    ).rejects.toThrow();
    await asApp({ gymId: w.gymB.id, deviceId: deviceB }, (tx) =>
      tx.checkIn.create({ data: { gymId: w.gymB.id, memberId: w.memberB.id, locationId: locationB, method: "BIOMETRIC", result: "ALLOWED" }, select: { id: true } })
    );
    // A turned-off device loses its context.
    await getOwnerDb().accessDevice.update({ where: { id: deviceB }, data: { isActive: false } });
    expect(await asApp({ gymId: w.gymB.id, deviceId: deviceB }, (tx) => tx.member.count())).toBe(0);
    expect((await poll(SERIAL_B)).status).toBe(403);
  });

  it("staff of another gym can't see this gym's devices", async () => {
    const theirs = await listDevices(ownerB);
    expect(theirs.devices.map((d) => d.serialNumber)).toEqual([SERIAL_B]);
    expect(await memberDeviceAccess(ownerB, w.memberA.id)).toBeNull();
  });
});
