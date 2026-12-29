"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, PauseCircle, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { addDays, formatDate, type DateString } from "@/domain/dates";
import { approveFreezeRequestAction, declineFreezeRequestAction } from "../actions";

export type FreezeRequestCardItem = {
  id: string;
  startDate: DateString;
  days: number;
  reasonLabel: string;
  note: string | null;
  createdAt: string;
  endDate: DateString;
  newEndDate: DateString;
  maxDays: number;
  usedDays: number;
  overLimit: boolean;
  problem: string | null;
};

/** A freeze the member asked for in the app, with Approve and Decline for owners and managers. */
export function FreezeRequestCard({ gymSlug, memberId, request: r, canDecide, today }: { gymSlug: string; memberId: string; request: FreezeRequestCardItem; canDecide: boolean; today: DateString }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const from = r.startDate < today ? today : r.startDate;
  const left = Math.max(r.maxDays - r.usedDays, 0);

  const approve = () =>
    start(async () => {
      const res = await approveFreezeRequestAction(gymSlug, { requestId: r.id, memberId });
      if (!res.ok) return void toast.error(res.error);
      toast.success(`Frozen from ${formatDate(res.data.freezeStart)}. The plan now ends ${formatDate(res.data.newEndDate)}.`);
      router.refresh();
    });

  const decline = () =>
    start(async () => {
      if (note.trim().length < 2) return void setNoteError("Tell the member why, in a few words.");
      const res = await declineFreezeRequestAction(gymSlug, { requestId: r.id, memberId, note: note.trim() });
      if (!res.ok) return void setNoteError(res.fieldErrors?.note?.[0] ?? res.error);
      setDeclining(false);
      toast.success("Declined. The member has been told.");
      router.refresh();
    });

  return (
    <div role="note" className="grid gap-3 rounded-[14px] bg-muted/70 p-4 text-sm">
      <div className="flex items-start gap-3">
        <PauseCircle className="mt-0.5 size-4 shrink-0 text-ring" aria-hidden />
        <div className="grid min-w-0 flex-1 gap-1">
          <p className="font-semibold">
            Asked to freeze for {r.days} {r.days === 1 ? "day" : "days"} from {formatDate(from)}
          </p>
          <p className="text-muted-foreground">
            {r.reasonLabel}
            {r.note ? `: “${r.note}”` : ""} · asked {formatDate(r.createdAt.slice(0, 10) as DateString)}
          </p>
          <p>
            Ends {formatDate(r.endDate)} now, {formatDate(r.newEndDate)} if approved (back on {formatDate(addDays(from, r.days))}).
          </p>
          {r.problem ? (
            <p className="text-destructive">{r.problem}</p>
          ) : r.overLimit ? (
            <p className="text-warn-text">
              More than the plan allows: {left} of {r.maxDays} freeze days left. You can still approve.
            </p>
          ) : (
            <p className="text-muted-foreground">
              Fits the plan: {left} of {r.maxDays} freeze days left.
            </p>
          )}
        </div>
      </div>
      {canDecide && (
        <div className="flex flex-wrap gap-2 pl-7">
          <Button size="sm" onClick={approve} disabled={pending || !!r.problem}>
            {pending && !declining ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />} Approve
          </Button>
          <Button size="sm" variant="outline" onClick={() => setDeclining(true)} disabled={pending}>
            <X aria-hidden /> Decline
          </Button>
        </div>
      )}
      <Dialog open={declining} onOpenChange={(o) => !pending && setDeclining(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Decline this freeze?</DialogTitle>
            <DialogDescription>The member sees your reason in the app. Their plan stays active.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor={`decline-${r.id}`}>Reason</Label>
            <Textarea id={`decline-${r.id}`} value={note} maxLength={200} onChange={(e) => (setNote(e.target.value), setNoteError(null))} placeholder="Freezes aren't possible in the first month." />
            {noteError && <p className="text-sm text-destructive">{noteError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeclining(false)} disabled={pending}>
              Keep it
            </Button>
            <Button variant="destructive" onClick={decline} disabled={pending}>
              {pending && <Loader2 className="animate-spin" aria-hidden />} Decline
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
