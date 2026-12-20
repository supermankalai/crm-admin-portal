import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UnauthenticatedError } from "@/server/errors";
import { deletionRequestDate, recordDeletionRequest } from "@/server/services/marketing/meta/deletion";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Meta's data-deletion callback (docs/MARKETING_META.md D10): recorded, never a raw Facebook id. */

const SECRET = process.env.META_APP_SECRET!;
function signed(payload: object, secret = SECRET) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${createHmac("sha256", secret).update(body).digest("base64url")}.${body}`;
}

beforeAll(truncateAll);
afterAll(disconnectAll);

describe("data deletion callback", () => {
  it("records the request by a hash and returns a status link", async () => {
    const r = await recordDeletionRequest(signed({ algorithm: "HMAC-SHA256", user_id: "4455667788", issued_at: 1 }));
    expect(r.confirmationCode).toMatch(/^[A-Z2-7]{12}$/);
    expect(r.url).toMatch(new RegExp(`/meta/deletion\\?code=${r.confirmationCode}$`));
    const row = await getOwnerDb().metaDeletionRequest.findUniqueOrThrow({ where: { code: r.confirmationCode } });
    expect(row.userHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.userHash).not.toContain("4455667788");
    expect(await deletionRequestDate(r.confirmationCode)).toEqual(row.createdAt);
  });

  it("refuses a request Meta didn't sign", async () => {
    await expect(recordDeletionRequest(signed({ algorithm: "HMAC-SHA256", user_id: "1" }, "not-the-app-secret-0000"))).rejects.toBeInstanceOf(UnauthenticatedError);
    await expect(recordDeletionRequest("garbage")).rejects.toBeInstanceOf(UnauthenticatedError);
  });

  it("knows nothing of unknown codes", async () => {
    expect(await deletionRequestDate("AAAAAAAAAAAA")).toBeNull();
    expect(await deletionRequestDate("<script>")).toBeNull();
  });
});
