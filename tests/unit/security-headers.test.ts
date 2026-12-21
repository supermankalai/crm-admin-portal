import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

/** Response headers per path, applying next.config's rules in order (a later rule wins, as in Next). */
async function headersFor(path: string): Promise<Record<string, string>> {
  const rules = (await nextConfig.headers!()) as { source: string; headers: { key: string; value: string }[] }[];
  const out: Record<string, string> = {};
  for (const r of rules) {
    const matches = r.source === "/:path*" || r.source === path;
    if (matches) for (const h of r.headers) out[h.key] = h.value;
  }
  return out;
}

describe("security headers", () => {
  it("keep every page isolated from windows it opens", async () => {
    expect((await headersFor("/login"))["Cross-Origin-Opener-Policy"]).toBe("same-origin");
    expect((await headersFor("/meta/whatsapp-x"))["Cross-Origin-Opener-Policy"]).toBe("same-origin");
  });

  it("let the WhatsApp connect page talk to Meta's sign-up popup", async () => {
    // Meta's Embedded Signup needs the opener link: with same-origin the SDK reports the window
    // closed at once and the FINISH message never arrives.
    expect((await headersFor("/meta/whatsapp"))["Cross-Origin-Opener-Policy"]).toBe("same-origin-allow-popups");
  });
});
