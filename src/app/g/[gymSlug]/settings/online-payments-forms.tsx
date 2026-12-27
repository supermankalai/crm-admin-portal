"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { razorpayKeysSchema, type RazorpayKeysInput } from "@/lib/validation/online-pay";
import { disconnectRazorpayAction, saveRazorpayKeysAction, setOnlinePayEnabledAction } from "./actions";

const Err = ({ message }: { message?: string }) => (message ? <p className="text-sm text-destructive">{message}</p> : null);

/** Key ID, Key Secret and webhook secret. Secrets are never sent back to the page once saved. */
export function RazorpayKeysForm({ gymSlug, readOnly, onDone }: { gymSlug: string; readOnly: boolean; onDone?: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const form = useForm<RazorpayKeysInput>({ resolver: zodResolver(razorpayKeysSchema), defaultValues: { keyId: "", keySecret: "", webhookSecret: "" } });
  const e = form.formState.errors;
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={form.handleSubmit((values) =>
        startTransition(async () => {
          const r = await saveRazorpayKeysAction(gymSlug, values);
          if (!r.ok) {
            for (const [k, msgs] of Object.entries(r.fieldErrors ?? {})) form.setError(k as keyof RazorpayKeysInput, { message: msgs[0] });
            return void toast.error(r.error);
          }
          toast.success("Razorpay keys saved.");
          form.reset();
          onDone?.();
          router.refresh();
        })
      )}
    >
      <fieldset disabled={readOnly || pending} className="contents">
        <div className="grid gap-2">
          <Label htmlFor="rzp-key-id">Key ID</Label>
          <Input id="rzp-key-id" autoComplete="off" placeholder="rzp_live_…" {...form.register("keyId")} aria-invalid={!!e.keyId} />
          <Err message={e.keyId?.message} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="rzp-key-secret">Key Secret</Label>
          <Input id="rzp-key-secret" type="password" autoComplete="off" {...form.register("keySecret")} aria-invalid={!!e.keySecret} />
          <Err message={e.keySecret?.message} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="rzp-webhook-secret">Webhook secret</Label>
          <Input id="rzp-webhook-secret" type="password" autoComplete="off" {...form.register("webhookSecret")} aria-invalid={!!e.webhookSecret} />
          <p className="text-xs text-muted-foreground">The secret you type when you add the webhook in Razorpay (step 2 below).</p>
          <Err message={e.webhookSecret?.message} />
        </div>
        {!readOnly && (
          <div className="flex justify-end">
            <Button type="submit">{pending && <Loader2 className="animate-spin" aria-hidden />} Check and save keys</Button>
          </div>
        )}
      </fieldset>
    </form>
  );
}

export function ReplaceKeys({ gymSlug, readOnly }: { gymSlug: string; readOnly: boolean }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Button variant="outline" disabled={readOnly} onClick={() => setOpen(true)}>
        Replace keys
      </Button>
    );
  return (
    <div className="grid w-full gap-2 rounded-md border p-4">
      <RazorpayKeysForm gymSlug={gymSlug} readOnly={readOnly} onDone={() => setOpen(false)} />
      <Button variant="ghost" onClick={() => setOpen(false)}>
        Cancel
      </Button>
    </div>
  );
}

export function DisconnectRazorpay({ gymSlug, readOnly }: { gymSlug: string; readOnly: boolean }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={(open) => (
        <Button variant="outline" disabled={readOnly} onClick={open}>
          Disconnect
        </Button>
      )}
      title="Disconnect Razorpay?"
      description="Members won't be able to pay online. Payments already started are still applied."
      confirmLabel="Disconnect"
      onConfirm={async () => {
        const r = await disconnectRazorpayAction(gymSlug, {});
        if (!r.ok) {
          toast.error(r.error);
          return false;
        }
        toast.success("Razorpay disconnected.");
        router.refresh();
        return true;
      }}
    />
  );
}

export function OnlinePaySwitch({ gymSlug, enabled, problem, readOnly }: { gymSlug: string; enabled: boolean; problem: string | null; readOnly: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const blocked = !enabled && !!problem;
  return (
    <div className="grid gap-1">
      <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm font-medium">
        <span className="relative inline-flex">
        <input
          type="checkbox"
          role="switch"
          className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          checked={enabled}
          disabled={readOnly || pending || blocked}
          aria-describedby={problem ? "online-pay-problem" : undefined}
          onChange={(ev) =>
            startTransition(async () => {
              const r = await setOnlinePayEnabledAction(gymSlug, { enabled: ev.target.checked });
              if (!r.ok) return void toast.error(r.error);
              toast.success(r.data.enabled ? "Members can now pay online." : "Online payment switched off.");
              router.refresh();
            })
          }
        />
        <span
          aria-hidden
          className="h-6 w-11 rounded-full bg-muted-foreground/30 transition-colors peer-checked:bg-good peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-disabled:opacity-50 after:absolute after:left-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5"
        />
        </span>
        Members can pay online
      </label>
      {problem && !enabled && (
        <p id="online-pay-problem" className="text-sm text-muted-foreground">
          {problem}
        </p>
      )}
    </div>
  );
}

export function CopyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-2">
      <Label htmlFor="rzp-webhook-url">{label}</Label>
      <div className="flex gap-2">
        <Input id="rzp-webhook-url" readOnly value={value} className="font-mono text-xs" />
        <Button
          type="button"
          variant="outline"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={() => navigator.clipboard.writeText(value).then(() => toast.success("Copied."), () => toast.error("Couldn't copy. Select the text and copy it."))}
        >
          <Copy aria-hidden />
        </Button>
      </div>
    </div>
  );
}
