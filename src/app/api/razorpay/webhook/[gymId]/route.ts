import { NextResponse, type NextRequest } from "next/server";
import { AppError } from "@/server/errors";
import { logger } from "@/server/logger";
import { handleRazorpayWebhook } from "@/server/services/online-pay/webhook";

/**
 * POST /api/razorpay/webhook/<gymId>: the gym's own Razorpay account's webhook (payment.captured,
 * order.paid, payment.failed). The gym id only picks which webhook secret to check; unsigned bodies
 * are refused. A payment that couldn't be applied answers 500, so Razorpay tries again.
 */

const MAX_BODY_BYTES = 256 * 1024;
const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const ID = /^[a-z0-9]{10,40}$/;

export async function POST(request: NextRequest, { params }: { params: Promise<{ gymId: string }> }) {
  try {
    const { gymId } = await params;
    if (!ID.test(gymId)) return NextResponse.json({ error: "not_found" }, { status: 404, headers: HEADERS });
    const declared = Number(request.headers.get("content-length") ?? "");
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413, headers: HEADERS });
    const body = await request.text();
    if (body.length > MAX_BODY_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413, headers: HEADERS });
    const result = await handleRazorpayWebhook(gymId, body, request.headers.get("x-razorpay-signature"));
    return NextResponse.json({ ok: true, ...result }, { headers: HEADERS });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ error: error.code }, { status: error.status, headers: HEADERS });
    logger.error("razorpay webhook error", { error });
    return NextResponse.json({ error: "internal" }, { status: 500, headers: HEADERS });
  }
}
