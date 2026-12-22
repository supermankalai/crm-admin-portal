"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { checkOnlinePurchaseAction } from "./actions";

const RESULT: Record<string, string> = {
  PAID: "Paid: the membership, invoice and payment are recorded.",
  FAILED: "The payment didn't go through.",
  EXPIRED: "This payment link expired.",
  CREATED: "No payment yet.",
};

/**
 * "Check now" asks Razorpay again for an open purchase; "Apply now" retries one whose money was
 * received but couldn't be applied (after fixing the cause, for example un-archiving the plan).
 */
export function CheckPurchaseButton({ gymSlug, purchaseId, apply, disabled }: { gymSlug: string; purchaseId: string; apply: boolean; disabled: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      const r = await checkOnlinePurchaseAction(gymSlug, { purchaseId });
      if (!r.ok) return void toast.error(r.error);
      const status = r.data.status ?? "CREATED";
      if (status === "PAID") toast.success(RESULT.PAID);
      else toast.info(RESULT[status] ?? RESULT.CREATED);
      router.refresh();
    });
  return (
    <Button size="sm" variant={apply ? "default" : "outline"} disabled={disabled || pending} onClick={run}>
      <RefreshCw className={pending ? "animate-spin" : undefined} aria-hidden />
      {apply ? "Apply now" : "Check now"}
    </Button>
  );
}
