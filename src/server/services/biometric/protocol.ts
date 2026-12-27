import "server-only";
import {
  ACCESS_SYNC_INTERVAL_MS,
  clockSkewSeconds,
  COMMAND_MAX_ATTEMPTS,
  COMMAND_RESEND_AFTER_MS,
  commandLine,
  COMMANDS_PER_POLL,
  dailyUserQueryDue,
  ENROLL_ANSWER_MS,
  ENROLL_PICKUP_MS,
  FUTURE_TOLERANCE_MS,
  normalizeSerial,
  optionsReply,
  parseAttlog,
  parseCommandResults,
  parseFingerLines,
  parseUserLines,
  punchInstant,
} from "@/domain/biometric";
import { computeSubscriptionAccess, type GymStatus, type SubscriptionStatus } from "@/domain/subscription-access";
import { withAnonymous, withDevice, type Tx } from "@/server/db/context";
import { applyCommandOutcome, queueCommand, syncDeviceAccess } from "./access";
import { checkInFromPunch, resolvePins } from "./punches";

/**
 * The device side of the ADMS ("cloud server") protocol: what an eSSL terminal's calls to /iclock do.
 * Every call starts by admitting the device (registered, active, gym on a plan with devices and not
 * read-only, from the allowed IP if one is set) and then runs as that device (withDevice).
 * A device we don't admit gets no data; it keeps its punches and sends them again later.
 */

export type DeviceCall = { serial: string | null; ip: string | null };

type Admitted = { id: string; gymId: string; locationId: string; timezone: string; serial: string };

type LookupRow = {
  device_id: string;
  gym_id: string;
  location_id: string;
  allowed_ip: string | null;
  active: boolean;
  timezone: string;
  gym_status: GymStatus;
  sub_status: SubscriptionStatus | null;
  trial_ends_at: Date | null;
  period_end: Date | null;
  feature: boolean;
};

/** Punches more than a day older than the device's registration are history from before us. */
const BEFORE_SETUP_MS = 24 * 3_600_000;
const UPLOAD_TIMEOUT_MS = 60_000;

async function admit(call: DeviceCall, now: Date): Promise<Admitted | null> {
  const serial = normalizeSerial(call.serial);
  if (!serial) return null;
  const [row] = await withAnonymous((tx) => tx.$queryRaw<LookupRow[]>`SELECT * FROM app_device_lookup(${serial})`);
  if (!row || !row.active || !row.feature) return null;
  if (row.allowed_ip && row.allowed_ip !== call.ip) return null;
  const subscription = row.sub_status && row.period_end ? { status: row.sub_status, currentPeriodEnd: row.period_end, trialEndsAt: row.trial_ends_at } : null;
  if (!computeSubscriptionAccess(row.gym_status, subscription, now).writable) return null;
  return { id: row.device_id, gymId: row.gym_id, locationId: row.location_id, timezone: row.timezone, serial };
}

const asDevice = <T>(d: Admitted, fn: (tx: Tx) => Promise<T>, timeoutMs?: number) => withDevice({ gymId: d.gymId, deviceId: d.id }, fn, { timeoutMs });

/** "Ver 8.0.4.2-20210907,151,148,9021,192.168.1.20,…" sent with polls: firmware and user count. */
function deviceInfo(info: string | null): { firmware?: string; userCount?: number } {
  if (!info) return {};
  const [firmware, users] = info.split(",");
  const userCount = Number(users);
  return { firmware: firmware?.trim().slice(0, 80) || undefined, userCount: Number.isInteger(userCount) && userCount >= 0 ? userCount : undefined };
}

/** GET /iclock/cdata: the device starts up. Replies with its options; asks for its user list once. */
export async function deviceHello(call: DeviceCall, now = new Date()): Promise<string | null> {
  const d = await admit(call, now);
  if (!d) return null;
  return asDevice(d, async (tx) => {
    const device = await tx.accessDevice.update({
      where: { id: d.id },
      data: { lastSeenAt: now, lastIp: call.ip },
      select: { attlogStamp: true, operlogStamp: true, usersQueriedAt: true },
    });
    if (!device.usersQueriedAt) {
      await queueCommand(tx, d.gymId, d.id, { kind: "QUERY_USERS" });
      await tx.accessDevice.update({ where: { id: d.id }, data: { usersQueriedAt: now }, select: { id: true } });
    }
    return optionsReply(d.serial, { attlog: device.attlogStamp, operlog: device.operlogStamp });
  });
}

/** POST /iclock/cdata?table=…: punches (ATTLOG) or user changes (OPERLOG, or the user list we asked for). */
export async function deviceUpload(call: DeviceCall & { table: string | null; stamp: string | null; body: string }, now = new Date()): Promise<string | null> {
  const d = await admit(call, now);
  if (!d) return null;
  const table = (call.table ?? "").toUpperCase();
  const stamp = call.stamp && /^\d{1,20}$/.test(call.stamp) ? call.stamp : null;
  return asDevice(
    d,
    async (tx) => {
      await tx.accessDevice.update({ where: { id: d.id }, data: { lastSeenAt: now, lastIp: call.ip }, select: { id: true } });
      if (table === "ATTLOG") {
        await recordPunches(tx, d, call.body, now);
        if (stamp) await tx.accessDevice.update({ where: { id: d.id }, data: { attlogStamp: stamp }, select: { id: true } });
      } else if (table === "OPERLOG" || table === "USERINFO" || table === "USER") {
        await recordUsers(tx, d, call.body, now);
        if (stamp && table === "OPERLOG") await tx.accessDevice.update({ where: { id: d.id }, data: { operlogStamp: stamp }, select: { id: true } });
      }
      // Anything else (photos, templates, options) is acknowledged and dropped.
      return "OK";
    },
    UPLOAD_TIMEOUT_MS
  );
}

async function recordPunches(tx: Tx, d: Admitted, body: string, now: Date) {
  const punches = parseAttlog(body).punches.flatMap((p) => {
    const at = punchInstant(p.local, d.timezone);
    return at ? [{ ...p, at }] : [];
  });
  if (punches.length === 0) return;

  const times = punches.map((p) => p.at.getTime());
  const seen = new Set(
    (
      await tx.devicePunch.findMany({
        where: { gymId: d.gymId, deviceId: d.id, punchedAt: { gte: new Date(Math.min(...times)), lte: new Date(Math.max(...times)) } },
        select: { pin: true, punchedAt: true },
      })
    ).map((p) => `${p.pin}|${p.punchedAt.getTime()}`)
  );
  const { createdAt } = await tx.accessDevice.findUniqueOrThrow({ where: { id: d.id }, select: { createdAt: true } });
  const owners = await resolvePins(tx, d.gymId, punches.map((p) => p.pin));
  const device = { id: d.id, locationId: d.locationId, timezone: d.timezone };
  let latest: Date | null = null;

  for (const p of punches) {
    const key = `${p.pin}|${p.at.getTime()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const owner = owners.get(p.pin) ?? { kind: "none" as const };
    let outcome: "CHECKED_IN" | "DENIED" | "DUPLICATE" | "UNLINKED" | "STAFF" | "FUTURE" | "BEFORE_SETUP";
    let memberId: string | null = null;
    let checkInId: string | null = null;
    if (p.at.getTime() > now.getTime() + FUTURE_TOLERANCE_MS) outcome = "FUTURE";
    else if (p.at.getTime() < createdAt.getTime() - BEFORE_SETUP_MS) outcome = "BEFORE_SETUP";
    else if (owner.kind === "staff") outcome = "STAFF";
    else if (owner.kind !== "member" || owner.member.deleted) outcome = "UNLINKED";
    else {
      memberId = owner.member.id;
      ({ outcome, checkInId } = await checkInFromPunch(tx, d.gymId, device, owner.member, p.at));
    }
    await tx.devicePunch.create({ data: { gymId: d.gymId, deviceId: d.id, pin: p.pin, punchedAt: p.at, verifyType: p.verify, outcome, memberId, checkInId }, select: { id: true } });
    if (outcome === "FUTURE") continue;

    // A punch proves the person is on the device and enrolled.
    await tx.deviceUser.upsert({
      where: { deviceId_pin: { deviceId: d.id, pin: p.pin } },
      create: { gymId: d.gymId, deviceId: d.id, pin: p.pin, lastPunchAt: p.at },
      update: { lastPunchAt: p.at, needsEnroll: false },
      select: { id: true },
    });
    await tx.deviceUser.updateMany({ where: { gymId: d.gymId, deviceId: d.id, pin: p.pin, access: "REMOVED" }, data: { access: "ACTIVE", removedAt: null } });
    if (!latest || p.at > latest) latest = p.at;
  }

  if (latest) {
    const skew = punches.length === 1 ? clockSkewSeconds(latest, now) : null;
    const current = await tx.accessDevice.findUniqueOrThrow({ where: { id: d.id }, select: { lastPunchAt: true } });
    await tx.accessDevice.update({
      where: { id: d.id },
      data: { ...(!current.lastPunchAt || latest > current.lastPunchAt ? { lastPunchAt: latest } : {}), ...(skew !== null ? { clockSkewSeconds: skew } : {}) },
      select: { id: true },
    });
  }
}

/**
 * Users the device listed (its user list, or a user changed on it): name, group, admin flag, when
 * seen, and the finger slots from FP lines (PIN and FID only). A user moved between groups by hand
 * on the device takes the state the group says (back in only in the normal group); the next sync
 * then decides again.
 */
async function recordUsers(tx: Tx, d: Admitted, body: string, now: Date) {
  const { blockGroup, allowGroup } = await tx.accessDevice.findUniqueOrThrow({ where: { id: d.id }, select: { blockGroup: true, allowGroup: true } });
  for (const u of parseUserLines(body).users) {
    const where = { deviceId_pin: { deviceId: d.id, pin: u.pin } };
    const existing = await tx.deviceUser.findUnique({ where, select: { access: true } });
    const inBlocked = u.grp === null ? null : blockGroup !== null && u.grp === blockGroup;
    const listed = { name: u.name, isAdmin: u.isAdmin, seenAt: now, ...(u.grp !== null ? { grp: u.grp } : {}) };
    if (!existing) {
      await tx.deviceUser.create({ data: { gymId: d.gymId, deviceId: d.id, pin: u.pin, ...listed, access: inBlocked ? "BLOCKED" : "ACTIVE" }, select: { id: true } });
      continue;
    }
    let access = existing.access;
    const wasRemoved = access === "REMOVED";
    // Someone added back on the device by hand is on it again.
    if (wasRemoved) access = inBlocked ? "BLOCKED" : "ACTIVE";
    // Only the normal group lets them in: a blocked user listed in an earlier blocked group number is still kept out.
    else if (access === "BLOCKED" && u.grp !== null && u.grp === allowGroup) access = "ACTIVE";
    else if (access === "ACTIVE" && inBlocked === true) access = "BLOCKED";
    await tx.deviceUser.update({ where, data: { ...listed, access, ...(wasRemoved ? { removedAt: null } : {}) }, select: { id: true } });
  }
  for (const f of parseFingerLines(body)) {
    const where = { deviceId_pin: { deviceId: d.id, pin: f.pin } };
    const user = await tx.deviceUser.findUnique({ where, select: { fingerIds: true } });
    if (!user) {
      await tx.deviceUser.create({ data: { gymId: d.gymId, deviceId: d.id, pin: f.pin, fingerIds: [f.fid], seenAt: now }, select: { id: true } });
    } else if (!user.fingerIds.includes(f.fid)) {
      await tx.deviceUser.update({ where, data: { fingerIds: [...user.fingerIds, f.fid].sort((a, b) => a - b) }, select: { id: true } });
    }
  }
}

/**
 * GET /iclock/getrequest: the device polls (every ~10 s). Brings door access in line with
 * memberships (every 2 minutes at most), then hands over waiting commands.
 */
export async function devicePoll(call: DeviceCall & { info: string | null }, now = new Date()): Promise<string | null> {
  const d = await admit(call, now);
  if (!d) return null;
  return asDevice(
    d,
    async (tx) => {
      const device = await tx.accessDevice.update({
        where: { id: d.id },
        data: { lastSeenAt: now, lastIp: call.ip, ...deviceInfo(call.info) },
        select: { accessSyncedAt: true, removeExpired: true, removeGraceDays: true, removalApprovedAt: true, removalHeldAt: true, blockGroup: true, allowGroup: true, usersQueriedAt: true },
      });
      const { usersQueriedAt, ...syncSettings } = device;
      if (!device.accessSyncedAt || now.getTime() - device.accessSyncedAt.getTime() >= ACCESS_SYNC_INTERVAL_MS) {
        await syncDeviceAccess(tx, d.gymId, { id: d.id, timezone: d.timezone, ...syncSettings }, now);
      }

      // Once a day the device lists its users again, so changes made on it by hand are seen.
      if (dailyUserQueryDue(usersQueriedAt, now, d.timezone)) {
        const waiting = await tx.deviceCommand.count({ where: { gymId: d.gymId, deviceId: d.id, kind: "QUERY_USERS", status: { in: ["QUEUED", "SENT"] } } });
        if (!waiting) await queueCommand(tx, d.gymId, d.id, { kind: "QUERY_USERS" });
        await tx.accessDevice.update({ where: { id: d.id }, data: { usersQueriedAt: now }, select: { id: true } });
      }

      // An enroll screen must never open long after someone asked for it: requests the device
      // didn't pick up in time, or took and never answered, are dropped and never sent again.
      await tx.deviceCommand.updateMany({
        where: {
          gymId: d.gymId,
          deviceId: d.id,
          kind: "ENROLL_FINGER",
          OR: [
            { status: "QUEUED", createdAt: { lt: new Date(now.getTime() - ENROLL_PICKUP_MS) } },
            { status: "SENT", sentAt: { lt: new Date(now.getTime() - ENROLL_ANSWER_MS) } },
          ],
        },
        data: { status: "FAILED", doneAt: now },
      });

      // Commands sent three times without an answer are given up.
      const resendBefore = new Date(now.getTime() - COMMAND_RESEND_AFTER_MS);
      const abandoned = await tx.deviceCommand.findMany({
        where: { gymId: d.gymId, deviceId: d.id, status: "SENT", sentAt: { lt: resendBefore }, attempts: { gte: COMMAND_MAX_ATTEMPTS } },
        select: { id: true, kind: true, pin: true, grp: true, fid: true, sentAt: true },
      });
      for (const c of abandoned) {
        await tx.deviceCommand.update({ where: { id: c.id }, data: { status: "FAILED", doneAt: now }, select: { id: true } });
        await applyCommandOutcome(tx, d.gymId, d.id, c, false, now);
      }

      const due = await tx.deviceCommand.findMany({
        where: {
          gymId: d.gymId,
          deviceId: d.id,
          OR: [{ status: "QUEUED" }, { status: "SENT", kind: { not: "ENROLL_FINGER" }, sentAt: { lt: resendBefore }, attempts: { lt: COMMAND_MAX_ATTEMPTS } }],
        },
        orderBy: { seq: "asc" },
        take: COMMANDS_PER_POLL,
        select: { id: true, seq: true, kind: true, pin: true, name: true, grp: true, fid: true },
      });
      if (due.length === 0) return "OK";
      await tx.deviceCommand.updateMany({ where: { id: { in: due.map((c) => c.id) } }, data: { status: "SENT", sentAt: now, attempts: { increment: 1 } } });
      return due.map((c) => commandLine(c.seq, c)).join("\n");
    },
    UPLOAD_TIMEOUT_MS
  );
}

/** POST /iclock/devicecmd: results of commands, `ID=12&Return=0&CMD=…` per line. */
export async function deviceResults(call: DeviceCall & { body: string }, now = new Date()): Promise<string | null> {
  const d = await admit(call, now);
  if (!d) return null;
  return asDevice(d, async (tx) => {
    await tx.accessDevice.update({ where: { id: d.id }, data: { lastSeenAt: now, lastIp: call.ip }, select: { id: true } });
    for (const r of parseCommandResults(call.body)) {
      const cmd = await tx.deviceCommand.findUnique({
        where: { deviceId_seq: { deviceId: d.id, seq: r.seq } },
        select: { id: true, gymId: true, status: true, kind: true, pin: true, grp: true, fid: true, sentAt: true },
      });
      if (!cmd || cmd.gymId !== d.gymId || cmd.status === "DONE" || cmd.status === "FAILED") continue;
      const ok = r.returnCode === 0;
      await tx.deviceCommand.update({ where: { id: cmd.id }, data: { status: ok ? "DONE" : "FAILED", returnCode: r.returnCode, doneAt: now }, select: { id: true } });
      await applyCommandOutcome(tx, d.gymId, d.id, cmd, ok, now);
    }
    return "OK";
  });
}
