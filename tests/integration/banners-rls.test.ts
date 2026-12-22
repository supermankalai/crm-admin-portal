import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { can } from "@/domain/permissions";
import { createTwoGyms, type World } from "../support/fixtures";
import { asApp, disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Home banners: tenant isolation, members read their gym's switched-on banners and nothing else. */

let w: World;
const ids = { live: createId(), off: createId(), deleted: createId(), b: createId(), imgA: createId(), imgB: createId() };
const alice = createId();

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const db = getOwnerDb();
  const banner = (id: string, gymId: string, createdById: string, over: object = {}) => ({ id, gymId, kind: "DESIGNED" as const, title: `Offer ${id.slice(0, 4)}`, theme: "DARK" as const, action: "NONE" as const, createdById, ...over });
  await db.fileAsset.createMany({
    data: [
      { id: ids.imgA, gymId: w.gymA.id, kind: "HOME_BANNER", storageKey: "a/home-banner/x.png", mimeType: "image/png", sizeBytes: 10, sha256: "x", uploadedById: w.staff.ownerA.id },
      { id: ids.imgB, gymId: w.gymB.id, kind: "HOME_BANNER", storageKey: "b/home-banner/x.png", mimeType: "image/png", sizeBytes: 10, sha256: "x", uploadedById: w.staff.ownerB.id },
    ],
  });
  await db.homeBanner.createMany({
    data: [
      banner(ids.live, w.gymA.id, w.staff.ownerA.id, { sortOrder: 0 }),
      banner(ids.off, w.gymA.id, w.staff.ownerA.id, { isActive: false, sortOrder: 1 }),
      banner(ids.deleted, w.gymA.id, w.staff.ownerA.id, { deletedAt: new Date(), sortOrder: 2 }),
      banner(ids.b, w.gymB.id, w.staff.ownerB.id),
    ],
  });
  await db.user.create({ data: { id: alice, email: "alice.banner@test.example", name: "Alice", passwordHash: "$argon2id$placeholder" } });
  await db.memberAccount.create({ data: { gymId: w.gymA.id, memberId: w.memberA.id, userId: alice } });
});

afterAll(disconnectAll);

const asAlice = (memberAction = false) => ({ userId: alice, gymId: w.gymA.id, memberId: w.memberA.id, memberAction });

describe("home banners", () => {
  it("owners and managers manage banners; desk and trainers don't", () => {
    expect(can("OWNER", "banners.manage")).toBe(true);
    expect(can("MANAGER", "banners.manage")).toBe(true);
    expect(can("FRONT_DESK", "banners.manage")).toBe(false);
    expect(can("TRAINER", "banners.manage")).toBe(false);
  });

  it("staff of gym A see only gym A banners", async () => {
    expect(await asApp({ userId: w.users.deskA.id, gymId: w.gymA.id }, (tx) => tx.homeBanner.count())).toBe(3);
    expect(await asApp({ userId: w.users.ownerB.id, gymId: w.gymB.id }, (tx) => tx.homeBanner.count())).toBe(1);
  });

  it("a member reads active banners of their gym only", async () => {
    const rows = await asApp(asAlice(), (tx) => tx.homeBanner.findMany({ select: { id: true } }));
    expect(rows.map((r) => r.id)).toEqual([ids.live]);
  });

  it("members can't write banners, even in a member action", async () => {
    await expect(asApp(asAlice(true), (tx) => tx.homeBanner.create({ data: { gymId: w.gymA.id, kind: "DESIGNED", title: "Mine", theme: "DARK", action: "NONE", createdById: w.staff.ownerA.id } }))).rejects.toThrow();
    expect(await asApp(asAlice(true), (tx) => tx.homeBanner.updateMany({ data: { title: "Hacked" } }))).toMatchObject({ count: 0 });
  });

  it("a member reads a banner image of their gym, not another gym's", async () => {
    expect(await asApp(asAlice(), (tx) => tx.fileAsset.findMany({ where: { kind: "HOME_BANNER" }, select: { id: true } }))).toEqual([{ id: ids.imgA }]);
  });

  it("CHECK rejects a designed banner without a title, and an image banner without alt text", async () => {
    const db = getOwnerDb();
    await expect(db.homeBanner.create({ data: { gymId: w.gymA.id, kind: "DESIGNED", theme: "DARK", action: "NONE", createdById: w.staff.ownerA.id } })).rejects.toThrow();
    await expect(db.homeBanner.create({ data: { gymId: w.gymA.id, kind: "IMAGE", action: "NONE", createdById: w.staff.ownerA.id } })).rejects.toThrow();
  });
});
