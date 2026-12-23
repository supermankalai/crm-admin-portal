import { describe, expect, it } from "vitest";
import { signedPhotoPath, signedStudioPath, verifyStudioSignature } from "@/server/mobile/files";

const now = Date.UTC(2027, 0, 10, 12, 0, 0);
const params = (p: string) => new URL(`https://x${p}`).searchParams;

describe("studio play links", () => {
  it("verifies a fresh link for its clip", () => {
    const p = signedStudioPath("clip_1234567890", "user1", "gym1", now);
    expect(p.startsWith("/api/mobile/v1/studio/clips/clip_1234567890/video?")).toBe(true);
    expect(verifyStudioSignature("clip_1234567890", params(p), now)).toEqual({ userId: "user1", gymId: "gym1" });
  });

  it("expires after 5 minutes", () => {
    const p = signedStudioPath("clip_1234567890", "user1", "gym1", now);
    expect(verifyStudioSignature("clip_1234567890", params(p), now + 299_000)).not.toBeNull();
    expect(verifyStudioSignature("clip_1234567890", params(p), now + 301_000)).toBeNull();
  });

  it("rejects a tampered signature or another clip", () => {
    const qs = params(signedStudioPath("clip_1234567890", "user1", "gym1", now));
    expect(verifyStudioSignature("clip_0000000000", qs, now)).toBeNull();
    qs.set("s", `${qs.get("s")!.slice(0, -2)}AA`);
    expect(verifyStudioSignature("clip_1234567890", qs, now)).toBeNull();
  });

  it("doesn't accept a photo link as a studio link", () => {
    expect(verifyStudioSignature("clip_1234567890", params(signedPhotoPath("clip_1234567890", "user1", "gym1", now)), now)).toBeNull();
  });
});
