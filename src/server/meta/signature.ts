import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Meta signs its calls with the app secret: webhooks carry `X-Hub-Signature-256: sha256=<hex>` (HMAC
 * of the raw body), the data-deletion callback a `signed_request` (`<sig>.<payload>`, base64url).
 */

function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

export function verifyMetaSignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const given = header.slice(7);
  if (!/^[0-9a-f]{64}$/i.test(given)) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  return safeEqual(Buffer.from(given, "hex"), expected);
}

export function parseSignedRequest(signed: string, secret: string): { user_id: string } | null {
  const [sig, payload] = signed.split(".", 2);
  if (!sig || !payload) return null;
  const expected = createHmac("sha256", secret).update(payload).digest();
  if (!safeEqual(Buffer.from(sig, "base64url"), expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { algorithm?: string; user_id?: unknown };
    if (data.algorithm?.toUpperCase() !== "HMAC-SHA256") return null;
    if (typeof data.user_id !== "string" && typeof data.user_id !== "number") return null;
    return { user_id: String(data.user_id) };
  } catch {
    return null;
  }
}
