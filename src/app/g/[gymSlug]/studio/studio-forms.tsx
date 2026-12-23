"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { setPlanIncludesStudioAction, setStudioEnabledAction } from "./actions";

/** "Show Studio to members". The first time it's switched on, plans of 6 months and longer get ticked. */
export function StudioSwitch({ gymSlug, enabled, readOnly }: { gymSlug: string; enabled: boolean; readOnly: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
      <input
        type="checkbox"
        role="switch"
        className="size-5"
        checked={enabled}
        disabled={readOnly || pending}
        onChange={(ev) =>
          startTransition(async () => {
            const r = await setStudioEnabledAction(gymSlug, { enabled: ev.target.checked });
            if (!r.ok) return void toast.error(r.error);
            toast.success(r.data.enabled ? "Studio is on for your members." : "Studio is hidden from members.");
            router.refresh();
          })
        }
      />
      Show Studio to members
    </label>
  );
}

export function PlanStudioTick({ gymSlug, planId, label, included, readOnly }: { gymSlug: string; planId: string; label: string; included: boolean; readOnly: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm">
      <input
        type="checkbox"
        className="size-5"
        checked={included}
        disabled={readOnly || pending}
        onChange={(ev) =>
          startTransition(async () => {
            const r = await setPlanIncludesStudioAction(gymSlug, { planId, included: ev.target.checked });
            if (!r.ok) return void toast.error(r.error);
            router.refresh();
          })
        }
      />
      {label}
    </label>
  );
}
