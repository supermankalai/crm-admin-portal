"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, PackageCheck, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cancelOrderAction, collectOrderAction, markReadyAction } from "../actions";

const METHODS = [
  { value: "CASH", label: "Cash" },
  { value: "TRANSFER", label: "UPI / bank transfer" },
  { value: "CARD", label: "Card" },
] as const;

/** Buttons for one open order: Mark ready (Placed), Collected (Ready), Cancel (both). */
export function OrderActions({ gymSlug, orderId, number, status, total }: { gymSlug: string; orderId: string; number: number; status: "PLACED" | "READY"; total: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [dialog, setDialog] = useState<"collect" | "cancel" | null>(null);
  const [method, setMethod] = useState<(typeof METHODS)[number]["value"]>("CASH");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) {
        toast.error(r.error ?? "Something went wrong.");
        router.refresh();
        return;
      }
      toast.success(done);
      setDialog(null);
      router.refresh();
    });

  return (
    <div className="flex gap-2">
      <Button variant="ghost" size="sm" disabled={pending} onClick={() => setDialog("cancel")}>
        <X aria-hidden /> Cancel
      </Button>
      {status === "PLACED" ? (
        <Button size="sm" disabled={pending} onClick={() => run(() => markReadyAction(gymSlug, { orderId }), `Order #${number} is ready. The member was told.`)}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <PackageCheck aria-hidden />} Mark ready
        </Button>
      ) : (
        <Button size="sm" disabled={pending} onClick={() => setDialog("collect")}>
          <Check aria-hidden /> Collected
        </Button>
      )}

      <Dialog open={dialog === "collect"} onOpenChange={(o) => !pending && setDialog(o ? "collect" : null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Order #{number} collected</DialogTitle>
            <DialogDescription>How did the member pay {total}? This records the payment and an invoice.</DialogDescription>
          </DialogHeader>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Paid by</legend>
            {METHODS.map((m) => (
              <label key={m.value} className="flex items-center gap-2 text-sm">
                <input type="radio" name={`method-${orderId}`} value={m.value} checked={method === m.value} onChange={() => setMethod(m.value)} />
                {m.label}
              </label>
            ))}
          </fieldset>
          <div className="grid gap-2">
            <Label htmlFor={`ref-${orderId}`}>Reference (optional)</Label>
            <Input id={`ref-${orderId}`} value={reference} maxLength={100} placeholder="UPI transaction ID" onChange={(e) => setReference(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => setDialog(null)}>
              Back
            </Button>
            <Button disabled={pending} onClick={() => run(() => collectOrderAction(gymSlug, { orderId, method, reference }), `Order #${number} collected and paid.`)}>
              {pending && <Loader2 className="animate-spin" aria-hidden />} Mark collected
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "cancel"} onOpenChange={(o) => !pending && setDialog(o ? "cancel" : null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cancel order #{number}?</DialogTitle>
            <DialogDescription>The member is told. Nothing is charged.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor={`reason-${orderId}`}>Reason for the member (optional)</Label>
            <Textarea id={`reason-${orderId}`} value={reason} maxLength={200} placeholder="Sold out, sorry. New stock next week." onChange={(e) => setReason(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => setDialog(null)}>
              Keep order
            </Button>
            <Button variant="destructive" disabled={pending} onClick={() => run(() => cancelOrderAction(gymSlug, { orderId, reason }), `Order #${number} cancelled.`)}>
              {pending && <Loader2 className="animate-spin" aria-hidden />} Cancel order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
