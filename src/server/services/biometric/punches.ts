import "server-only";
import { pinOwner, type DoorOverride } from "@/domain/biometric";
import { DUPLICATE_WINDOW_MS, evaluateCheckIn } from "@/domain/checkin";
import { localDate, toDateString } from "@/domain/dates";
import type { MembershipRecord } from "@/domain/membership";
import type { Tx } from "@/server/db/context";
import { onCheckIn } from "../marketing/tracking";

/**
 * Turning device punches into check-ins. Written with explicit gymId filters, so it runs both as
 * the device (/iclock) and as staff (linking a PIN replays its earlier punches).
 */

export type PinMember = { id: string; name: string; deleted: boolean; doorAccess: DoorOverride };
export type PinOwnerRow = { kind: "member"; member: PinMember } | { kind: "staff" } | { kind: "none" };

/** Who each PIN belongs to: a BiometricLink first, then the numbering rule (PIN = member number). */
export async function resolvePins(tx: Tx, gymId: string, pins: string[]): Promise<Map<string, PinOwnerRow>> {
  const out = new Map<string, PinOwnerRow>();
  const unique = [...new Set(pins)];
  if (unique.length === 0) return out;
  const select = { id: true, firstName: true, lastName: true, deletedAt: true, memberNumber: true, doorAccess: true } as const;
  const asMember = (m: { id: string; firstName: string; lastName: string; deletedAt: Date | null; doorAccess: DoorOverride }): PinOwnerRow => ({
    kind: "member",
    member: { id: m.id, name: `${m.firstName} ${m.lastName}`, deleted: m.deletedAt !== null, doorAccess: m.doorAccess },
  });

  const links = await tx.biometricLink.findMany({ where: { gymId, pin: { in: unique } }, select: { pin: true, member: { select } } });
  for (const l of links) out.set(l.pin, asMember(l.member));

  const byNumber = new Map<number, string>();
  for (const pin of unique) {
    if (out.has(pin)) continue;
    const owner = pinOwner(pin);
    if (owner.kind === "member") byNumber.set(owner.memberNumber, pin);
    else out.set(pin, owner.kind === "staff" ? { kind: "staff" } : { kind: "none" });
  }
  if (byNumber.size) {
    const members = await tx.member.findMany({ where: { gymId, memberNumber: { in: [...byNumber.keys()] } }, select });
    for (const m of members) out.set(byNumber.get(m.memberNumber)!, asMember(m));
  }
  for (const pin of unique) if (!out.has(pin)) out.set(pin, { kind: "none" });
  return out;
}

/** Memberships of many members at once, as the membership rules expect them. */
export async function membershipsOf(tx: Tx, gymId: string, memberIds: string[]): Promise<Map<string, MembershipRecord[]>> {
  const out = new Map<string, MembershipRecord[]>(memberIds.map((id) => [id, []]));
  if (memberIds.length === 0) return out;
  const rows = await tx.membership.findMany({
    where: { gymId, memberId: { in: memberIds } },
    orderBy: { endDate: "desc" },
    select: { id: true, memberId: true, status: true, startDate: true, endDate: true, cancelledAt: true, freezes: { select: { startDate: true, endDate: true } } },
  });
  for (const m of rows) {
    out.get(m.memberId)?.push({
      id: m.id,
      status: m.status,
      startDate: toDateString(m.startDate),
      endDate: toDateString(m.endDate),
      cancelledAt: m.cancelledAt,
      freezes: m.freezes.map((f) => ({ startDate: toDateString(f.startDate), endDate: toDateString(f.endDate) })),
    });
  }
  return out;
}

export type PunchDevice = { id: string; locationId: string; timezone: string };

/**
 * Record one member punch as a check-in, judged on the day of the punch (a backlog uploaded after
 * an outage is judged as of when it happened). A repeat with the same result within two minutes
 * is kept as DUPLICATE, so a face reader seeing someone twice doesn't log two visits.
 */
export async function checkInFromPunch(tx: Tx, gymId: string, device: PunchDevice, member: PinMember, punchedAt: Date) {
  const records = (await membershipsOf(tx, gymId, [member.id])).get(member.id) ?? [];
  const decision = evaluateCheckIn(records, localDate(punchedAt, device.timezone));
  const recent = await tx.checkIn.findFirst({
    where: {
      gymId,
      memberId: member.id,
      result: decision.result,
      checkedInAt: { gte: new Date(punchedAt.getTime() - DUPLICATE_WINDOW_MS), lte: new Date(punchedAt.getTime() + DUPLICATE_WINDOW_MS) },
    },
    select: { id: true },
  });
  if (recent) return { outcome: "DUPLICATE" as const, checkInId: null, result: decision.result };
  const created = await tx.checkIn.create({
    data: { gymId, memberId: member.id, locationId: device.locationId, method: "BIOMETRIC", result: decision.result, checkedInAt: punchedAt },
    select: { id: true },
  });
  if (decision.result === "ALLOWED") await onCheckIn(tx, gymId, member.id, { method: "BIOMETRIC", at: punchedAt, timeZone: device.timezone });
  return { outcome: decision.result === "ALLOWED" ? ("CHECKED_IN" as const) : ("DENIED" as const), checkInId: created.id, result: decision.result };
}
