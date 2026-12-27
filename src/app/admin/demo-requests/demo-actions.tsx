"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { setDemoRequestStatusAction } from "../actions";

/** "Mark contacted" once you've called them; "Back to new" undoes it. */
export function DemoStatusButton({ requestId, status }: { requestId: string; status: "NEW" | "CONTACTED" }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const next = status === "NEW" ? "CONTACTED" : "NEW";
  return (
    <Button
      type="button"
      size="sm"
      variant={next === "CONTACTED" ? "default" : "outline"}
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const r = await setDemoRequestStatusAction({ requestId, status: next });
          if (!r.ok) return void toast.error(r.error);
          toast.success(next === "CONTACTED" ? "Marked contacted." : "Moved back to new.");
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : next === "CONTACTED" ? <Check aria-hidden /> : <RotateCcw aria-hidden />}
      {next === "CONTACTED" ? "Mark contacted" : "Back to new"}
    </Button>
  );
}
