"use client";

import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { deleteBannerAction, moveBannerAction, setBannerActiveAction } from "./actions";

/** On/off switch: saves straight away, falls back if the save fails (for example over the limit). */
export function BannerSwitch({ gymSlug, bannerId, name, checked, disabled }: { gymSlug: string; bannerId: string; name: string; checked: boolean; disabled: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [shown, setShown] = useOptimistic(checked);
  const save = (value: boolean) =>
    start(async () => {
      setShown(value);
      const r = await setBannerActiveAction(gymSlug, { bannerId, isActive: value });
      if (!r.ok) return void toast.error(r.error);
      router.refresh();
    });
  return (
    <span className="relative inline-flex">
      <input
        type="checkbox"
        role="switch"
        className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        aria-label={`On: ${name}`}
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

export function MoveButtons({ gymSlug, bannerId, name, first, last }: { gymSlug: string; bannerId: string; name: string; first: boolean; last: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const move = (direction: "up" | "down") =>
    start(async () => {
      const r = await moveBannerAction(gymSlug, { bannerId, direction });
      if (!r.ok) return void toast.error(r.error);
      router.refresh();
    });
  return (
    <>
      <Button variant="ghost" size="icon" aria-label={`Move up: ${name}`} disabled={first || pending} onClick={() => move("up")}>
        <ArrowUp aria-hidden />
      </Button>
      <Button variant="ghost" size="icon" aria-label={`Move down: ${name}`} disabled={last || pending} onClick={() => move("down")}>
        <ArrowDown aria-hidden />
      </Button>
    </>
  );
}

export function DeleteBannerButton({ gymSlug, bannerId, name }: { gymSlug: string; bannerId: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      title={`Delete "${name}"?`}
      description="It disappears from the app straight away. Its image is deleted too."
      confirmLabel="Delete banner"
      trigger={(open) => (
        <Button variant="ghost" size="sm" className="text-destructive" onClick={open} aria-label={`Delete ${name}`}>
          <Trash2 aria-hidden /> Delete
        </Button>
      )}
      onConfirm={async () => {
        const r = await deleteBannerAction(gymSlug, { bannerId });
        if (!r.ok) {
          toast.error(r.error);
          return false;
        }
        toast.success("Banner deleted.");
        router.refresh();
        return true;
      }}
    />
  );
}
