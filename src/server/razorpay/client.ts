import "server-only";

/**
 * A small client for the Razorpay REST API (v1), used with each gym's own keys. No SDK: four calls,
 * Basic auth, a 10 second timeout. Errors become RazorpayError with a message staff can act on.
 */

export type RazorpayKeys = { keyId: string; keySecret: string };

export type RzpPayment = {
  id: string;
  amount: number;
  currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
  order_id: string;
  error_description?: string | null;
};

export interface RazorpayApi {
  /** A harmless read that fails when the keys are wrong. */
  verifyKeys(): Promise<void>;
  createOrder(o: { amount: number; currency: "INR"; receipt: string; notes: Record<string, string> }): Promise<{ id: string; amount: number; currency: string }>;
  orderPayments(orderId: string): Promise<RzpPayment[]>;
  capture(paymentId: string, amount: number, currency: string): Promise<RzpPayment>;
}

export class RazorpayError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = "RazorpayError";
  }
}

const BASE = "https://api.razorpay.com/v1";
const TIMEOUT_MS = 10_000;

function realRazorpay(keys: RazorpayKeys): RazorpayApi {
  const auth = `Basic ${Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString("base64")}`;
  async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${BASE}${path}`, {
        method,
        headers: { Authorization: auth, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
    } catch {
      throw new RazorpayError("Couldn't reach Razorpay. Try again.", 0);
    }
    const json = (await res.json().catch(() => ({}))) as { error?: { description?: string } };
    if (res.status === 401) throw new RazorpayError("Razorpay didn't accept these keys. Check the Key ID and Key Secret.", 401);
    if (!res.ok) throw new RazorpayError(json.error?.description ? `Razorpay: ${json.error.description}` : "Razorpay couldn't complete the request. Try again.", res.status);
    return json as T;
  }
  return {
    async verifyKeys() {
      await call("GET", "/orders?count=1");
    },
    createOrder: (o) => call("POST", "/orders", { ...o, payment_capture: true }),
    async orderPayments(orderId) {
      return (await call<{ items: RzpPayment[] }>("GET", `/orders/${encodeURIComponent(orderId)}/payments`)).items ?? [];
    },
    capture: (paymentId, amount, currency) => call("POST", `/payments/${encodeURIComponent(paymentId)}/capture`, { amount, currency }),
  };
}

type Factory = (keys: RazorpayKeys) => RazorpayApi;
let factory: Factory = realRazorpay;

export function razorpay(keys: RazorpayKeys): RazorpayApi {
  return factory(keys);
}

/** Tests only: answer Razorpay calls with a fake (null restores the real client). */
export function setRazorpayFactory(f: Factory | null) {
  factory = f ?? realRazorpay;
}
