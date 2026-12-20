import "server-only";
import { hkdfSync } from "node:crypto";
import { getEnv } from "@/server/env";

const cache = new Map<string, Buffer>();

/** A 32-byte key for one Meta-connect purpose, derived from AUTH_SECRET (never the secret itself). */
export function metaKey(purpose: "state" | "deletion"): Buffer {
  let key = cache.get(purpose);
  if (!key) {
    key = Buffer.from(hkdfSync("sha256", Buffer.from(getEnv().AUTH_SECRET, "utf8"), Buffer.alloc(0), `fitcrm-meta:${purpose}`, 32));
    cache.set(purpose, key);
  }
  return key;
}
