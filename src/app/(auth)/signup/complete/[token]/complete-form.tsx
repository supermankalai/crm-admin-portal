"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { completeSignupNewUserSchema } from "@/lib/validation/signup";
import { completeSignupAction } from "../../actions";

type Values = z.input<typeof completeSignupNewUserSchema>;

function Problem({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
      {message}
    </p>
  ) : null;
}

/** Signed in as the requester: one click creates the gym. */
export function CompleteAsUser({ token, gymName }: { token: string; gymName: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="grid gap-3">
      <Problem message={error} />
      <Button
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const r = await completeSignupAction({ token });
            if (r && !r.ok) setError(r.error);
          })
        }
      >
        {pending && <Loader2 className="animate-spin" aria-hidden />} Create {gymName} and start the trial
      </Button>
    </div>
  );
}

/** A new owner: choose a password, then the account, gym and trial are created together. */
export function CompleteWithNewAccount({ token, email, defaultName, gymName }: { token: string; email: string; defaultName: string; gymName: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const form = useForm<Values>({ resolver: zodResolver(completeSignupNewUserSchema), defaultValues: { token, ownerName: defaultName, password: "", confirmPassword: "" } });
  const e = form.formState.errors;
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={form.handleSubmit(() =>
        startTransition(async () => {
          setError(null);
          const r = await completeSignupAction(form.getValues());
          if (r && !r.ok) {
            for (const [f, m] of Object.entries(r.fieldErrors ?? {})) if (m?.[0] && f in form.getValues()) form.setError(f as keyof Values, { message: m[0] });
            setError(r.error);
          }
        })
      )}
    >
      <Problem message={error} />
      <div className="grid gap-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" value={email} readOnly disabled />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="ownerName">Your full name</Label>
        <Input id="ownerName" autoComplete="name" {...form.register("ownerName")} aria-invalid={!!e.ownerName} />
        {e.ownerName && <p className="text-sm text-destructive">{e.ownerName.message}</p>}
      </div>
      <div className="grid gap-2">
        <Label htmlFor="password">Password</Label>
        <Input id="password" type="password" autoComplete="new-password" {...form.register("password")} aria-invalid={!!e.password} aria-describedby="password-hint" />
        <p id="password-hint" className="text-xs text-muted-foreground">
          At least 10 characters, with upper and lower case letters and a number.
        </p>
        {e.password && <p className="text-sm text-destructive">{e.password.message}</p>}
      </div>
      <div className="grid gap-2">
        <Label htmlFor="confirmPassword">Confirm password</Label>
        <Input id="confirmPassword" type="password" autoComplete="new-password" {...form.register("confirmPassword")} aria-invalid={!!e.confirmPassword} />
        {e.confirmPassword && <p className="text-sm text-destructive">{e.confirmPassword.message}</p>}
      </div>
      <Button type="submit" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden />} Create {gymName} and start the trial
      </Button>
    </form>
  );
}
