import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTwoGyms, type World } from "../support/fixtures";
import { asApp, disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Studio tables: the catalogue is read-only to the app; switch and plays are per gym; members insert only their own plays. */

let w: World;
const clipId = createId();
const users = { alice: createId(), anil: createId() };
const anilMember = createId();

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  await db.studioClip.create({ data: { id: clipId, set: "MEN", group: "CHEST", name: "Barbell Bench Press", position: 0, durationMs: 6000, videoKey: "studio/videos/a.mp4", thumbKey: "studio/thumbs/a.jpg" } });
  await db.gymStudioSettings.createMany({ data: [{ gymId: w.gymA.id, enabled: true }, { gymId: w.gymB.id, enabled: true }] });
  await db.studioPlay.createMany({ data: [{ gymId: w.gymA.id, memberId: w.memberA.id, clipId }, { gymId: w.gymB.id, memberId: w.memberB.id, clipId }] });
  await db.member.create({ data: { id: anilMember, gymId: w.gymA.id, memberNumber: 2, firstName: "Anil", lastName: "Arora", checkInCode: "AAAA222222" } });
  await db.user.createMany({
    data: [
      { id: users.alice, email: "alice.app@test.example", name: "Alice", passwordHash: "$argon2id$placeholder" },
      { id: users.anil, email: "anil.app@test.example", name: "Anil", passwordHash: "$argon2id$placeholder" },
    ],
  });
  await db.memberAccount.createMany({ data: [{ gymId: w.gymA.id, memberId: w.memberA.id, userId: users.alice }, { gymId: w.gymA.id, memberId: anilMember, userId: users.anil }] });
});

afterAll(disconnectAll);

const asAlice = (memberAction = false) => ({ userId: users.alice, gymId: w.gymA.id, memberId: w.memberA.id, memberAction });

describe("studio data access", () => {
  it("keeps each gym's switch and plays to itself", async () => {
    const asB = { userId: w.users.ownerB.id, gymId: w.gymB.id };
    expect(await asApp(asB, (tx) => tx.gymStudioSettings.findMany({ select: { gymId: true } }))).toEqual([{ gymId: w.gymB.id }]);
    expect(await asApp(asB, (tx) => tx.studioPlay.findMany({ select: { gymId: true } }))).toEqual([{ gymId: w.gymB.id }]);
  });

  it("lets the app read the catalogue but never write it", async () => {
    const asA = { userId: w.users.ownerA.id, gymId: w.gymA.id };
    expect(await asApp(asA, (tx) => tx.studioClip.count())).toBe(1);
    await expect(asApp(asA, (tx) => tx.studioClip.create({ data: { set: "MEN", group: "BACK", name: "X", position: 0, durationMs: 1, videoKey: "k", thumbKey: "t" } }))).rejects.toThrow();
    await expect(asApp(asA, (tx) => tx.studioClip.update({ where: { id: clipId }, data: { isFree: true } }))).rejects.toThrow();
  });

  it("lets a member read their gym's switch but not plays", async () => {
    expect(await asApp(asAlice(), (tx) => tx.gymStudioSettings.count())).toBe(1);
    expect(await asApp(asAlice(), (tx) => tx.studioPlay.count())).toBe(0);
  });

  it("lets a member action insert their own play only", async () => {
    await expect(asApp(asAlice(true), (tx) => tx.studioPlay.createMany({ data: [{ gymId: w.gymA.id, memberId: w.memberA.id, clipId }] }))).resolves.toBeTruthy();
    await expect(asApp(asAlice(true), (tx) => tx.studioPlay.createMany({ data: [{ gymId: w.gymA.id, memberId: anilMember, clipId }] }))).rejects.toThrow();
    await expect(asApp(asAlice(false), (tx) => tx.studioPlay.createMany({ data: [{ gymId: w.gymA.id, memberId: w.memberA.id, clipId }] }))).rejects.toThrow();
  });
});
