import type { DbClient } from "@/server/db/create-client";
import { groupFromFolder, setFromFolder, type StudioGroup, type StudioSet } from "@/domain/studio";

/**
 * The Studio catalogue import. Clips come from a folder laid out as <set>/<group>/<Exercise>.mp4
 * (set: men | girl). `scripts/studio-convert.ts` turns them into 720p files plus a manifest on the
 * developer's PC; `scripts/studio-import.ts` copies them into storage and calls
 * `importStudioCatalog` as the owner role. No "server-only" here: the scripts import it.
 */

export type ClipIdentity = { set: StudioSet; group: StudioGroup; name: string };
export type ManifestEntry = ClipIdentity & { video: string; thumb: string; durationMs: number };

export function parseClipPath(relPath: string): ClipIdentity | null {
  const parts = relPath.split(/[\\/]+/).filter(Boolean);
  if (parts.length !== 3) return null;
  const [setDir, groupDir, file] = parts;
  if (!/\.mp4$/i.test(file) || file.startsWith(".")) return null;
  const set = setFromFolder(setDir);
  const group = groupFromFolder(groupDir);
  const name = file.replace(/\.mp4$/i, "").trim();
  if (!set || !group || !name) return null;
  return { set, group, name };
}

export function clipFileStem(c: ClipIdentity, contentHash: string): string {
  const slug = `${c.set}-${c.group}-${c.name}`
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug}-${contentHash.slice(0, 8).toLowerCase()}`;
}

const groupKey = (c: Pick<ClipIdentity, "set" | "group">) => `${c.set}/${c.group}`;
export const clipKey = (c: ClipIdentity) => `${groupKey(c)}/${c.name}`;

/** One free clip per set + group: the override's clip if it exists, else the first by name. */
export function pickFreeClips(clips: ClipIdentity[], overrides: Record<string, string>): Set<string> {
  const byGroup = new Map<string, ClipIdentity[]>();
  for (const c of clips) byGroup.set(groupKey(c), [...(byGroup.get(groupKey(c)) ?? []), c]);
  const free = new Set<string>();
  for (const [key, list] of byGroup) {
    const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name));
    const chosen = sorted.find((c) => c.name === overrides[key]) ?? sorted[0];
    free.add(clipKey(chosen));
  }
  return free;
}

/** Upsert by (set, group, name); rows missing from the manifest are hidden, never deleted. */
export async function importStudioCatalog(db: DbClient, entries: ManifestEntry[], overrides: Record<string, string>): Promise<{ created: number; updated: number; hidden: number }> {
  const free = pickFreeClips(entries, overrides);
  const positions = new Map<string, number>();
  const byGroup = new Map<string, ManifestEntry[]>();
  for (const e of entries) byGroup.set(groupKey(e), [...(byGroup.get(groupKey(e)) ?? []), e]);
  for (const list of byGroup.values()) [...list].sort((a, b) => a.name.localeCompare(b.name)).forEach((e, i) => positions.set(clipKey(e), i));

  const existing = await db.studioClip.findMany({ select: { id: true, set: true, group: true, name: true, isHidden: true } });
  const known = new Map(existing.map((r) => [clipKey(r), r]));
  let created = 0;
  let updated = 0;
  for (const e of entries) {
    const data = {
      isFree: free.has(clipKey(e)),
      position: positions.get(clipKey(e)) ?? 0,
      durationMs: Math.max(0, Math.round(e.durationMs)),
      videoKey: `studio/videos/${e.video}`,
      thumbKey: `studio/thumbs/${e.thumb}`,
      isHidden: false,
    };
    const row = known.get(clipKey(e));
    if (row) {
      await db.studioClip.update({ where: { id: row.id }, data });
      updated++;
    } else {
      await db.studioClip.create({ data: { set: e.set, group: e.group, name: e.name, ...data } });
      created++;
    }
  }
  const present = new Set(entries.map(clipKey));
  const toHide = existing.filter((r) => !present.has(clipKey(r)) && !r.isHidden).map((r) => r.id);
  if (toHide.length) await db.studioClip.updateMany({ where: { id: { in: toHide } }, data: { isHidden: true } });
  return { created, updated, hidden: toHide.length };
}
