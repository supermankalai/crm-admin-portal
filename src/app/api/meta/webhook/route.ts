import { after, NextResponse, type NextRequest } from "next/server";
import { withAnonymous } from "@/server/db/context";
import { AppError } from "@/server/errors";
import { logger } from "@/server/logger";
import { metaGraph } from "@/server/meta/graph";
import { processMetaEvent } from "@/server/services/marketing/meta/process";
import { storeWebhook, verifyWebhookChallenge } from "@/server/services/marketing/meta/webhook";

/**
 * Meta's lead-ad webhook (docs/MARKETING_META.md D3).
 * GET: Meta's subscription check (hub.challenge echoed for our verify token).
 * POST: signed `leadgen` notices; stored at once, answered 200, then turned into leads after the
 * response. Anything the after-work misses is retried by the jobs worker.
 */

const MAX_BODY_BYTES = 256 * 1024;
const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const challenge = verifyWebhookChallenge({ mode: q.get("hub.mode"), token: q.get("hub.verify_token"), challenge: q.get("hub.challenge") });
  if (challenge === null) return new NextResponse("Forbidden", { status: 403, headers: HEADERS });
  return new NextResponse(challenge, { headers: { ...HEADERS, "Content-Type": "text/plain" } });
}

export async function POST(request: NextRequest) {
  try {
    const declared = Number(request.headers.get("content-length") ?? "");
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413, headers: HEADERS });
    const body = await request.text();
    if (body.length > MAX_BODY_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413, headers: HEADERS });
    const ids = await storeWebhook(body, request.headers.get("x-hub-signature-256"));
    const graph = ids.length ? metaGraph() : null;
    if (graph) {
      after(async () => {
        for (const id of ids) {
          await processMetaEvent(withAnonymous, graph, id).catch((error: unknown) => logger.error("meta webhook processing failed", { error }));
        }
      });
    }
    return NextResponse.json({ ok: true }, { headers: HEADERS });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ error: error.code }, { status: error.status, headers: HEADERS });
    logger.error("meta webhook error", { error });
    return NextResponse.json({ error: "internal" }, { status: 500, headers: HEADERS });
  }
}
