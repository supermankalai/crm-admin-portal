import "server-only";
import { bulkRemovalLimit, shouldRemoveFromDevice, type DeviceCommandKind } from "@/domain/biometric";
import { evaluateCheckIn } from "@/domain/checkin";
import { localDate, type DateString } from "@/domain/dates";
import type { MembershipRecord } from "@/domain/membership";
import type { Tx } from "@/server/db/context";
import { membershipsOf, resolvePins } from "./punches";

/**
 * Keeping expired members off the door. The device opens the door by itself, so the app removes
 * a member from the device once their membership has run out (plus the grace days), and adds them
 * back when they renew. Removing is the only revocation every eSSL firmware accepts, and it erases
 * their fingerprint and face on the device: after renewal they enroll again.
 *
 * Runs as the device (while it polls) or as staff (approving held removals); explicit gymId filters.
 */

/** How long an owner's "go ahead" for a large removal batch stays valid. */
const APPROVAL_VALID_MS = 30 * 60_000;
/** A user whose command the device refused is left alone this long. */
const FAILED_RETRY_MS = 24 * 3_600_000;

export async function queueCommand(tx: Tx, gymId: string, deviceId: string, cmd: { kind: DeviceCommandKind; pin?: string; name?: string }) {
  // The increment is atomic, so two requests never hand out the same number.
  const { nextCommandSeq } = await tx.accessDevice.update({ where: { id: deviceId }, data: { nextCommandSeq: { increment: 1 } }, select: { nextCommandSeq: true } });
  return tx.deviceCommand.create({ data: { gymId, deviceId, seq: nextCommandSeq - 1, kind: cmd.kind, pin: cmd.pin ?? null, name: cmd.name ?? null }, select: { id: true, seq: true } });
}

/** The day the member's access ended, for the grace period; null when it ended outright (cancelled). */
function endedOn(records: MembershipRecord[]): DateString | null {
  const last = [...records].sort((a, b) => b.endDate.localeCompare(a.endDate))[0];
  if (!last || last.status === "CANCELLED" || last.status === "EXPIRED") return null;
  return last.endDate;
}

export type SyncDevice = { id: string; timezone: string; removeExpired: boolean; removeGraceDays: number; removalApprovedAt: Date | null; removalHeldAt: Date | null };

export type AccessPlan = { remove: { pin: string; memberId: string; name: string }[]; restore: { pin: string; memberId: string; name: string }[] };

/** Who should come off the device, and who can go back on. Linked members only; staff and unknown PINs are never touched. */
export async function planDeviceAccess(tx: Tx, gymId: string, device: SyncDevice, now: Date): Promise<AccessPlan> {
  const users = await tx.deviceUser.findMany({
    where: { gymId, deviceId: device.id, OR: [{ syncFailedAt: null }, { syncFailedAt: { lt: new Date(now.getTime() - FAILED_RETRY_MS) } }] },
    select: { pin: true, access: true },
  });
  const owners = await resolvePins(tx, gymId, users.map((u) => u.pin));
  const memberIds = [...new Set([...owners.values()].flatMap((o) => (o.kind === "member" ? [o.member.id] : [])))];
  const memberships = await membershipsOf(tx, gymId, memberIds);
  const today = localDate(now, device.timezone);

  const plan: AccessPlan = { remove: [], restore: [] };
  for (const u of users) {
    const owner = owners.get(u.pin);
    if (owner?.kind !== "member") continue;
    const { member } = owner;
    const records = memberships.get(member.id) ?? [];
    const off = device.removeExpired && (member.deleted || shouldRemoveFromDevice(evaluateCheckIn(records, today), endedOn(records), today, device.removeGraceDays));
    const entry = { pin: u.pin, memberId: member.id, name: member.name };
    if (off && u.access === "ACTIVE") plan.remove.push(entry);
    if (!off && u.access === "REMOVED") plan.restore.push(entry);
  }
  return plan;
}

/**
 * Queue the commands that bring a device in line with memberships. A batch of removals larger than
 * bulkRemovalLimit() is held until an owner confirms it (restores always go ahead).
 */
export async function syncDeviceAccess(tx: Tx, gymId: string, device: SyncDevice, now: Date) {
  const plan = await planDeviceAccess(tx, gymId, device, now);
  const onDevice = await tx.deviceUser.count({ where: { gymId, deviceId: device.id, access: { in: ["ACTIVE", "RESTORING"] } } });
  const approved = !!device.removalApprovedAt && now.getTime() - device.removalApprovedAt.getTime() < APPROVAL_VALID_MS;
  const held = plan.remove.length > bulkRemovalLimit(onDevice) && !approved;

  if (!held) {
    for (const r of plan.remove) {
      await queueCommand(tx, gymId, device.id, { kind: "REMOVE_USER", pin: r.pin });
      await tx.deviceUser.update({ where: { deviceId_pin: { deviceId: device.id, pin: r.pin } }, data: { access: "REMOVING" }, select: { id: true } });
    }
  }
  for (const r of plan.restore) {
    await queueCommand(tx, gymId, device.id, { kind: "RESTORE_USER", pin: r.pin, name: r.name });
    await tx.deviceUser.update({ where: { deviceId_pin: { deviceId: device.id, pin: r.pin } }, data: { access: "RESTORING" }, select: { id: true } });
  }
  await tx.accessDevice.update({
    where: { id: device.id },
    data: {
      accessSyncedAt: now,
      ...(held
        ? { removalHeldAt: device.removalHeldAt ?? now, removalHeldCount: plan.remove.length }
        : { removalHeldAt: null, removalHeldCount: null, ...(approved && plan.remove.length ? { removalApprovedAt: null } : {}) }),
    },
    select: { id: true },
  });
  return { removed: held ? 0 : plan.remove.length, restored: plan.restore.length, held: held ? plan.remove.length : 0 };
}

/** What a finished (or abandoned) command means for the device user it was about. */
export async function applyCommandOutcome(tx: Tx, gymId: string, deviceId: string, cmd: { kind: DeviceCommandKind; pin: string | null }, ok: boolean, now: Date) {
  if (!cmd.pin) return;
  const where = { deviceId_pin: { deviceId, pin: cmd.pin } };
  const user = await tx.deviceUser.findUnique({ where, select: { gymId: true } });
  if (!user || user.gymId !== gymId) return;
  if (cmd.kind === "REMOVE_USER") {
    await tx.deviceUser.update({ where, data: ok ? { access: "REMOVED", removedAt: now, syncFailedAt: null } : { access: "ACTIVE", syncFailedAt: now }, select: { id: true } });
  } else if (cmd.kind === "RESTORE_USER") {
    await tx.deviceUser.update({ where, data: ok ? { access: "ACTIVE", needsEnroll: true, removedAt: null, syncFailedAt: null } : { access: "REMOVED", syncFailedAt: now }, select: { id: true } });
  }
}
