import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseSignedRequest, verifyMetaSignature } from "@/server/meta/signature";

/** Meta signs webhooks (X-Hub-Signature-256) and data-deletion calls (signed_request) with the app secret. */

const secret = "s".repeat(32);
const sign = (body: string, key = secret) => `sha256=${createHmac("sha256", key).update(body).digest("hex")}`;
const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

describe("verifyMetaSignature", () => {
  const body = JSON.stringify({ object: "page", entry: [] });
  it("accepts a body signed with the app secret", () => {
    expect(verifyMetaSignature(body, sign(body), secret)).toBe(true);
  });
  it("rejects an altered body, another secret, or a missing or malformed header", () => {
    expect(verifyMetaSignature(body + " ", sign(body), secret)).toBe(false);
    expect(verifyMetaSignature(body, sign(body, "t".repeat(32)), secret)).toBe(false);
    expect(verifyMetaSignature(body, null, secret)).toBe(false);
    expect(verifyMetaSignature(body, sign(body).slice(7), secret)).toBe(false);
    expect(verifyMetaSignature(body, "sha256=zz", secret)).toBe(false);
  });
});

describe("parseSignedRequest", () => {
  const make = (payload: object, key = secret) => {
    const p = b64url(JSON.stringify(payload));
    return `${b64url(createHmac("sha256", key).update(p).digest())}.${p}`;
  };
  it("returns the user id from a valid request", () => {
    expect(parseSignedRequest(make({ algorithm: "HMAC-SHA256", user_id: "1234" }), secret)).toEqual({ user_id: "1234" });
  });
  it("rejects another secret, another algorithm, or junk", () => {
    expect(parseSignedRequest(make({ algorithm: "HMAC-SHA256", user_id: "1" }, "t".repeat(32)), secret)).toBeNull();
    expect(parseSignedRequest(make({ algorithm: "MD5", user_id: "1" }), secret)).toBeNull();
    expect(parseSignedRequest("nope", secret)).toBeNull();
    expect(parseSignedRequest(make({ algorithm: "HMAC-SHA256" }), secret)).toBeNull();
  });
});
