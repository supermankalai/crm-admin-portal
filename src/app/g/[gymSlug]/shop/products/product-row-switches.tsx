"use client";

import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { archiveProductAction, setProductFlagsAction } from "../actions";

/** In stock / Visible switch: saves straight away, falls back if the save fails. */
export function ProductSwitch({ gymSlug, productId, field, label, checked, disabled }: { gymSlug: string; productId: string; field: "inStock" | "isVisible"; label: string; checked: boolean; disabled: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [shown, setShown] = useOptimistic(checked);
  const save = (value: boolean) =>
    start(async () => {
      setShown(value);
      const r = await setProductFlagsAction(gymSlug, { productId, [field]: value });
      if (!r.ok) return void toast.error(r.error);
      router.refresh();
    });
  return (
    <span className="relative inline-flex">
      <input
        type="checkbox"
        role="switch"
        className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        aria-label={label}
        checked={shown}
        disabled={disabled || pending}
        onChange={(e) => save(e.target.checked)}
      />
      <span
        aria-hidden
        className="h-6 w-11 rounded-full bg-muted-foreground/30 transition-colors peer-checked:bg-emerald-600 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-disabled:opacity-50 after:absolute after:left-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5"
      />
    </span>
  );
}

export function ArchiveProductButton({ gymSlug, productId, name }: { gymSlug: string; productId: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      title={`Archive ${name}?`}
      description="It disappears from the shop and this list. Past orders keep their copy of the name and price."
      confirmLabel="Archive product"
      trigger={(open) => (
        <Button variant="ghost" size="sm" className="text-destructive" onClick={open} aria-label={`Archive ${name}`}>
          <Archive aria-hidden /> Archive
        </Button>
      )}
      onConfirm={async () => {
        const r = await archiveProductAction(gymSlug, { productId });
        if (!r.ok) {
          toast.error(r.error);
          return false;
        }
        toast.success(`${name} archived.`);
        router.refresh();
        return true;
      }}
    />
  );
}
