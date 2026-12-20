import { NextResponse, type NextRequest } from "next/server";
import { AppError } from "@/server/errors";
import { logger } from "@/server/logger";
import { verifyWebhookChallenge } from "@/server/services/marketing/meta/webhook";
import { storeWhatsAppWebhook } from "@/server/services/whatsapp/webhook";

/**
 * Meta's WhatsApp webhook (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md).
 * GET: Meta's subscription check (same verify token as the lead-ads webhook).
 * POST: signed delivery updates, replies and template reviews; stored at once and applied by the
 * jobs worker within a minute.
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
    await storeWhatsAppWebhook(body, request.headers.get("x-hub-signature-256"));
    return NextResponse.json({ ok: true }, { headers: HEADERS });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ error: error.code }, { status: error.status, headers: HEADERS });
    logger.error("whatsapp webhook error", { error });
    return NextResponse.json({ error: "internal" }, { status: 500, headers: HEADERS });
  }
}
