import "server-only";
import type { Tx } from "@/server/db/context";
import type { TenantContext } from "@/server/tenant/types";
import { biometricAvailable } from "./devices";
import { resolvePins } from "./punches";

/**
 * Members with a fingerprint (or face) on at least one active device: on it, not being removed,
 * not waiting to enroll again, and with a finger slot or a punch to show for it. For the members
 * list's "No fingerprint" filter.
 */
export async function enrolledMemberIds(tx: Tx, gymId: string): Promise<string[]> {
  const users = await tx.deviceUser.findMany({
    where: {
      gymId,
      device: { isActive: true },
      access: { notIn: ["REMOVED", "REMOVING"] },
      needsEnroll: false,
      OR: [{ fingerIds: { isEmpty: false } }, { lastPunchAt: { not: null } }],
    },
    select: { pin: true },
  });
  const owners = await resolvePins(tx, gymId, users.map((u) => u.pin));
  return [...new Set([...owners.values()].flatMap((o) => (o.kind === "member" ? [o.member.id] : [])))];
}

/** The filter is offered when the gym's plan has devices and at least one is switched on. */
export async function fingerprintFilterAvailable(ctx: TenantContext, tx: Tx): Promise<boolean> {
  if (!biometricAvailable(ctx)) return false;
  return (await tx.accessDevice.count({ where: { isActive: true } })) > 0;
}
