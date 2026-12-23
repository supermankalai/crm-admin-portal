import "server-only";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { withAnonymous } from "@/server/db/context";
import { getEnv } from "@/server/env";

/**
 * Studio clip files under STORAGE_DIR/studio/. Videos are sent by nginx (X-Accel-Redirect) when
 * STUDIO_ACCEL_PREFIX is set, so range requests and seeking cost Node nothing; otherwise (dev,
 * tests) Node streams the file with Range support. Thumbnails are not secret.
 */

export const CLIP_ID = /^[\w-]{10,64}$/;

export function thumbPath(clipId: string): string {
  return `/api/studio/thumbs/${encodeURIComponent(clipId)}`;
}

/** A visible clip's file keys, or null. The catalogue is readable by anyone. */
export async function visibleClipFiles(clipId: string): Promise<{ videoKey: string; thumbKey: string } | null> {
  if (!CLIP_ID.test(clipId)) return null;
  return withAnonymous((tx) => tx.studioClip.findFirst({ where: { id: clipId, isHidden: false }, select: { videoKey: true, thumbKey: true } }));
}

function storagePath(key: string): string {
  const root = path.resolve(getEnv().STORAGE_DIR);
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep) || !key.startsWith("studio/")) throw new Error("Invalid studio key");
  return full;
}

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

export async function sendThumb(key: string): Promise<Response> {
  const full = storagePath(key);
  const info = await stat(full).catch(() => null);
  if (!info?.isFile()) return notFound();
  return new Response(Readable.toWeb(createReadStream(full)) as ReadableStream, {
    headers: { "Content-Type": "image/jpeg", "Content-Length": String(info.size), "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" },
  });
}

export async function sendVideo(key: string, range: string | null): Promise<Response> {
  const base = { "Content-Type": "video/mp4", "Cache-Control": "private, max-age=300", "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff" };
  const prefix = getEnv().STUDIO_ACCEL_PREFIX;
  if (prefix) {
    // nginx serves `location <prefix> { internal; alias <STORAGE_DIR>/studio/videos/; }` itself, Range included.
    return new Response(null, { status: 200, headers: { ...base, "X-Accel-Redirect": `${prefix}${encodeURIComponent(path.posix.basename(key))}` } });
  }
  const full = storagePath(key);
  const info = await stat(full).catch(() => null);
  if (!info?.isFile()) return notFound();
  const size = info.size;
  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (!m || (m[1] === "" && m[2] === "")) {
    return new Response(Readable.toWeb(createReadStream(full)) as ReadableStream, { status: 200, headers: { ...base, "Content-Length": String(size) } });
  }
  let start: number;
  let end: number;
  if (m[1] === "") {
    // Suffix range: the last N bytes.
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { ...base, "Content-Range": `bytes */${size}` } });
  }
  return new Response(Readable.toWeb(createReadStream(full, { start, end })) as ReadableStream, {
    status: 206,
    headers: { ...base, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${size}` },
  });
}
