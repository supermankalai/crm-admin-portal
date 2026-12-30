"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { markLeavingContactedAction } from "../actions";

export function MarkContacted({ gymSlug, memberId, name }: { gymSlug: string; memberId: string; name: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      aria-label={`Mark ${name} as contacted`}
      onClick={() =>
        startTransition(async () => {
          const r = await markLeavingContactedAction(gymSlug, { memberId });
          if (!r.ok) return void toast.error(r.error);
          toast.success(`${name} marked as contacted.`);
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />} Mark contacted
    </Button>
  );
}
