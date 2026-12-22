import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/** Razorpay signs with HMAC-SHA256, hex-encoded. Compared in constant time; never throws. */
function hmacOk(message: string, signature: string | null | undefined, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(message, "utf8").digest("hex"));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Standard Checkout's reply: `order_id|payment_id` signed with the Key Secret. */
export function checkoutSignatureOk(orderId: string, paymentId: string, signature: string | null | undefined, keySecret: string): boolean {
  return hmacOk(`${orderId}|${paymentId}`, signature, keySecret);
}

/** A webhook: the raw body signed with the webhook secret (X-Razorpay-Signature). */
export function webhookSignatureOk(rawBody: string, signature: string | null | undefined, webhookSecret: string): boolean {
  return hmacOk(rawBody, signature, webhookSecret);
}
