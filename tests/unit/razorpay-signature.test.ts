import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkoutSignatureOk, webhookSignatureOk } from "@/server/razorpay/signature";
import { payLinkPath, verifyPayLink } from "@/server/services/online-pay/link";

const hex = (secret: string, msg: string) => createHmac("sha256", secret).update(msg).digest("hex");

describe("Razorpay signatures", () => {
  it("checkout: order|payment signed with the key secret", () => {
    const sig = hex("key-secret", "order_1|pay_1");
    expect(checkoutSignatureOk("order_1", "pay_1", sig, "key-secret")).toBe(true);
    expect(checkoutSignatureOk("order_1", "pay_2", sig, "key-secret")).toBe(false);
    expect(checkoutSignatureOk("order_1", "pay_1", sig, "other-secret")).toBe(false);
    expect(checkoutSignatureOk("order_1", "pay_1", "abc", "key-secret")).toBe(false);
    expect(checkoutSignatureOk("order_1", "pay_1", "", "key-secret")).toBe(false);
  });

  it("webhook: the raw body signed with the webhook secret", () => {
    const body = '{"event":"payment.captured"}';
    const sig = hex("hook", body);
    expect(webhookSignatureOk(body, sig, "hook")).toBe(true);
    expect(webhookSignatureOk(`${body} `, sig, "hook")).toBe(false);
    expect(webhookSignatureOk(body, sig, "other")).toBe(false);
    expect(webhookSignatureOk(body, null, "hook")).toBe(false);
    expect(webhookSignatureOk(body, "zz", "hook")).toBe(false);
  });
});

describe("pay links", () => {
  const now = Date.UTC(2027, 0, 10, 10, 0, 0);
  const parts = (path: string) => {
    const [p, q] = path.split("?");
    return { id: decodeURIComponent(p.replace("/pay/", "")), params: new URLSearchParams(q) };
  };

  it("round-trips", () => {
    const { id, params } = parts(payLinkPath("pur_1", "gym_1", "mem_1", now));
    expect(id).toBe("pur_1");
    expect(verifyPayLink("pur_1", params, now + 60_000)).toEqual({ gymId: "gym_1", memberId: "mem_1" });
  });

  it("refuses a changed purchase, gym, member or expiry", () => {
    const { params } = parts(payLinkPath("pur_1", "gym_1", "mem_1", now));
    expect(verifyPayLink("pur_2", params, now)).toBeNull();
    for (const [k, v] of [["g", "gym_2"], ["m", "mem_2"], ["e", String(Math.floor(now / 1000) + 5000)]]) {
      const p = new URLSearchParams(params);
      p.set(k, v);
      expect(verifyPayLink("pur_1", p, now), k).toBeNull();
    }
  });

  it("expires after 30 minutes", () => {
    const { params } = parts(payLinkPath("pur_1", "gym_1", "mem_1", now));
    expect(verifyPayLink("pur_1", params, now + 1799_000)).not.toBeNull();
    expect(verifyPayLink("pur_1", params, now + 1801_000)).toBeNull();
  });
});
