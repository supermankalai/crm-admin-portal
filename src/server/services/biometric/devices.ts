import "server-only";
import type { z } from "zod";
import { deviceStatus, memberPin, STAFF_PIN_BASE } from "@/domain/biometric";
import type { deviceActiveSchema, deviceIdSchema, deviceSchema, linkPinSchema, unlinkPinSchema } from "@/lib/validation/biometric";
import { recordAudit } from "@/server/audit/tenant-audit";
import { ConflictError, FeatureNotInPlanError, NotFoundError, ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, assertWritable, hasPermission, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { planDeviceAccess, queueCommand, syncDeviceAccess } from "./access";
import { checkInFromPunch, resolvePins } from "./punches";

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
      const [onDevice, removed, needsEnroll, pending] = await Promise.all([
        tx.deviceUser.count({ where: { deviceId: d.id, access: { in: ["ACTIVE", "RESTORING", "REMOVING"] } } }),
        tx.deviceUser.count({ where: { deviceId: d.id, access: "REMOVED" } }),
        tx.deviceUser.count({ where: { deviceId: d.id, needsEnroll: true } }),
        tx.deviceCommand.count({ where: { deviceId: d.id, status: { in: ["QUEUED", "SENT"] } } }),
      ]);
      const held = d.removalHeldAt
        ? (await planDeviceAccess(tx, ctx.gym.id, { ...d, timezone: ctx.gym.timezone }, now)).remove.map((r) => ({ name: r.name, pin: r.pin, memberId: r.memberId }))
        : [];
      devices.push({ ...d, status: d.isActive ? deviceStatus(d.lastSeenAt, now) : ("off" as const), counts: { onDevice, removed, needsEnroll, pending }, held });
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
    const settings = { name: input.name, locationId: input.locationId, allowedIp: input.allowedIp, removeExpired: input.removeExpired, removeGraceDays: input.removeGraceDays };

    if (input.deviceId) {
      const found = await tx.accessDevice.findUnique({
        where: { id: input.deviceId },
        select: { serialNumber: true, name: true, locationId: true, allowedIp: true, removeExpired: true, removeGraceDays: true },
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

/** The owner confirms a large batch of removals that was held back; it's queued right away. */
export async function approveRemovals(ctx: TenantContext, input: z.infer<typeof deviceIdSchema>, meta: RequestMeta, now = new Date()) {
  guard(ctx, true);
  return inTenant(ctx, async (tx) => {
    const device = await tx.accessDevice.findUnique({ where: { id: input.deviceId }, select: { id: true, removeExpired: true, removeGraceDays: true, removalHeldAt: true } });
    if (!device) throw new NotFoundError("Device not found.");
    const result = await syncDeviceAccess(tx, ctx.gym.id, { ...device, timezone: ctx.gym.timezone, removalApprovedAt: now }, now);
    await recordAudit(tx, ctx, { action: "device.removals_approved", entityType: "AccessDevice", entityId: device.id, changes: { removed: result.removed } }, meta);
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
    const member = await tx.member.findFirst({ where: { id: input.memberId, deletedAt: null }, select: { id: true, firstName: true, lastName: true, memberNumber: true } });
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
    const pinMember = { id: member.id, name: `${member.firstName} ${member.lastName}`, deleted: false };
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

/** The member page's "Device ID" card: the PIN to type on the device, and where they're enrolled. Null when the gym has no devices. */
export async function memberDeviceAccess(ctx: TenantContext, memberId: string) {
  if (!biometricAvailable(ctx) || !hasPermission(ctx, "members.view")) return null;
  return inTenant(ctx, async (tx) => {
    const devices = await tx.accessDevice.count({ where: { isActive: true } });
    if (!devices) return null;
    const member = await tx.member.findUnique({ where: { id: memberId }, select: { memberNumber: true, biometricLinks: { select: { pin: true } } } });
    if (!member) return null;
    const link = member.biometricLinks[0]?.pin ?? null;
    const pin = link ?? memberPin(member.memberNumber);
    const enrolled = await tx.deviceUser.findMany({
      where: { pin, device: { isActive: true } },
      orderBy: { device: { name: "asc" } },
      select: { access: true, needsEnroll: true, lastPunchAt: true, removedAt: true, device: { select: { name: true } } },
    });
    return { pin, linked: link !== null, enrolled: enrolled.map((e) => ({ device: e.device.name, access: e.access, needsEnroll: e.needsEnroll, lastPunchAt: e.lastPunchAt, removedAt: e.removedAt })) };
  });
}

/** Whether the check-in page should refresh itself for incoming punches. */
export async function hasActiveDevices(ctx: TenantContext): Promise<boolean> {
  if (!biometricAvailable(ctx)) return false;
  return inTenant(ctx, async (tx) => (await tx.accessDevice.count({ where: { isActive: true } })) > 0);
}
