import { NextResponse, type NextRequest } from "next/server";
import { AppError } from "@/server/errors";
import { logger } from "@/server/logger";
import { enforce, RateLimitError } from "@/server/security/rate-limit";
import { getRequestMeta } from "@/server/security/request-meta";
import { confirmCheckout, type CheckoutReply } from "@/server/services/online-pay/webhook";

/**
 * POST /api/pay/<purchaseId>/confirm: the payment page's reply after Razorpay Checkout. Needs the
 * signed pay link's parameters and Razorpay's checkout signature; see confirmCheckout.
 */

const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const RULE = { name: "pay-confirm:ip", limit: 30, windowSeconds: 15 * 60 };

export async function POST(request: NextRequest, { params }: { params: Promise<{ purchaseId: string }> }) {
  try {
    const { purchaseId } = await params;
    const meta = await getRequestMeta();
    await enforce([[RULE, meta.ip ?? "unknown"]]);
    const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object") return NextResponse.json({ error: { code: "invalid_body", message: "Invalid request." } }, { status: 400, headers: HEADERS });
    const str = (k: keyof CheckoutReply) => (typeof raw[k] === "string" ? (raw[k] as string).slice(0, 200) : undefined);
    const reply: CheckoutReply = { g: str("g"), m: str("m"), e: str("e"), s: str("s"), razorpay_order_id: str("razorpay_order_id"), razorpay_payment_id: str("razorpay_payment_id"), razorpay_signature: str("razorpay_signature") };
    return NextResponse.json(await confirmCheckout(purchaseId.slice(0, 64), reply), { headers: HEADERS });
  } catch (error) {
    if (error instanceof RateLimitError) return NextResponse.json({ error: { code: "rate_limited", message: error.message } }, { status: 429, headers: HEADERS });
    if (error instanceof AppError) return NextResponse.json({ error: { code: error.code, message: error.message } }, { status: error.status, headers: HEADERS });
    logger.error("pay confirm error", { error });
    return NextResponse.json({ error: { code: "internal", message: "Something went wrong. If money was taken, it will be applied automatically." } }, { status: 500, headers: HEADERS });
  }
}
