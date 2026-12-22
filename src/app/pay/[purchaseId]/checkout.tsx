"use client";

import { useState } from "react";
import Script from "next/script";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

type RazorpayResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayInstance = { open: () => void; on: (event: string, cb: (e: { error?: { description?: string } }) => void) => void };
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

const RETURN_URL = (id: string) => `fitcrm://pay-return?purchase=${encodeURIComponent(id)}`;

type Props = {
  purchaseId: string;
  link: { g: string; m: string; e: string; s: string };
  keyId: string;
  orderId: string;
  amountMinor: number;
  currency: string;
  gymName: string;
  planName: string;
  memberName: string;
  color: string;
  label: string;
  nonce?: string;
};

/** Razorpay Standard Checkout; its signed reply is sent to the server, which applies the payment. */
export function Checkout(p: Props) {
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<{ kind: "idle" | "confirming" | "paid" | "unfinished" | "error"; message?: string }>({ kind: "idle" });

  const confirm = async (r: RazorpayResponse) => {
    setState({ kind: "confirming" });
    try {
      const res = await fetch(`/api/pay/${encodeURIComponent(p.purchaseId)}/confirm`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...p.link, ...r }) });
      const body = (await res.json().catch(() => ({}))) as { message?: string; error?: { message?: string } };
      if (!res.ok) return setState({ kind: "error", message: body.error?.message ?? "We couldn't confirm this payment yet. We'll let you know when it's confirmed." });
      setState({ kind: "paid", message: body.message });
      window.location.href = RETURN_URL(p.purchaseId);
    } catch {
      setState({ kind: "error", message: "We couldn't confirm this payment yet. We'll let you know when it's confirmed." });
    }
  };

  const open = () => {
    if (!window.Razorpay) return;
    const rzp = new window.Razorpay({
      key: p.keyId,
      order_id: p.orderId,
      amount: p.amountMinor,
      currency: p.currency,
      name: p.gymName,
      description: `${p.planName} membership`,
      prefill: { name: p.memberName },
      theme: { color: p.color },
      handler: (r: RazorpayResponse) => void confirm(r),
      modal: { ondismiss: () => setState((s) => (s.kind === "idle" ? { kind: "unfinished" } : s)) },
    });
    rzp.on("payment.failed", (e) => setState({ kind: "unfinished", message: e.error?.description }));
    rzp.open();
  };

  if (state.kind === "paid") {
    return (
      <section className="grid gap-3" aria-live="polite">
        <p className="text-lg font-semibold">{state.message ?? "Paid."}</p>
        <Button asChild size="lg">
          <a href={RETURN_URL(p.purchaseId)}>Back to the app</a>
        </Button>
      </section>
    );
  }

  return (
    <section className="grid gap-3" aria-live="polite">
      <Script src="https://checkout.razorpay.com/v1/checkout.js" nonce={p.nonce} onReady={() => setReady(true)} />
      {state.kind === "unfinished" && <p className="text-sm text-destructive">Payment not finished{state.message ? `: ${state.message}` : ""}</p>}
      {state.kind === "error" && <p className="text-sm text-destructive">{state.message}</p>}
      <Button size="lg" className="min-h-12" disabled={!ready || state.kind === "confirming"} onClick={open}>
        {(state.kind === "confirming" || !ready) && <Loader2 className="animate-spin" aria-hidden />}
        {state.kind === "confirming" ? "Confirming…" : state.kind === "unfinished" ? "Try again" : p.label}
      </Button>
      <Button asChild variant="ghost">
        <a href={RETURN_URL(p.purchaseId)}>Back to the app</a>
      </Button>
    </section>
  );
}
