import { NextResponse, type NextRequest } from "next/server";
import { publicUrl } from "@/server/http/public-url";
import { logger } from "@/server/logger";
import { metaGraph } from "@/server/meta/graph";
import { checkState, finishCallback, META_STATE_COOKIE } from "@/server/services/marketing/meta/connect";
import { getGymAccess } from "@/server/tenant";

/**
 * GET /api/meta/callback: Meta sends the owner back here after Facebook Login for Business
 * (docs/MARKETING_META.md D2). The signed state cookie names the gym; the signed-in user must still
 * be allowed to connect it. On success → the confirm page; otherwise back to the Meta tab with a reason.
 */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const found = checkState(request.cookies.get(META_STATE_COOKIE)?.value, q.get("state"));
  const done = (path: string) => {
    const res = NextResponse.redirect(publicUrl(path), 302);
    res.cookies.set(META_STATE_COOKIE, "", { path: "/api/meta", maxAge: 0 });
    return res;
  };
  if (!found) return done("/select-gym");
  const tab = `/g/${found.gymSlug}/marketing/meta`;
  if (q.get("error") || !q.get("code")) return done(`${tab}?error=cancelled`);
  const ctx = await getGymAccess(found.gymSlug, "GET /api/meta/callback");
  if (!ctx) return done("/select-gym");
  const graph = metaGraph();
  if (!graph) return done(`${tab}?error=unavailable`);
  try {
    await finishCallback(ctx, graph, q.get("code")!.slice(0, 2000));
    return done(`${tab}/confirm`);
  } catch (error) {
    logger.warn("meta callback failed", { name: error instanceof Error ? error.name : "unknown" });
    return done(`${tab}?error=meta`);
  }
}
