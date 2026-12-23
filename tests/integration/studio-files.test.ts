import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createId } from "@paralleldrive/cuid2";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import * as thumbRoute from "@/app/api/studio/thumbs/[clipId]/route";
import * as videoRoute from "@/app/api/mobile/v1/studio/clips/[clipId]/video/route";
import { getEnv } from "@/server/env";
import { signedStudioPath } from "@/server/mobile/files";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

const tag = createId().slice(0, 8);
const video = `test-${tag}.mp4`;
const thumb = `test-${tag}.jpg`;
const ids = { visible: createId(), hidden: createId() };
const root = () => path.resolve(getEnv().STORAGE_DIR, "studio");

beforeAll(async () => {
  await truncateAll();
  await mkdir(path.join(root(), "videos"), { recursive: true });
  await mkdir(path.join(root(), "thumbs"), { recursive: true });
  await writeFile(path.join(root(), "videos", video), Buffer.alloc(1000, 7));
  await writeFile(path.join(root(), "thumbs", thumb), Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
  const clip = { set: "MEN" as const, group: "CHEST" as const, position: 0, durationMs: 6000, videoKey: `studio/videos/${video}`, thumbKey: `studio/thumbs/${thumb}` };
  await getOwnerDb().studioClip.createMany({ data: [{ id: ids.visible, name: "Visible", ...clip }, { id: ids.hidden, name: "Hidden", isHidden: true, ...clip }] });
});

afterEach(() => {
  (getEnv() as { STUDIO_ACCEL_PREFIX?: string }).STUDIO_ACCEL_PREFIX = undefined;
});

afterAll(async () => {
  await rm(path.join(root(), "videos", video), { force: true });
  await rm(path.join(root(), "thumbs", thumb), { force: true });
  await disconnectAll();
});

const getVideo = (clipId: string, headers: Record<string, string> = {}, now = Date.now()) =>
  videoRoute.GET(new NextRequest(`http://localhost${signedStudioPath(clipId, "user1", "gym1", now)}`, { headers }), { params: Promise.resolve({ clipId }) });

describe("studio video route", () => {
  it("sends the whole file", async () => {
    const res = await getVideo(ids.visible);
    expect(res.status).toBe(200);
    expect(res.headers.get("accept-ranges")).toBe("bytes");
    expect((await res.arrayBuffer()).byteLength).toBe(1000);
  });

  it("sends a range for seeking", async () => {
    const res = await getVideo(ids.visible, { range: "bytes=100-" });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe("bytes 100-999/1000");
    expect((await res.arrayBuffer()).byteLength).toBe(900);
    const tail = await getVideo(ids.visible, { range: "bytes=-10" });
    expect(tail.headers.get("content-range")).toBe("bytes 990-999/1000");
  });

  it("refuses a range past the end", async () => {
    const res = await getVideo(ids.visible, { range: "bytes=2000-" });
    expect(res.status).toBe(416);
    expect(res.headers.get("content-range")).toBe("bytes */1000");
  });

  it("refuses expired links and hidden clips", async () => {
    expect((await getVideo(ids.visible, {}, Date.now() - 10 * 60_000)).status).toBe(404);
    expect((await getVideo(ids.hidden)).status).toBe(404);
    const unsigned = await videoRoute.GET(new NextRequest(`http://localhost/api/mobile/v1/studio/clips/${ids.visible}/video`), { params: Promise.resolve({ clipId: ids.visible }) });
    expect(unsigned.status).toBe(404);
  });

  it("hands the file to nginx when STUDIO_ACCEL_PREFIX is set", async () => {
    (getEnv() as { STUDIO_ACCEL_PREFIX?: string }).STUDIO_ACCEL_PREFIX = "/_studio-files/";
    const res = await getVideo(ids.visible);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-accel-redirect")).toBe(`/_studio-files/${video}`);
    expect((await res.arrayBuffer()).byteLength).toBe(0);
  });
});

describe("studio thumbnail route", () => {
  it("serves visible thumbnails openly and hides the rest", async () => {
    const res = await thumbRoute.GET(new Request("http://localhost"), { params: Promise.resolve({ clipId: ids.visible }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
    expect((await thumbRoute.GET(new Request("http://localhost"), { params: Promise.resolve({ clipId: ids.hidden }) })).status).toBe(404);
  });
});
