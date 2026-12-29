"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Loader2 } from "lucide-react";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { LEAD_GOAL_LABELS, LEAD_GOALS, PREFERRED_TIME_LABELS, PREFERRED_TIMES } from "@/domain/marketing";
import { joinFormSchema } from "@/lib/validation/marketing";
import { submitJoinFormAction } from "./actions";

type Values = z.input<typeof joinFormSchema>;

export function JoinForm({ slug, gymName, src, campaign, referral = "", color }: { slug: string; gymName: string; src: string; campaign: string; referral?: string; color: string | null }) {
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const form = useForm<Values, unknown, z.output<typeof joinFormSchema>>({
    resolver: zodResolver(joinFormSchema),
    defaultValues: { name: "", phone: "", goal: null, preferredTime: null, consent: false, whatsappUpdates: false, website: "", src, c: campaign, ref: referral },
  });
  const errors = form.formState.errors;

  if (done) {
    return (
      <div className="flex animate-rise-in flex-col items-center gap-3 rounded-[22px] border bg-card p-8 text-center shadow-card" role="status">
        <CheckCircle2 className="size-10 text-green-600" aria-hidden />
        <p className="text-lg font-semibold">Thanks! We&apos;ll message you soon.</p>
      </div>
    );
  }

  const onSubmit = form.handleSubmit((values) =>
    start(async () => {
      setError(null);
      const r = await submitJoinFormAction(slug, values);
      if (r.ok) setDone(true);
      else {
        setError(r.error);
        for (const [field, messages] of Object.entries(r.fieldErrors ?? {})) form.setError(field as keyof Values, { message: messages[0] });
      }
    })
  );

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <div className="grid gap-1.5">
        <Label htmlFor="name">Your name</Label>
        <Input id="name" autoComplete="name" {...form.register("name")} aria-invalid={!!errors.name} />
        {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="phone">Mobile number</Label>
        <Input id="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" {...form.register("phone")} aria-invalid={!!errors.phone} />
        {errors.phone && <p className="text-sm text-destructive">{errors.phone.message}</p>}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="goal">Your goal (optional)</Label>
        <NativeSelect id="goal" {...form.register("goal", { setValueAs: (v) => v || null })}>
          <option value="">Choose…</option>
          {LEAD_GOALS.map((g) => (
            <option key={g} value={g}>{LEAD_GOAL_LABELS[g]}</option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="preferredTime">Best time for you (optional)</Label>
        <NativeSelect id="preferredTime" {...form.register("preferredTime", { setValueAs: (v) => v || null })}>
          <option value="">Choose…</option>
          {PREFERRED_TIMES.map((t) => (
            <option key={t} value={t}>{PREFERRED_TIME_LABELS[t]}</option>
          ))}
        </NativeSelect>
      </div>
      {/* Honeypot: hidden from people, filled in by bots. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="website">Website</label>
        <input id="website" tabIndex={-1} autoComplete="off" {...form.register("website")} />
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4" {...form.register("consent")} />
        <span>Send me offers and news from the gym on WhatsApp or SMS. You can stop any time.</span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4" {...form.register("whatsappUpdates")} />
        <span>
          Send me WhatsApp messages from {gymName} about my free trial and my membership (welcome, receipts, renewal reminders). Reply STOP to end them.
        </span>
      </label>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <Button type="submit" size="lg" disabled={pending} style={color ? { backgroundColor: color } : undefined}>
        {pending && <Loader2 className="animate-spin" aria-hidden />} Book my free trial
      </Button>
      <p className="text-xs text-muted-foreground">We only use your number to arrange your trial{" "}and, if you tick a box, to send you the messages you chose.</p>
    </form>
  );
}
