import "server-only";
import { bulkRemovalLimit, doorDecision, type DeviceCommandKind } from "@/domain/biometric";
import { evaluateCheckIn } from "@/domain/checkin";
import { localDate, type DateString } from "@/domain/dates";
import type { MembershipRecord } from "@/domain/membership";
import type { Tx } from "@/server/db/context";
import { membershipsOf, resolvePins } from "./punches";

/**
 * Keeping members who may not train off the door. The device opens the door by itself, so the app
 * changes the device's users:
 * - Devices with a blocked group (blockGroup): members are moved into it, which keeps them out and
 *   keeps their fingerprint, and moved back to allowGroup when they may train again.
 * - Devices without one: members are removed (erasing their fingerprint) once their membership has
 *   run out, and added back after renewal, when they enroll again.
 * doorDecision() in the shared domain decides who; device admins are never changed.
 *
 * Runs as the device (while it polls) or as staff (approving held changes); explicit gymId filters.
 */

/** How long an owner's "go ahead" for a large removal batch stays valid. */
const APPROVAL_VALID_MS = 30 * 60_000;
/** A user whose command the device refused is left alone this long. */
const FAILED_RETRY_MS = 24 * 3_600_000;

export async function queueCommand(tx: Tx, gymId: string, deviceId: string, cmd: { kind: DeviceCommandKind; pin?: string; name?: string; grp?: number; fid?: number }) {
  // The increment is atomic, so two requests never hand out the same number.
  const { nextCommandSeq } = await tx.accessDevice.update({ where: { id: deviceId }, data: { nextCommandSeq: { increment: 1 } }, select: { nextCommandSeq: true } });
  return tx.deviceCommand.create({
    data: { gymId, deviceId, seq: nextCommandSeq - 1, kind: cmd.kind, pin: cmd.pin ?? null, name: cmd.name ?? null, grp: cmd.grp ?? null, fid: cmd.fid ?? null },
    select: { id: true, seq: true },
  });
}

/** The day the member's access ended, for the grace period; null when it ended outright (cancelled). */
export function endedOn(records: MembershipRecord[]): DateString | null {
  const last = [...records].sort((a, b) => b.endDate.localeCompare(a.endDate))[0];
  if (!last || last.status === "CANCELLED" || last.status === "EXPIRED") return null;
  return last.endDate;
}

export type SyncDevice = {
  id: string;
  timezone: string;
  removeExpired: boolean;
  removeGraceDays: number;
  removalApprovedAt: Date | null;
  removalHeldAt: Date | null;
  blockGroup: number | null;
  allowGroup: number;
};

type PlanEntry = { pin: string; memberId: string; name: string };
export type AccessPlan = { block: PlanEntry[]; unblock: PlanEntry[]; remove: PlanEntry[]; restore: PlanEntry[] };

/**
 * Who should be blocked, unblocked, removed or added back. Linked members only; staff, unknown PINs
 * and device admins are never touched. Users with a command in flight (…ING) wait for its answer.
 */
export async function planDeviceAccess(tx: Tx, gymId: string, device: SyncDevice, now: Date): Promise<AccessPlan> {
  const users = await tx.deviceUser.findMany({
    where: { gymId, deviceId: device.id, isAdmin: false, OR: [{ syncFailedAt: null }, { syncFailedAt: { lt: new Date(now.getTime() - FAILED_RETRY_MS) } }] },
    select: { pin: true, access: true },
  });
  const owners = await resolvePins(tx, gymId, users.map((u) => u.pin));
  const memberIds = [...new Set([...owners.values()].flatMap((o) => (o.kind === "member" ? [o.member.id] : [])))];
  const memberships = await membershipsOf(tx, gymId, memberIds);
  const today = localDate(now, device.timezone);

  const blockMode = device.blockGroup !== null;
  const plan: AccessPlan = { block: [], unblock: [], remove: [], restore: [] };
  for (const u of users) {
    const owner = owners.get(u.pin);
    if (owner?.kind !== "member") continue;
    const { member } = owner;
    const records = memberships.get(member.id) ?? [];
    const decision = doorDecision({
      removeExpired: device.removeExpired,
      blockMode,
      deleted: member.deleted,
      override: member.doorAccess,
      result: evaluateCheckIn(records, today).result,
      endedOn: endedOn(records),
      today,
      graceDays: device.removeGraceDays,
    });
    const entry = { pin: u.pin, memberId: member.id, name: member.name };
    // "out" removes on devices that can't block; "delete" always removes.
    const removing = decision === "delete" || (decision === "out" && !blockMode);
    if (u.access === "ACTIVE") {
      if (removing) plan.remove.push(entry);
      else if (decision === "out") plan.block.push(entry);
    } else if (u.access === "BLOCKED") {
      if (decision === "in") plan.unblock.push(entry);
      else if (removing) plan.remove.push(entry);
    } else if (u.access === "REMOVED" && decision === "in") {
      plan.restore.push(entry);
    }
  }
  return plan;
}

/**
 * Queue the commands that bring a device in line with memberships. When more people would go out
 * at once (blocks and removals together) than bulkRemovalLimit() allows for the users it lets in,
 * none of them do until an owner confirms; unblocks and restores always go ahead.
 */
export async function syncDeviceAccess(tx: Tx, gymId: string, device: SyncDevice, now: Date) {
  const plan = await planDeviceAccess(tx, gymId, device, now);
  // Measured against the people the door lets in now: blocked ex-members pile up in block mode and
  // would otherwise loosen the hold over time.
  const onDevice = await tx.deviceUser.count({ where: { gymId, deviceId: device.id, access: { in: ["ACTIVE", "RESTORING", "UNBLOCKING"] } } });
  const approved = !!device.removalApprovedAt && now.getTime() - device.removalApprovedAt.getTime() < APPROVAL_VALID_MS;
  const goingOut = plan.block.length + plan.remove.length;
  const held = goingOut > bulkRemovalLimit(onDevice) && !approved;
  const mark = (pin: string, access: "REMOVING" | "BLOCKING" | "UNBLOCKING" | "RESTORING") =>
    tx.deviceUser.update({ where: { deviceId_pin: { deviceId: device.id, pin } }, data: { access }, select: { id: true } });

  if (!held) {
    for (const r of plan.remove) {
      await queueCommand(tx, gymId, device.id, { kind: "REMOVE_USER", pin: r.pin });
      await mark(r.pin, "REMOVING");
    }
    for (const r of plan.block) {
      await queueCommand(tx, gymId, device.id, { kind: "BLOCK_USER", pin: r.pin, name: r.name, grp: device.blockGroup ?? undefined });
      await mark(r.pin, "BLOCKING");
    }
  }
  for (const r of plan.unblock) {
    await queueCommand(tx, gymId, device.id, { kind: "UNBLOCK_USER", pin: r.pin, name: r.name, grp: device.allowGroup });
    await mark(r.pin, "UNBLOCKING");
  }
  for (const r of plan.restore) {
    await queueCommand(tx, gymId, device.id, { kind: "RESTORE_USER", pin: r.pin, name: r.name, grp: device.allowGroup });
    await mark(r.pin, "RESTORING");
  }
  await tx.accessDevice.update({
    where: { id: device.id },
    data: {
      accessSyncedAt: now,
      ...(held
        ? { removalHeldAt: device.removalHeldAt ?? now, removalHeldCount: goingOut }
        : { removalHeldAt: null, removalHeldCount: null, ...(approved && goingOut ? { removalApprovedAt: null } : {}) }),
    },
    select: { id: true },
  });
  return {
    removed: held ? 0 : plan.remove.length,
    blocked: held ? 0 : plan.block.length,
    unblocked: plan.unblock.length,
    restored: plan.restore.length,
    held: held ? goingOut : 0,
  };
}

export type CommandOutcome = { kind: DeviceCommandKind; pin: string | null; grp?: number | null; fid?: number | null; sentAt?: Date | null };

/** What a finished (or abandoned) command means for the device user it was about. */
export async function applyCommandOutcome(tx: Tx, gymId: string, deviceId: string, cmd: CommandOutcome, ok: boolean, now: Date) {
  if (cmd.kind === "QUERY_USERS") {
    // The full list came before this answer: anyone it didn't list (and who was on the device
    // before it was asked) is no longer there, e.g. deleted by hand on the device.
    if (ok && !cmd.pin && cmd.sentAt) {
      await tx.deviceUser.updateMany({
        where: { gymId, deviceId, access: { in: ["ACTIVE", "BLOCKED"] }, OR: [{ seenAt: { lt: cmd.sentAt } }, { seenAt: null, createdAt: { lt: cmd.sentAt } }] },
        data: { access: "REMOVED", removedAt: now, fingerIds: [] },
      });
    }
    return;
  }
  if (!cmd.pin) return;
  const where = { deviceId_pin: { deviceId, pin: cmd.pin } };

  if (cmd.kind === "ADD_USER" || cmd.kind === "ENROLL_FINGER") {
    if (!ok) return; // the member page shows why; nothing changed on the device
    const user = await tx.deviceUser.findUnique({ where, select: { gymId: true, fingerIds: true } });
    if (user && user.gymId !== gymId) return;
    if (cmd.kind === "ADD_USER") {
      // The group it was added into decides, even if the blocked group number changed since.
      const { allowGroup } = await tx.accessDevice.findUniqueOrThrow({ where: { id: deviceId }, select: { allowGroup: true } });
      const access = cmd.grp != null && cmd.grp !== allowGroup ? ("BLOCKED" as const) : ("ACTIVE" as const);
      // Only queued when they weren't on the device, so they have no finger there yet; the enroll that follows clears it.
      const state = { access, grp: cmd.grp ?? null, seenAt: now, removedAt: null, syncFailedAt: null, needsEnroll: true };
      if (user) await tx.deviceUser.update({ where, data: state, select: { id: true } });
      else await tx.deviceUser.create({ data: { gymId, deviceId, pin: cmd.pin, ...state }, select: { id: true } });
      return;
    }
    const fid = cmd.fid ?? 0;
    if (user) {
      const fingerIds = user.fingerIds.includes(fid) ? user.fingerIds : [...user.fingerIds, fid].sort((a, b) => a - b);
      await tx.deviceUser.update({ where, data: { fingerIds, needsEnroll: false }, select: { id: true } });
    } else {
      await tx.deviceUser.create({ data: { gymId, deviceId, pin: cmd.pin, fingerIds: [fid], seenAt: now }, select: { id: true } });
    }
    return;
  }

  const user = await tx.deviceUser.findUnique({ where, select: { gymId: true } });
  if (!user || user.gymId !== gymId) return;
  switch (cmd.kind) {
    case "REMOVE_USER":
      await tx.deviceUser.update({ where, data: ok ? { access: "REMOVED", removedAt: now, syncFailedAt: null, fingerIds: [] } : { access: "ACTIVE", syncFailedAt: now }, select: { id: true } });
      break;
    case "RESTORE_USER":
      await tx.deviceUser.update({ where, data: ok ? { access: "ACTIVE", needsEnroll: true, removedAt: null, syncFailedAt: null, grp: cmd.grp ?? null } : { access: "REMOVED", syncFailedAt: now }, select: { id: true } });
      break;
    case "BLOCK_USER":
      await tx.deviceUser.update({ where, data: ok ? { access: "BLOCKED", syncFailedAt: null, grp: cmd.grp ?? null } : { access: "ACTIVE", syncFailedAt: now }, select: { id: true } });
      break;
    case "UNBLOCK_USER":
      await tx.deviceUser.update({ where, data: ok ? { access: "ACTIVE", syncFailedAt: null, grp: cmd.grp ?? null } : { access: "BLOCKED", syncFailedAt: now }, select: { id: true } });
      break;
  }
}
