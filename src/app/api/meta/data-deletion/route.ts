import { NextResponse, type NextRequest } from "next/server";
import { AppError, UnauthenticatedError } from "@/server/errors";
import { logger } from "@/server/logger";
import { recordDeletionRequest } from "@/server/services/marketing/meta/deletion";

/**
 * POST /api/meta/data-deletion: Meta's "Data deletion request callback" (docs/MARKETING_META.md D10).
 * Form body `signed_request`; answers `{ url, confirmation_code }` as Meta expects.
 */

const MAX_BODY_BYTES = 16 * 1024;
const HEADERS = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest) {
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413, headers: HEADERS });
  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413, headers: HEADERS });
  const signed = new URLSearchParams(body).get("signed_request") ?? "";
  try {
    const r = await recordDeletionRequest(signed);
    return NextResponse.json({ url: r.url, confirmation_code: r.confirmationCode }, { headers: HEADERS });
  } catch (error) {
    if (error instanceof UnauthenticatedError) return NextResponse.json({ error: "invalid_signed_request" }, { status: 401, headers: HEADERS });
    if (error instanceof AppError && error.code === "meta_unavailable") return NextResponse.json({ error: "unavailable" }, { status: 503, headers: HEADERS });
    logger.error("meta data deletion failed", { error: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: "server_error" }, { status: 500, headers: HEADERS });
  }
}
