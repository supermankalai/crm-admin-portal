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
    <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm font-medium">
      <span className="relative inline-flex">
        <input
          type="checkbox"
          role="switch"
          className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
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
        <span
          aria-hidden
          className="h-6 w-11 rounded-full bg-muted-foreground/30 transition-colors peer-checked:bg-good peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-disabled:opacity-50 after:absolute after:left-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5"
        />
      </span>
      Show Studio to members
    </label>
  );
}

export function PlanStudioTick({ gymSlug, planId, label, included, readOnly }: { gymSlug: string; planId: string; label: string; included: boolean; readOnly: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
      <input
        type="checkbox"
        className="size-[18px] accent-foreground"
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
