import "server-only";
import { getEnv } from "@/server/env";

/**
 * An absolute URL on the app's public address (APP_URL), for redirects sent to the browser.
 * Behind nginx the request URL is the internal one (127.0.0.1:3000), so never build them from it.
 * `path` is always treated as a path on our own host.
 */
export function publicUrl(path: string): URL {
  const base = new URL(getEnv().APP_URL);
  const url = new URL(path.replace(/^\/+/, "/"), base);
  return url.origin === base.origin ? url : new URL("/", base);
}
