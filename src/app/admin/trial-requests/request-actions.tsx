"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, Copy, Loader2, MailCheck, RotateCw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { approveTrialRequestAction, rejectTrialRequestAction, saveTrialNoteAction } from "../actions";

function copy(text: string, what: string) {
  void navigator.clipboard?.writeText(text).then(
    () => toast.success(`${what} copied.`),
    () => toast.error("Couldn't copy. Select the text and copy it.")
  );
}

/** A small copy button next to an email address, phone number or link. */
export function CopyButton({ value, label }: { value: string; label: string }) {
  return (
    <Button type="button" size="icon" variant="ghost" className="size-7" onClick={() => copy(value, label)} aria-label={`Copy ${label.toLowerCase()}`}>
      <Copy className="size-3.5" aria-hidden />
    </Button>
  );
}

type Approved = { link: string; emailed: boolean; email: string; resend: boolean };

/** Approve (or send a new link). The dialog says whether the email went and offers the link to share. */
export function ApproveButton({ requestId, gymName, contactName, resend = false }: { requestId: string; gymName: string; contactName: string; resend?: boolean }) {
  const router = useRouter();
  const [done, setDone] = useState<Approved | null>(null);
  const [pending, startTransition] = useTransition();
  const message = done
    ? `Hi ${contactName}, your free trial for ${gymName} is approved. Set up your gym here (the link works once, for 7 days): ${done.link}`
    : "";
  return (
    <>
      <Button
        size="sm"
        variant={resend ? "outline" : "default"}
        disabled={pending}
        aria-label={resend ? `Send a new sign-up link for ${gymName}` : `Approve ${gymName}`}
        onClick={() =>
          startTransition(async () => {
            const r = await approveTrialRequestAction({ requestId, note: "" });
            if (!r.ok) return void toast.error(r.error);
            setDone(r.data);
            router.refresh();
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : resend ? <RotateCw aria-hidden /> : <Check aria-hidden />} {resend ? "Send new link" : "Approve"}
      </Button>
      <Dialog open={done !== null} onOpenChange={(o) => !o && setDone(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{done?.resend ? "New link created" : `${gymName} approved`}</DialogTitle>
            <DialogDescription>The sign-up link works once, for 7 days{done?.resend ? ", and replaces the earlier one" : ""}. It won&apos;t be shown again.</DialogDescription>
          </DialogHeader>
          {done?.emailed ? (
            <p className="flex items-start gap-2 rounded-md bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-300">
              <MailCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> Emailed to {done.email}.
            </p>
          ) : (
            <p className="flex items-start gap-2 rounded-md bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> The email couldn&apos;t be sent (check the email settings). Share the link below with {contactName} another way.
            </p>
          )}
          <div className="grid gap-2">
            <Label htmlFor={`link-${requestId}`}>Sign-up link</Label>
            <div className="flex gap-2">
              <Input id={`link-${requestId}`} readOnly value={done?.link ?? ""} onFocus={(e) => e.currentTarget.select()} />
              <Button type="button" variant="outline" onClick={() => copy(done?.link ?? "", "Link")}>
                <Copy aria-hidden /> Copy
              </Button>
            </div>
            <Button type="button" variant="ghost" className="justify-self-start" onClick={() => copy(message, "Message")}>
              <Copy aria-hidden /> Copy as a message (for WhatsApp or SMS)
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setDone(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Reject, with an optional reason that's emailed to the requester. */
export function RejectButton({ requestId, gymName }: { requestId: string; gymName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`Reject ${gymName}`}>
        <X aria-hidden /> Reject
      </Button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject {gymName}?</DialogTitle>
            <DialogDescription>The requester gets a polite email. Its web address becomes available again, and any sign-up link already sent stops working.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor={`note-${requestId}`}>Reason (optional, included in the email)</Label>
            <Textarea id={`note-${requestId}`} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const r = await rejectTrialRequestAction({ requestId, note });
                  if (!r.ok) return void toast.error(r.error);
                  toast.success(r.data.emailed ? "Request rejected. The requester has been emailed." : "Request rejected. The email couldn't be sent, so let them know another way.");
                  setOpen(false);
                  router.refresh();
                })
              }
            >
              {pending && <Loader2 className="animate-spin" aria-hidden />} Reject request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Private notes for the team: calls made, what they need. Never emailed. */
export function NoteForm({ requestId, note }: { requestId: string; note: string | null }) {
  const router = useRouter();
  const [value, setValue] = useState(note ?? "");
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const r = await saveTrialNoteAction({ requestId, note: value });
          if (!r.ok) return void toast.error(r.error);
          toast.success("Note saved.");
          router.refresh();
        });
      }}
    >
      <Label htmlFor="internal-note">Private notes</Label>
      <Textarea id="internal-note" rows={4} maxLength={2000} value={value} onChange={(e) => setValue(e.target.value)} placeholder="e.g. Called on Monday; wants a demo before starting." />
      <p className="text-xs text-muted-foreground">Only platform admins see these. They&apos;re never emailed.</p>
      <Button type="submit" size="sm" variant="outline" className="justify-self-start" disabled={pending || value === (note ?? "")}>
        {pending && <Loader2 className="animate-spin" aria-hidden />} Save notes
      </Button>
    </form>
  );
}
