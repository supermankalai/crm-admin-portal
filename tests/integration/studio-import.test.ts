import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importStudioCatalog, type ManifestEntry } from "@/server/services/studio/catalog";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

const e = (group: "CHEST" | "BACK", name: string): ManifestEntry => ({ set: "MEN", group, name, video: `${name.length}.mp4`, thumb: `${name.length}.jpg`, durationMs: 6600 });
const three = [e("CHEST", "Cable Lying Fly, Flat Bench Cable Fly"), e("CHEST", "Barbell Bench Press"), e("BACK", "Decline Row (45 degree)")];

beforeAll(truncateAll);
afterAll(disconnectAll);

describe("importStudioCatalog", () => {
  it("creates clips with one free clip per group and keeps display names", async () => {
    const db = getOwnerDb();
    expect(await importStudioCatalog(db, three, {})).toEqual({ created: 3, updated: 0, hidden: 0 });
    const rows = await db.studioClip.findMany({ orderBy: [{ group: "asc" }, { position: "asc" }] });
    expect(rows.filter((r) => r.group === "CHEST" && r.isFree).map((r) => r.name)).toEqual(["Barbell Bench Press"]);
    expect(rows.filter((r) => r.group === "BACK" && r.isFree)).toHaveLength(1);
    expect(rows.map((r) => r.name)).toContain("Cable Lying Fly, Flat Bench Cable Fly");
    expect(rows.find((r) => r.name === "Barbell Bench Press")).toMatchObject({ position: 0, videoKey: "studio/videos/19.mp4", thumbKey: "studio/thumbs/19.jpg", durationMs: 6600 });
  });

  it("is idempotent", async () => {
    expect(await importStudioCatalog(getOwnerDb(), three, {})).toEqual({ created: 0, updated: 3, hidden: 0 });
    expect(await getOwnerDb().studioClip.count()).toBe(3);
  });

  it("hides clips missing from the manifest and unhides them when they return", async () => {
    const db = getOwnerDb();
    expect(await importStudioCatalog(db, three.slice(0, 2), {})).toEqual({ created: 0, updated: 2, hidden: 1 });
    expect((await db.studioClip.findFirstOrThrow({ where: { group: "BACK" } })).isHidden).toBe(true);
    expect((await importStudioCatalog(db, three, {})).hidden).toBe(0);
    expect((await db.studioClip.findFirstOrThrow({ where: { group: "BACK" } })).isHidden).toBe(false);
  });
});
