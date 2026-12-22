import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { ONLINE_PAY_LIMITS } from "@/domain/online-pay";
import { mobileKey } from "@/server/mobile/crypto";

/**
 * The payment page link the member app opens in its browser (no sign-in cookie there). The signature
 * binds the purchase, gym, member and expiry; the page still re-checks the purchase belongs to them.
 */

const TTL = ONLINE_PAY_LIMITS.linkTtlSeconds;

function sign(purchaseId: string, gymId: string, memberId: string, exp: number) {
  return createHmac("sha256", mobileKey("pay-link")).update(`${purchaseId}|${gymId}|${memberId}|${exp}`).digest("base64url");
}

export function payLinkPath(purchaseId: string, gymId: string, memberId: string, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + TTL;
  const qs = new URLSearchParams({ g: gymId, m: memberId, e: String(exp), s: sign(purchaseId, gymId, memberId, exp) });
  return `/pay/${encodeURIComponent(purchaseId)}?${qs}`;
}

/** Who the link was issued to, or null if it's tampered with or expired. */
export function verifyPayLink(purchaseId: string, params: URLSearchParams, now = Date.now()): { gymId: string; memberId: string } | null {
  const g = params.get("g");
  const m = params.get("m");
  const e = Number(params.get("e"));
  const s = params.get("s");
  if (!g || !m || !s || !Number.isInteger(e)) return null;
  const nowSec = Math.floor(now / 1000);
  if (e < nowSec || e > nowSec + TTL + 60) return null;
  const expected = Buffer.from(sign(purchaseId, g, m, e));
  const given = Buffer.from(s);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return { gymId: g, memberId: m };
}
