import "server-only";
import type { z } from "zod";
import {
  DEVICE_READY_MS,
  deviceStatus,
  doorDecision,
  ENROLL_ANSWER_MS,
  ENROLL_PICKUP_MS,
  enrollmentView,
  freeFingerId,
  memberPin,
  STAFF_PIN_BASE,
  type DoorOverride,
} from "@/domain/biometric";
import { evaluateCheckIn } from "@/domain/checkin";
import { localDate } from "@/domain/dates";
import type { deviceActiveSchema, deviceIdSchema, deviceSchema, doorAccessSchema, enrollSchema, enrollStatusSchema, linkPinSchema, unlinkPinSchema } from "@/lib/validation/biometric";
import { recordAudit } from "@/server/audit/tenant-audit";
import { ConflictError, FeatureNotInPlanError, NotFoundError, ValidationError } from "@/server/errors";
import type { Tx } from "@/server/db/context";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, assertWritable, hasPermission, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { endedOn, planDeviceAccess, queueCommand, syncDeviceAccess } from "./access";
import { checkInFromPunch, membershipsOf, resolvePins } from "./punches";

/** The owner side of biometric devices: Settings → Devices, linking PINs, the member page. */

const NOT_IN_PLAN = "Fingerprint and face attendance isn't included in your plan.";
/** Linking a PIN turns its unlinked punches from this far back into check-ins. */
const REPLAY_DAYS = 30;

export function biometricAvailable(ctx: Pick<TenantContext, "plan">): boolean {
  return !!ctx.plan?.features.biometricDevices;
}

function guard(ctx: TenantContext, write: boolean) {
  assertCan(ctx, "settings.manage");
  if (!biometricAvailable(ctx)) throw new FeatureNotInPlanError(NOT_IN_PLAN);
  if (write) assertWritable(ctx);
}

const deviceSelect = {
  id: true,
  name: true,
  serialNumber: true,
  locationId: true,
  allowedIp: true,
  removeExpired: true,
  removeGraceDays: true,
  blockGroup: true,
  allowGroup: true,
  removalHeldAt: true,
  removalHeldCount: true,
  removalApprovedAt: true,
  firmware: true,
  userCount: true,
  lastSeenAt: true,
  lastIp: true,
  lastPunchAt: true,
  clockSkewSeconds: true,
  isActive: true,
  createdAt: true,
  location: { select: { name: true } },
} as const;

/** Devices with their status, removals waiting for confirmation, and device users nobody is linked to. */
export async function listDevices(ctx: TenantContext, now = new Date()) {
  guard(ctx, false);
  return inTenant(ctx, async (tx) => {
    const rows = await tx.accessDevice.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }], select: deviceSelect });
    const devices = [];
    for (const d of rows) {
      const [onDevice, removed, blocked, needsEnroll, pending] = await Promise.all([
        tx.deviceUser.count({ where: { deviceId: d.id, access: { in: ["ACTIVE", "RESTORING", "REMOVING", "BLOCKING", "BLOCKED", "UNBLOCKING"] } } }),
        tx.deviceUser.count({ where: { deviceId: d.id, access: "REMOVED" } }),
        tx.deviceUser.count({ where: { deviceId: d.id, access: "BLOCKED" } }),
        tx.deviceUser.count({ where: { deviceId: d.id, needsEnroll: true } }),
        tx.deviceCommand.count({ where: { deviceId: d.id, status: { in: ["QUEUED", "SENT"] } } }),
      ]);
      const plan = d.removalHeldAt ? await planDeviceAccess(tx, ctx.gym.id, { ...d, timezone: ctx.gym.timezone }, now) : null;
      const held = plan ? [...plan.block, ...plan.remove].map((r) => ({ name: r.name, pin: r.pin, memberId: r.memberId })) : [];
      devices.push({ ...d, status: d.isActive ? deviceStatus(d.lastSeenAt, now) : ("off" as const), counts: { onDevice, removed, blocked, needsEnroll, pending }, held });
    }

    // Device users whose PIN matches nobody (staff PINs are part 2 and listed separately there).
    const users = await tx.deviceUser.findMany({ orderBy: { pin: "asc" }, select: { pin: true, name: true, lastPunchAt: true, device: { select: { name: true } } } });
    const owners = await resolvePins(tx, ctx.gym.id, users.map((u) => u.pin));
    const unlinkedMap = new Map<string, { pin: string; name: string; devices: string[]; lastPunchAt: Date | null }>();
    for (const u of users) {
      const owner = owners.get(u.pin);
      if (owner?.kind !== "none" || Number(u.pin) >= STAFF_PIN_BASE) continue;
      const entry = unlinkedMap.get(u.pin) ?? { pin: u.pin, name: u.name, devices: [], lastPunchAt: null };
      entry.devices.push(u.device.name);
      if (!entry.name) entry.name = u.name;
      if (u.lastPunchAt && (!entry.lastPunchAt || u.lastPunchAt > entry.lastPunchAt)) entry.lastPunchAt = u.lastPunchAt;
      unlinkedMap.set(u.pin, entry);
    }
    const links = await tx.biometricLink.findMany({ orderBy: { pin: "asc" }, select: { pin: true, member: { select: { id: true, firstName: true, lastName: true, memberNumber: true } } } });
    const locations = await tx.location.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
    return { devices, unlinked: [...unlinkedMap.values()], links, locations };
  });
}

export async function saveDevice(ctx: TenantContext, input: z.infer<typeof deviceSchema>, meta: RequestMeta) {
  guard(ctx, true);
  return inTenant(ctx, async (tx) => {
    const location = await tx.location.findFirst({ where: { id: input.locationId, isActive: true }, select: { id: true } });
    if (!location) throw new ValidationError("Choose a location.", { locationId: ["Choose a location."] });
    const settings = {
      name: input.name,
      locationId: input.locationId,
      allowedIp: input.allowedIp,
      removeExpired: input.removeExpired,
      removeGraceDays: input.removeGraceDays,
      blockGroup: input.blockGroup,
      allowGroup: input.allowGroup,
    };

    if (input.deviceId) {
      const found = await tx.accessDevice.findUnique({
        where: { id: input.deviceId },
        select: { serialNumber: true, name: true, locationId: true, allowedIp: true, removeExpired: true, removeGraceDays: true, blockGroup: true, allowGroup: true },
      });
      if (!found) throw new NotFoundError("Device not found.");
      const { serialNumber, ...before } = found;
      if (serialNumber !== input.serialNumber) throw new ValidationError("The serial number can't be changed. Add the new device instead.", { serialNumber: ["The serial number can't be changed."] });
      // Settings changed: compare with memberships again on the device's next poll.
      await tx.accessDevice.update({ where: { id: input.deviceId }, data: { ...settings, accessSyncedAt: null }, select: { id: true } });
      await recordAudit(tx, ctx, { action: "device.update", entityType: "AccessDevice", entityId: input.deviceId, changes: { before, after: settings } }, meta);
      return { deviceId: input.deviceId };
    }

    // Serial numbers are unique across all gyms; this check runs as the owner-only lookup.
    const [taken] = await tx.$queryRaw<{ device_id: string }[]>`SELECT device_id FROM app_device_lookup(${input.serialNumber})`;
    if (taken) throw new ConflictError("This serial number is already registered. Check it on the device under System info, or contact support.");
    const created = await tx.accessDevice.create({ data: { gymId: ctx.gym.id, serialNumber: input.serialNumber, ...settings }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "device.create", entityType: "AccessDevice", entityId: created.id, changes: { serialNumber: input.serialNumber, ...settings } }, meta);
    return { deviceId: created.id };
  });
}

export async function setDeviceActive(ctx: TenantContext, input: z.infer<typeof deviceActiveSchema>, meta: RequestMeta) {
  guard(ctx, true);
  return inTenant(ctx, async (tx) => {
    const found = await tx.accessDevice.findUnique({ where: { id: input.deviceId }, select: { isActive: true } });
    if (!found) throw new NotFoundError("Device not found.");
    if (found.isActive === input.active) return { changed: false };
    await tx.accessDevice.update({ where: { id: input.deviceId }, data: { isActive: input.active, accessSyncedAt: null }, select: { id: true } });
    await recordAudit(tx, ctx, { action: input.active ? "device.enable" : "device.disable", entityType: "AccessDevice", entityId: input.deviceId }, meta);
    return { changed: true };
  });
}

/** The owner confirms a large batch of blocks and removals that was held back; it's queued right away. */
export async function approveRemovals(ctx: TenantContext, input: z.infer<typeof deviceIdSchema>, meta: RequestMeta, now = new Date()) {
  guard(ctx, true);
  return inTenant(ctx, async (tx) => {
    const device = await tx.accessDevice.findUnique({
      where: { id: input.deviceId },
      select: { id: true, removeExpired: true, removeGraceDays: true, removalHeldAt: true, blockGroup: true, allowGroup: true },
    });
    if (!device) throw new NotFoundError("Device not found.");
    const result = await syncDeviceAccess(tx, ctx.gym.id, { ...device, timezone: ctx.gym.timezone, removalApprovedAt: now }, now);
    await recordAudit(tx, ctx, { action: "device.removals_approved", entityType: "AccessDevice", entityId: device.id, changes: { removed: result.removed, blocked: result.blocked } }, meta);
    return result;
  });
}

/** Ask the device for its full user list again (after people were added or deleted on it by hand). */
export async function refreshDeviceUsers(ctx: TenantContext, input: z.infer<typeof deviceIdSchema>) {
  guard(ctx, true);
  return inTenant(ctx, async (tx) => {
    const device = await tx.accessDevice.findUnique({ where: { id: input.deviceId }, select: { id: true } });
    if (!device) throw new NotFoundError("Device not found.");
    const waiting = await tx.deviceCommand.count({ where: { deviceId: device.id, kind: "QUERY_USERS", status: { in: ["QUEUED", "SENT"] } } });
    if (!waiting) await queueCommand(tx, ctx.gym.id, device.id, { kind: "QUERY_USERS" });
    return { queued: true };
  });
}

/**
 * Link a PIN that doesn't follow the numbering rule to a member. Their punches from the last 30
 * days that matched nobody become check-ins now.
 */
export async function linkPin(ctx: TenantContext, input: z.infer<typeof linkPinSchema>, meta: RequestMeta) {
  guard(ctx, true);
  return inTenant(ctx, async (tx) => {
    const member = await tx.member.findFirst({ where: { id: input.memberId, deletedAt: null }, select: { id: true, firstName: true, lastName: true, memberNumber: true, doorAccess: true } });
    if (!member) throw new NotFoundError("Member not found.");
    const byPin = await tx.biometricLink.findUnique({ where: { gymId_pin: { gymId: ctx.gym.id, pin: input.pin } }, select: { id: true } });
    if (byPin) throw new ConflictError(`Device ID ${input.pin} is already linked. Unlink it first.`);
    const byMember = await tx.biometricLink.findUnique({ where: { gymId_memberId: { gymId: ctx.gym.id, memberId: member.id } }, select: { pin: true } });
    if (byMember) throw new ConflictError(`${member.firstName} ${member.lastName} is already linked to device ID ${byMember.pin}.`);
    await tx.biometricLink.create({ data: { gymId: ctx.gym.id, pin: input.pin, memberId: member.id, createdById: ctx.staffId }, select: { id: true } });

    const since = new Date(Date.now() - REPLAY_DAYS * 86_400_000);
    const punches = await tx.devicePunch.findMany({
      where: { pin: input.pin, outcome: "UNLINKED", punchedAt: { gte: since } },
      orderBy: { punchedAt: "asc" },
      select: { id: true, punchedAt: true, device: { select: { id: true, locationId: true } } },
    });
    const pinMember = { id: member.id, name: `${member.firstName} ${member.lastName}`, deleted: false, doorAccess: member.doorAccess };
    for (const p of punches) {
      const r = await checkInFromPunch(tx, ctx.gym.id, { ...p.device, timezone: ctx.gym.timezone }, pinMember, p.punchedAt);
      await tx.devicePunch.update({ where: { id: p.id }, data: { outcome: r.outcome, memberId: member.id, checkInId: r.checkInId }, select: { id: true } });
    }
    await recordAudit(tx, ctx, { action: "device.pin_link", entityType: "Member", entityId: member.id, changes: { pin: input.pin, replayedPunches: punches.length } }, meta);
    return { replayed: punches.length };
  });
}

export async function unlinkPin(ctx: TenantContext, input: z.infer<typeof unlinkPinSchema>, meta: RequestMeta) {
  guard(ctx, true);
  return inTenant(ctx, async (tx) => {
    const link = await tx.biometricLink.findUnique({ where: { gymId_pin: { gymId: ctx.gym.id, pin: input.pin } }, select: { id: true, memberId: true } });
    if (!link) throw new NotFoundError("That device ID isn't linked.");
    await tx.biometricLink.delete({ where: { id: link.id }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "device.pin_unlink", entityType: "Member", entityId: link.memberId, changes: { pin: input.pin } }, meta);
    return { unlinked: true };
  });
}

// ── Enrolling from the member page, and door overrides ──

/** How long a finished enrollment still shows on the member's card. */
const ENROLL_SHOWN_MS = 10 * 60_000;

type EnrollRow = { status: "QUEUED" | "SENT" | "DONE" | "FAILED"; returnCode: number | null; sentAt: Date | null; createdAt: Date };

/**
 * An enroll request as it stands now. The device drops stale requests only when it polls, so one
 * on a device that went quiet is shown as failed here once its time is up.
 */
function enrollNow(c: EnrollRow, now: Date) {
  const stale =
    (c.status === "QUEUED" && now.getTime() - c.createdAt.getTime() > ENROLL_PICKUP_MS) ||
    (c.status === "SENT" && !!c.sentAt && now.getTime() - c.sentAt.getTime() > ENROLL_ANSWER_MS);
  return enrollmentView(stale ? { ...c, status: "FAILED" } : c, now);
}

const isReady = (lastSeenAt: Date | null, now: Date) => !!lastSeenAt && now.getTime() - lastSeenAt.getTime() <= DEVICE_READY_MS;

function enrollGuard(ctx: TenantContext) {
  assertCan(ctx, "checkin.perform");
  if (!biometricAvailable(ctx)) throw new FeatureNotInPlanError(NOT_IN_PLAN);
}

/**
 * Staff press "Add fingerprint": the member is written to the device (unless they're on it) and the
 * device opens its enroll screen for the next free finger slot. Members who are kept out go into
 * the blocked group; a device that can only remove refuses them, as it would delete them again.
 */
export async function startEnrollment(ctx: TenantContext, input: z.infer<typeof enrollSchema>, meta: RequestMeta, now = new Date()) {
  enrollGuard(ctx);
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    // One enrollment at a time per device: lock it before looking for one in progress.
    await tx.$queryRaw`SELECT id FROM "AccessDevice" WHERE id = ${input.deviceId} FOR UPDATE`;
    const device = await tx.accessDevice.findFirst({
      where: { id: input.deviceId, isActive: true },
      select: { id: true, lastSeenAt: true, blockGroup: true, allowGroup: true, removeExpired: true, removeGraceDays: true },
    });
    if (!device) throw new NotFoundError("Device not found.");
    const member = await tx.member.findFirst({
      where: { id: input.memberId, deletedAt: null },
      select: { id: true, firstName: true, lastName: true, memberNumber: true, prospect: true, doorAccess: true, biometricLinks: { select: { pin: true } } },
    });
    if (!member) throw new NotFoundError("Member not found.");
    if (member.prospect) throw new ValidationError("Make them a member before adding a fingerprint.");
    const pin = member.biometricLinks[0]?.pin ?? memberPin(member.memberNumber);
    if (Number(pin) >= STAFF_PIN_BASE) throw new ValidationError(`Device IDs from ${STAFF_PIN_BASE} up are for staff. Link this member to another device ID first.`);
    // A device ID linked by hand to someone else (their old ID) is theirs, even if it equals this member's number.
    const takenBy = await pinTakenBy(tx, ctx.gym.id, pin, member.id);
    if (takenBy) throw new ValidationError(`Device ID ${pin} is linked to ${takenBy}. Add ${member.firstName} on the device under a free user ID, then link it to them under Settings → Devices.`);

    // One enroll screen at a time on a device. Pressing again for the same member returns theirs.
    const pending = await tx.deviceCommand.findFirst({
      where: {
        deviceId: device.id,
        kind: "ENROLL_FINGER",
        OR: [
          { status: "QUEUED", createdAt: { gte: new Date(now.getTime() - ENROLL_PICKUP_MS) } },
          { status: "SENT", sentAt: { gte: new Date(now.getTime() - ENROLL_ANSWER_MS) } },
        ],
      },
      select: { id: true, pin: true, fid: true, grp: true },
    });
    if (pending?.pin === pin) return { commandId: pending.id, fid: pending.fid ?? 0, blocked: false };
    if (pending) throw new ConflictError("The device is busy with another enrollment. Try again in a minute.");
    if (!isReady(device.lastSeenAt, now)) throw new ConflictError("The device looks offline. Check it's on and connected, then try again.");

    const records = (await membershipsOf(tx, ctx.gym.id, [member.id])).get(member.id) ?? [];
    const today = localDate(now, ctx.gym.timezone);
    const decision = doorDecision({
      removeExpired: device.removeExpired,
      blockMode: device.blockGroup !== null,
      deleted: false,
      override: member.doorAccess,
      result: evaluateCheckIn(records, today).result,
      endedOn: endedOn(records),
      today,
      graceDays: device.removeGraceDays,
    });
    if (decision !== "in" && device.blockGroup === null) {
      throw new ValidationError(
        member.doorAccess === "BLOCKED"
          ? "This member is blocked at the door. Set their door access back to automatic first."
          : "Renew their membership first. This device removes members whose plan has ended."
      );
    }
    const blocked = decision !== "in";

    const where = { deviceId_pin: { deviceId: device.id, pin } };
    const user = await tx.deviceUser.findUnique({ where, select: { access: true, fingerIds: true } });
    const fid = freeFingerId(user?.fingerIds ?? []);
    if (fid === null) throw new ValidationError("All 10 finger slots are used on this device.");
    if (!user || user.access === "REMOVED" || user.access === "REMOVING") {
      const grp = blocked && device.blockGroup !== null ? device.blockGroup : device.allowGroup;
      await queueCommand(tx, ctx.gym.id, device.id, { kind: "ADD_USER", pin, name: `${member.firstName} ${member.lastName}`, grp });
    }
    const cmd = await queueCommand(tx, ctx.gym.id, device.id, { kind: "ENROLL_FINGER", pin, fid });
    await recordAudit(tx, ctx, { action: "device.enroll_start", entityType: "Member", entityId: member.id, changes: { deviceId: device.id, pin, fid } }, meta);
    return { commandId: cmd.id, fid, blocked };
  });
}

/** Where an enrollment stands, for the member page while it waits (read-only). */
export async function enrollmentStatus(ctx: TenantContext, input: z.infer<typeof enrollStatusSchema>, now = new Date()) {
  enrollGuard(ctx);
  return inTenant(ctx, async (tx) => {
    const cmd = await tx.deviceCommand.findFirst({ where: { id: input.commandId, kind: "ENROLL_FINGER" }, select: { status: true, returnCode: true, sentAt: true, createdAt: true } });
    if (!cmd) throw new NotFoundError("That enrollment wasn't found.");
    return enrollNow(cmd, now);
  });
}

/** Owners and managers override the door for one member on every device: always allow, or block now. */
export async function setDoorAccess(ctx: TenantContext, input: z.infer<typeof doorAccessSchema>, meta: RequestMeta, now = new Date()) {
  assertCan(ctx, "members.edit");
  if (!biometricAvailable(ctx)) throw new FeatureNotInPlanError(NOT_IN_PLAN);
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    const member = await tx.member.findFirst({ where: { id: input.memberId, deletedAt: null }, select: { id: true, doorAccess: true, doorAccessNote: true } });
    if (!member) throw new NotFoundError("Member not found.");
    const note = input.access === "AUTO" ? null : input.note;
    if (member.doorAccess === input.access && member.doorAccessNote === note) return { changed: false };
    await tx.member.update({ where: { id: member.id }, data: { doorAccess: input.access, doorAccessNote: note, doorAccessSetAt: now }, select: { id: true } });
    // Every device applies it at its next call instead of within the usual 2 minutes.
    await tx.accessDevice.updateMany({ where: { isActive: true }, data: { accessSyncedAt: null } });
    await recordAudit(
      tx,
      ctx,
      { action: "member.door_access", entityType: "Member", entityId: member.id, changes: { before: { access: member.doorAccess, note: member.doorAccessNote }, after: { access: input.access, note } } },
      meta
    );
    return { changed: true };
  });
}

/** The name of another member a device ID belongs to (through a link), or null when it is free or theirs. */
async function pinTakenBy(tx: Tx, gymId: string, pin: string, memberId: string): Promise<string | null> {
  const owner = (await resolvePins(tx, gymId, [pin])).get(pin);
  return owner?.kind === "member" && owner.member.id !== memberId ? owner.member.name : null;
}

export type MemberDeviceAccess = NonNullable<Awaited<ReturnType<typeof memberDeviceAccess>>>;

/**
 * The member page's "Fingerprint" card: their device ID, the owner's door override, and for each
 * active device whether they're on it, blocked, how many fingers, and the latest enrollment.
 * Null when the gym has no devices.
 */
export async function memberDeviceAccess(ctx: TenantContext, memberId: string, now = new Date()) {
  if (!biometricAvailable(ctx) || !hasPermission(ctx, "members.view")) return null;
  return inTenant(ctx, async (tx) => {
    const devices = await tx.accessDevice.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, lastSeenAt: true, blockGroup: true } });
    if (!devices.length) return null;
    const member = await tx.member.findUnique({ where: { id: memberId }, select: { memberNumber: true, doorAccess: true, doorAccessNote: true, biometricLinks: { select: { pin: true } } } });
    if (!member) return null;
    const link = member.biometricLinks[0]?.pin ?? null;
    const pin = link ?? memberPin(member.memberNumber);
    const takenBy = await pinTakenBy(tx, ctx.gym.id, pin, memberId);
    const ids = takenBy ? [] : devices.map((d) => d.id);
    const users = await tx.deviceUser.findMany({
      where: { pin, deviceId: { in: ids } },
      select: { deviceId: true, access: true, needsEnroll: true, fingerIds: true, lastPunchAt: true, removedAt: true },
    });
    const enrolls = await tx.deviceCommand.findMany({
      where: { pin, kind: "ENROLL_FINGER", deviceId: { in: ids }, createdAt: { gte: new Date(now.getTime() - ENROLL_SHOWN_MS) } },
      orderBy: { createdAt: "desc" },
      select: { id: true, deviceId: true, status: true, returnCode: true, sentAt: true, createdAt: true },
    });
    return {
      pin,
      linked: link !== null,
      /** Someone else's device ID: their rows aren't shown and enrolling is refused. */
      takenBy,
      door: { access: member.doorAccess as DoorOverride, note: member.doorAccessNote },
      devices: devices.map((d) => {
        const u = users.find((x) => x.deviceId === d.id);
        const e = enrolls.find((x) => x.deviceId === d.id);
        return {
          deviceId: d.id,
          name: d.name,
          ready: isReady(d.lastSeenAt, now),
          blockMode: d.blockGroup !== null,
          user: u ? { access: u.access, needsEnroll: u.needsEnroll, fingers: u.fingerIds.length, lastPunchAt: u.lastPunchAt, removedAt: u.removedAt } : null,
          enrollment: e ? { commandId: e.id, ...enrollNow(e, now) } : null,
        };
      }),
    };
  });
}

