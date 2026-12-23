/**
 * GymPilot Studio: convert the clip folder into small web videos + thumbnails + manifest.json.
 * Runs on the developer's PC (ffmpeg comes from the ffmpeg-static dev dependency).
 *
 *   npm run studio:convert -- "<clip folder with men/ and girl/>" studio-out
 *
 * Layout in: <set>/<group>/<Exercise>.mp4. Out: videos/*.mp4 (720p, H.264, no sound, faststart),
 * thumbs/*.jpg (480 px wide, middle frame), manifest.json. Files already converted are skipped,
 * so a re-run after adding clips only converts the new ones. See docs/STUDIO.md.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import { clipFileStem, parseClipPath, type ManifestEntry } from "../src/server/services/studio/catalog";

const [src, out] = process.argv.slice(2);
if (!src || !out) {
  console.error('Usage: npm run studio:convert -- "<clip folder>" <out folder>');
  process.exit(1);
}
if (!ffmpegPath) throw new Error("ffmpeg-static has no binary for this platform");
const ffmpeg = ffmpegPath;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const full = path.join(dir, n);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function run(args: string[]): string {
  const r = spawnSync(ffmpeg, ["-hide_banner", "-y", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr.slice(-800)}`);
  return r.stderr;
}

function durationMs(file: string): number {
  const r = spawnSync(ffmpeg, ["-hide_banner", "-i", file], { encoding: "utf8" });
  const m = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(r.stderr);
  if (!m) throw new Error(`No duration for ${file}`);
  return Math.round((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000);
}

mkdirSync(path.join(out, "videos"), { recursive: true });
mkdirSync(path.join(out, "thumbs"), { recursive: true });
const manifest: ManifestEntry[] = [];
const files = walk(src);
let done = 0;
let skipped = 0;
for (const file of files) {
  const clip = parseClipPath(path.relative(src, file));
  if (!clip) {
    skipped++;
    continue;
  }
  const stem = clipFileStem(clip, createHash("sha1").update(readFileSync(file)).digest("hex"));
  const video = `${stem}.mp4`;
  const thumb = `${stem}.jpg`;
  const videoOut = path.join(out, "videos", video);
  const thumbOut = path.join(out, "thumbs", thumb);
  const ms = durationMs(file);
  if (!existsSync(videoOut)) run(["-i", file, "-vf", "scale=-2:720", "-c:v", "libx264", "-crf", "26", "-preset", "slow", "-pix_fmt", "yuv420p", "-an", "-movflags", "+faststart", videoOut]);
  if (!existsSync(thumbOut)) run(["-ss", (ms / 2000).toFixed(2), "-i", file, "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "4", thumbOut]);
  manifest.push({ ...clip, video, thumb, durationMs: ms });
  done++;
  if (done % 25 === 0) console.log(`${done} clips…`);
}
writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(`✔ ${done} clips converted into ${out} (${skipped} other files skipped)`);
