"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmTrialRequestAction } from "../../actions";

export function ConfirmEmailButton({ token }: { token: string }) {
  const [done, setDone] = useState<{ gymName: string; email: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (done) {
    return (
      <div className="grid gap-3 text-center" role="status">
        <CheckCircle2 className="mx-auto size-10 text-emerald-600" aria-hidden />
        <p className="font-medium">Thanks, your email is confirmed.</p>
        <p className="text-sm text-muted-foreground">
          Your request for {done.gymName} is now with our team. We review every request, usually within one working day, and we&apos;ll email {done.email} a link to set up your gym once
          it&apos;s approved.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">One click to confirm this is your email address, and your free trial request goes to our team for review.</p>
      {error && (
        <div role="alert" className="grid gap-1 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
          <Link href="/signup" className="font-medium underline underline-offset-4">
            Send a new request
          </Link>
        </div>
      )}
      <Button
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const r = await confirmTrialRequestAction(token);
            if (r.ok) setDone(r.data);
            else setError(r.error);
          })
        }
      >
        {pending && <Loader2 className="animate-spin" aria-hidden />} Confirm my email
      </Button>
    </div>
  );
}
