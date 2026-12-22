import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

const cspFor = (path: string) => proxy(new NextRequest(`http://localhost:3000${path}`)).headers.get("Content-Security-Policy") ?? "";

describe("proxy CSP", () => {
  it("lets only the payment page load Razorpay Checkout", () => {
    const pay = cspFor("/pay/abc123?g=x");
    expect(pay).toMatch(/script-src [^;]*https:\/\/checkout\.razorpay\.com/);
    expect(pay).toMatch(/frame-src https:\/\/api\.razorpay\.com https:\/\/checkout\.razorpay\.com/);
    expect(pay).toMatch(/connect-src [^;]*https:\/\/api\.razorpay\.com/);
    for (const path of ["/login", "/payments", "/meta/whatsapp", "/payx"]) expect(cspFor(path)).not.toContain("razorpay");
  });
});
