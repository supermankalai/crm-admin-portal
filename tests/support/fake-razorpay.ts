import type { RazorpayApi, RazorpayKeys, RzpPayment } from "@/server/razorpay/client";

/**
 * Razorpay in memory: orders the server creates, and payments a test puts on them. Install with
 * setRazorpayFactory(fake.factory). Records which key id each call used.
 */
export class FakeRazorpay {
  orders = new Map<string, { id: string; amount: number; currency: string; receipt: string; notes: Record<string, string>; keyId: string }>();
  payments = new Map<string, RzpPayment[]>();
  captured: string[] = [];
  calls: { op: string; keyId: string }[] = [];
  private n = 0;

  factory = (keys: RazorpayKeys): RazorpayApi => ({
    verifyKeys: async () => {
      this.calls.push({ op: "verify", keyId: keys.keyId });
    },
    createOrder: async (o) => {
      this.calls.push({ op: "createOrder", keyId: keys.keyId });
      const id = `order_fake${++this.n}`;
      this.orders.set(id, { id, ...o, keyId: keys.keyId });
      return { id, amount: o.amount, currency: o.currency };
    },
    orderPayments: async (orderId) => {
      this.calls.push({ op: "orderPayments", keyId: keys.keyId });
      return this.payments.get(orderId) ?? [];
    },
    capture: async (paymentId, amount, currency) => {
      this.calls.push({ op: "capture", keyId: keys.keyId });
      this.captured.push(paymentId);
      for (const list of this.payments.values()) {
        const p = list.find((x) => x.id === paymentId);
        if (p) {
          p.status = "captured";
          return { ...p, amount, currency };
        }
      }
      throw new Error("no such payment");
    },
  });

  /** Put a payment on an order (default: captured for the full order amount). */
  pay(orderId: string, over: Partial<RzpPayment> = {}): RzpPayment {
    const order = this.orders.get(orderId);
    const p: RzpPayment = { id: `pay_fake${++this.n}`, amount: order?.amount ?? 0, currency: order?.currency ?? "INR", status: "captured", order_id: orderId, ...over };
    this.payments.set(orderId, [...(this.payments.get(orderId) ?? []), p]);
    return p;
  }

  reset() {
    this.orders.clear();
    this.payments.clear();
    this.captured = [];
    this.calls = [];
  }
}
