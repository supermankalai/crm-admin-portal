"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GUEST_PASS_LIMITS, guestPassSettingsSchema, type GuestPassSettingsInput } from "@/lib/validation/guest-freeze";
import { guestPassSettingsAction } from "../actions";

/** Guest passes and the referral reward, as the owner sets them on the Lead forms page. */
export function GuestPassForm({ gymSlug, initial, canWrite }: { gymSlug: string; initial: GuestPassSettingsInput; canWrite: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const form = useForm<GuestPassSettingsInput>({ resolver: zodResolver(guestPassSettingsSchema), defaultValues: initial });
  const enabled = useWatch({ control: form.control, name: "guestPassEnabled" });
  const reward = useWatch({ control: form.control, name: "referralRewardDays" });
  const errors = form.formState.errors;
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={form.handleSubmit((values) =>
        start(async () => {
          const r = await guestPassSettingsAction(gymSlug, values);
          if (!r.ok) {
            for (const [f, m] of Object.entries(r.fieldErrors ?? {})) if (m?.[0]) form.setError(f as keyof GuestPassSettingsInput, { message: m[0] });
            return void toast.error(r.error);
          }
          toast.success("Saved.");
          router.refresh();
        })
      )}
    >
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4" disabled={!canWrite} {...form.register("guestPassEnabled")} />
        <span>
          <span className="font-medium">Members can send guest passes</span>
          <span className="block text-muted-foreground">From Bring a friend in the app: one free visit for a friend, sent on WhatsApp from the member&apos;s phone. The friend arrives as a Referral lead.</span>
        </span>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="passes-per-month">Guest passes per member each month</Label>
          <Input
            id="passes-per-month"
            type="number"
            min={1}
            max={GUEST_PASS_LIMITS.maxPerMonth}
            disabled={!canWrite || !enabled}
            {...form.register("guestPassesPerMonth", { valueAsNumber: true })}
            aria-invalid={!!errors.guestPassesPerMonth}
          />
          {errors.guestPassesPerMonth && <p className="text-sm text-destructive">{errors.guestPassesPerMonth.message}</p>}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="reward-days">Days added when a friend joins</Label>
          <Input id="reward-days" type="number" min={0} max={GUEST_PASS_LIMITS.maxRewardDays} disabled={!canWrite} {...form.register("referralRewardDays", { valueAsNumber: true })} aria-invalid={!!errors.referralRewardDays} />
          {errors.referralRewardDays && <p className="text-sm text-destructive">{errors.referralRewardDays.message}</p>}
        </div>
      </div>
      <p className="text-[13px] text-muted-foreground">
        {Number(reward) > 0
          ? `When a friend a member brought pays for their first plan, ${reward} days are added to that member's plan, once.`
          : "No reward: members still see who they brought."}{" "}
        Friends who use a member&apos;s share link on the join page count too.
      </p>
      {canWrite && (
        <div>
          <Button type="submit" disabled={pending}>
            {pending && <Loader2 className="animate-spin" aria-hidden />} Save
          </Button>
        </div>
      )}
    </form>
  );
}
