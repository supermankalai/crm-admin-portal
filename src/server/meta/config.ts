import "server-only";
import { getEnv } from "@/server/env";

export type MetaConfig = {
  appId: string;
  appSecret: string;
  loginConfigId: string;
  verifyToken: string;
  graphVersion: string;
  /** Where Meta sends the gym back after Facebook Login for Business. */
  redirectUri: string;
};

/** Meta connect settings, or null when the server isn't set up for it (env.ts: all or none). */
export function metaConfig(): MetaConfig | null {
  const env = getEnv();
  if (!env.META_APP_ID || !env.META_APP_SECRET || !env.META_LOGIN_CONFIG_ID || !env.META_WEBHOOK_VERIFY_TOKEN) return null;
  return {
    appId: env.META_APP_ID,
    appSecret: env.META_APP_SECRET,
    loginConfigId: env.META_LOGIN_CONFIG_ID,
    verifyToken: env.META_WEBHOOK_VERIFY_TOKEN,
    graphVersion: env.META_GRAPH_VERSION,
    redirectUri: `${env.APP_URL.replace(/\/$/, "")}/api/meta/callback`,
  };
}
