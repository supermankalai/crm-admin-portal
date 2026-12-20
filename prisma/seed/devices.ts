import type { PrismaClient } from "@/generated/prisma/client";
import { localDate, toDateString } from "@/domain/dates";
import { GYMS } from "./config";
import { at, id } from "./lib";

/**
 * eSSL attendance devices (docs/BIOMETRIC_ATTENDANCE.md): one at each gym's first location, as if it
 * had been connected for a while. Deterministic (no faker). No real device will call in with these
 * serial numbers, so they show as offline.
 *
 *   PIN = member number for the first eight members (one of them removed for an expired membership)
 *   PIN 7777 "Guest Pass"   unlinked: shows under Settings → Devices → not linked
 *   PIN 8888                linked by hand to the ninth member
 */
export async function seedDevices(db: PrismaClient) {
  for (const [index, spec] of GYMS.entries()) {
    const gym = await db.gym.findUniqueOrThrow({ where: { slug: spec.slug }, select: { id: true, timezone: true } });
    const gymId = gym.id;
    const location = await db.location.findFirstOrThrow({ where: { gymId }, orderBy: { createdAt: "asc" }, select: { id: true } });
    const owner = await db.staffMember.findFirstOrThrow({ where: { gymId, role: "OWNER" }, select: { id: true } });
    const members = await db.member.findMany({
      where: { gymId, deletedAt: null },
      orderBy: { memberNumber: "asc" },
      take: 9,
      select: { id: true, memberNumber: true, firstName: true, lastName: true, memberships: { select: { status: true, endDate: true } } },
    });
    const today = localDate(new Date(), gym.timezone);
    const active = (m: (typeof members)[number]) => m.memberships.some((ms) => ms.status === "ACTIVE" && toDateString(ms.endDate) >= today);

    const deviceId = id();
    const lastSeen = at(-1, 21);
    await db.accessDevice.create({
      data: {
        id: deviceId,
        gymId,
        locationId: location.id,
        serialNumber: `ESSLDEMO${String(index + 1).padStart(5, "0")}`,
        name: "Main entrance",
        firmware: "Ver 8.0.4.2-20210907",
        userCount: 10,
        lastSeenAt: lastSeen,
        lastIp: "203.0.113.10",
        lastPunchAt: at(-1, 20, 15),
        usersQueriedAt: at(-30, 10),
        accessSyncedAt: lastSeen,
        nextCommandSeq: 3,
        createdAt: at(-30, 10),
      },
    });

    const firstEight = members.slice(0, 8);
    const expired = firstEight.find((m) => !active(m));
    await db.deviceUser.createMany({
      data: [
        ...firstEight.map((m) => ({
          gymId,
          deviceId,
          pin: String(m.memberNumber),
          name: `${m.firstName} ${m.lastName}`.slice(0, 24),
          access: m === expired ? ("REMOVED" as const) : ("ACTIVE" as const),
          removedAt: m === expired ? at(-2, 6) : null,
          lastPunchAt: m === expired ? at(-5, 7) : at(-1, 7),
        })),
        { gymId, deviceId, pin: "7777", name: "Guest Pass", lastPunchAt: at(-1, 18) },
        { gymId, deviceId, pin: "8888", name: members[8] ? `${members[8].firstName} ${members[8].lastName}`.slice(0, 24) : "Linked", lastPunchAt: at(-1, 19) },
      ],
    });
    if (members[8]) await db.biometricLink.create({ data: { gymId, pin: "8888", memberId: members[8].id, createdById: owner.id, createdAt: at(-20, 11) } });

    await db.deviceCommand.createMany({
      data: [
        { gymId, deviceId, seq: 1, kind: "QUERY_USERS", status: "DONE", attempts: 1, returnCode: 0, sentAt: at(-30, 10), doneAt: at(-30, 10) },
        ...(expired ? [{ gymId, deviceId, seq: 2, kind: "REMOVE_USER" as const, pin: String(expired.memberNumber), status: "DONE" as const, attempts: 1, returnCode: 0, sentAt: at(-2, 6), doneAt: at(-2, 6) }] : []),
      ],
    });

    // Yesterday's punches: active members checked in, the guest pass unlinked.
    for (const [i, m] of firstEight.filter(active).slice(0, 4).entries()) {
      const punchedAt = at(-1, 7, i * 7);
      const checkIn = await db.checkIn.create({ data: { gymId, memberId: m.id, locationId: location.id, method: "BIOMETRIC", result: "ALLOWED", checkedInAt: punchedAt }, select: { id: true } });
      await db.devicePunch.create({ data: { gymId, deviceId, pin: String(m.memberNumber), punchedAt, verifyType: i % 2 ? 15 : 1, outcome: "CHECKED_IN", memberId: m.id, checkInId: checkIn.id, receivedAt: punchedAt } });
    }
    await db.devicePunch.create({ data: { gymId, deviceId, pin: "7777", punchedAt: at(-1, 18), verifyType: 1, outcome: "UNLINKED", receivedAt: at(-1, 18) } });
  }
}
