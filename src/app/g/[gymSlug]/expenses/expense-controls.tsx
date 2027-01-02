"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { approveExpenseAction, declineExpenseAction } from "./actions";

/** A filter menu that sends its form as soon as it changes. */
export function FilterSelect({ name, value, label, options, className }: { name: string; value: string; label: string; options: { value: string; label: string }[]; className?: string }) {
  return (
    <NativeSelect name={name} defaultValue={value} aria-label={label} className={className} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </NativeSelect>
  );
}

/** Approve, or decline with a reason the person who added it sees (owners). */
export function ApprovalButtons({ gymSlug, expenseId, what }: { gymSlug: string; expenseId: string; what: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const approve = () =>
    start(async () => {
      const r = await approveExpenseAction(gymSlug, { expenseId });
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${what} approved.`);
      router.refresh();
    });

  const decline = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await declineExpenseAction(gymSlug, { expenseId, reason });
      if (!r.ok) return void setError(r.fieldErrors?.reason?.[0] ?? r.error);
      toast.success(`${what} declined.`);
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <div className="flex shrink-0 gap-2">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => setOpen(true)}>
        <X aria-hidden /> Decline
      </Button>
      <Button size="sm" disabled={pending} onClick={approve}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />} Approve
      </Button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <form onSubmit={decline} noValidate className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Decline {what}?</DialogTitle>
              <DialogDescription>It won&apos;t count anywhere. The person who added it sees your reason.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor={`decline-${expenseId}`}>Reason</Label>
              <Textarea id={`decline-${expenseId}`} value={reason} maxLength={200} rows={3} placeholder="Already paid by me last week" onChange={(e) => setReason(e.target.value)} aria-invalid={!!error} />
              {error && <p className="text-sm text-destructive">{error}</p>}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={pending}>
                {pending && <Loader2 className="animate-spin" aria-hidden />} Decline
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
