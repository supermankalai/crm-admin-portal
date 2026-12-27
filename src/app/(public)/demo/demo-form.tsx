"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarCheck, Loader2 } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import type { z } from "zod";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { BEST_TIMES, demoRequestSchema } from "@/lib/validation/demo";
import { requestDemoAction } from "./actions";

type Values = z.input<typeof demoRequestSchema>;
const FIELDS = ["contactName", "gymName", "phone", "email", "city", "bestTime", "message"] as const;

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-sm text-destructive">
      {message}
    </p>
  );
}

/** Book a demo: who to call, and when. On success the form gives way to a thank-you. */
export function DemoForm() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const form = useForm<Values, unknown, z.output<typeof demoRequestSchema>>({
    resolver: zodResolver(demoRequestSchema),
    defaultValues: { contactName: "", gymName: "", phone: "", email: "", city: "", bestTime: "Any time", message: "" },
  });
  const e = form.formState.errors;

  const submit = form.handleSubmit(() =>
    startTransition(async () => {
      const result = await requestDemoAction(form.getValues());
      if (result.ok) return setSentTo(result.data.email);
      for (const [field, messages] of Object.entries(result.fieldErrors ?? {})) {
        const name = FIELDS.find((f) => f === field);
        if (name && messages[0]) form.setError(name, { message: messages[0] });
      }
      toast.error(result.error);
    }),
  );

  if (sentTo) {
    return (
      <div role="status" className="grid animate-rise-in justify-items-center gap-3 py-6 text-center">
        <span className="grid size-12 place-items-center rounded-full bg-good/15">
          <CalendarCheck className="size-6 text-good-text" aria-hidden />
        </span>
        <h2 className="type-title">Thanks. We&apos;ll call you to fix a time.</h2>
        <p className="max-w-sm text-muted-foreground">
          We&apos;ve sent a note to <span className="font-medium text-foreground">{sentTo}</span>. Someone from our team will call you, usually within one working day.
        </p>
        <Link href="/about" className={cn(buttonVariants({ variant: "outline" }), "mt-2")}>
          Read about GymPilot
        </Link>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="contactName">Your name</Label>
          <Input id="contactName" autoComplete="name" aria-invalid={!!e.contactName} aria-describedby="contactName-error" {...form.register("contactName")} />
          <FieldError id="contactName-error" message={e.contactName?.message} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="gymName">Gym name</Label>
          <Input id="gymName" autoComplete="organization" aria-invalid={!!e.gymName} aria-describedby="gymName-error" {...form.register("gymName")} />
          <FieldError id="gymName-error" message={e.gymName?.message} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="phone">Mobile number</Label>
          <Input id="phone" type="tel" autoComplete="tel" placeholder="+91 98765 43210" aria-invalid={!!e.phone} aria-describedby="phone-error" {...form.register("phone")} />
          <FieldError id="phone-error" message={e.phone?.message} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" autoComplete="email" aria-invalid={!!e.email} aria-describedby="email-error" {...form.register("email")} />
          <FieldError id="email-error" message={e.email?.message} />
        </div>
        <div className="grid gap-2 sm:col-span-2">
          <Label htmlFor="city">City</Label>
          <Input id="city" autoComplete="address-level2" aria-invalid={!!e.city} aria-describedby="city-error" {...form.register("city")} />
          <FieldError id="city-error" message={e.city?.message} />
        </div>
      </div>

      <fieldset className="grid gap-2" aria-describedby="bestTime-error">
        <legend className="mb-2 text-sm font-medium">Best time to call</legend>
        <div className="flex flex-wrap gap-2">
          {BEST_TIMES.map((t) => (
            <label
              key={t}
              className="cursor-pointer rounded-full border bg-card px-3.5 py-1.5 text-sm transition-colors hover:bg-accent has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring motion-reduce:transition-none"
            >
              <input type="radio" value={t} className="sr-only" {...form.register("bestTime")} />
              {t}
            </label>
          ))}
        </div>
        <FieldError id="bestTime-error" message={e.bestTime?.message} />
      </fieldset>

      <div className="grid gap-2">
        <Label htmlFor="message">
          Anything we should know? <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Textarea id="message" rows={3} placeholder="For example: two branches, about 400 members" aria-invalid={!!e.message} aria-describedby="message-error" {...form.register("message")} />
        <FieldError id="message-error" message={e.message?.message} />
      </div>

      <Button type="submit" size="lg" disabled={pending} className="mt-1">
        {pending && <Loader2 className="animate-spin" aria-hidden />} Book a demo
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        We use these details only to arrange your demo. See our{" "}
        <Link href="/privacy" className="underline underline-offset-4">
          privacy policy
        </Link>
        .
      </p>
    </form>
  );
}
