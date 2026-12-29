"use client";

import { gymBase } from "@/lib/gym-url";
import { useCallback, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { BellOff, BellRing, CalendarClock, CalendarPlus, Loader2, MessageCircle, Pencil, Phone, Plus, RotateCcw, StickyNote, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";
import type { z } from "zod";
import { MemberPicker, type PickedMember } from "@/components/members/member-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import {
  LEAD_GOAL_LABELS,
  LEAD_GOALS,
  LEAD_SOURCE_LABELS,
  LEAD_SOURCES,
  LEAD_STAGE_LABELS,
  LOST_REASON_LABELS,
  LOST_REASONS,
  PREFERRED_TIME_LABELS,
  PREFERRED_TIMES,
  TRIAL_DAYS,
  type LeadStage,
} from "@/domain/marketing";
import { followUpSchema, leadInputSchema, markLostSchema, marketingSettingsSchema } from "@/lib/validation/marketing";
import {
  bookTrialAction,
  createLeadAction,
  deleteLeadAction,
  linkMemberAction,
  logActivityAction,
  markLostAction,
  marketingSettingsAction,
  moveStageAction,
  reopenLeadAction,
  resumeAutomaticAction,
  setFollowUpAction,
  stopAutomaticAction,
  updateLeadAction,
  assignLeadAction,
} from "./actions";
import { FirstFollowUpFields } from "./first-follow-up";

type Result<T = unknown> = { ok: true; data: T } | { ok: false; error: string; fieldErrors?: Record<string, string[]> };
type Option = { id: string; name: string };

function FieldError({ message }: { message?: string }) {
  return message ? <p className="text-sm text-destructive">{message}</p> : null;
}

/** Show a failed action: field messages on the form, the summary as a toast. */
function report<T>(r: Result<T>, setError?: (field: string, message: string) => void): r is { ok: true; data: T } {
  if (r.ok) return true;
  for (const [f, m] of Object.entries(r.fieldErrors ?? {})) if (m?.[0]) setError?.(f, m[0]);
  toast.error(r.error);
  return false;
}

/** A dialog opened by a trigger button; closing is blocked while saving. */
function useDialog() {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return { open, setOpen: (o: boolean) => !pending && setOpen(o), pending, start, close: () => setOpen(false) };
}

// ─────────────────────────────── Add / edit ───────────────────────────────

type LeadValues = z.input<typeof leadInputSchema>;
export type LeadFormInitial = Partial<LeadValues> & {
  leadId?: string;
  referredByName?: string | null;
  /** Ticked on the join page before its wording covered trial messages (membership updates only). */
  oldTickOnly?: boolean;
};

/**
 * The lead page's "Record their WhatsApp agreement": the edit form behind its own button. Lives
 * here because a server page can't hand LeadDialog a trigger function.
 */
export function RecordAgreementButton(props: Omit<Parameters<typeof LeadDialog>[0], "trigger">) {
  return (
    <LeadDialog
      {...props}
      trigger={(openForm) => (
        <div>
          <Button size="sm" variant="outline" onClick={openForm}>
            <Pencil aria-hidden /> Record their WhatsApp agreement
          </Button>
        </div>
      )}
    />
  );
}

export function LeadDialog({
  gymSlug,
  staff,
  plans,
  canAssignOthers,
  initial,
  trigger,
  timezone,
  autoFirstReply = false,
}: {
  gymSlug: string;
  staff: Option[];
  plans: Option[];
  canAssignOthers: boolean;
  /** The gym's time zone: "Next follow-up" days (new leads only). */
  timezone: string;
  /** With a leadId: edit that lead (an "Edit" button); otherwise "Add lead". */
  initial?: LeadFormInitial;
  /** A button of your own in place of Edit / Add lead; call open() to show the form. */
  trigger?: (open: () => void) => ReactNode;
  /** WhatsApp is connected and First reply is on: a lead who agrees gets it right away. */
  autoFirstReply?: boolean;
}) {
  const router = useRouter();
  const d = useDialog();
  const editing = !!initial?.leadId;
  const [referrer, setReferrer] = useState<PickedMember | null>(null);
  const form = useForm<LeadValues, unknown, z.output<typeof leadInputSchema>>({
    resolver: zodResolver(leadInputSchema),
    defaultValues: {
      firstName: "",
      lastName: "",
      phone: "",
      email: "",
      source: "WALK_IN",
      sourceDetail: "",
      referredByMemberId: "",
      goal: null,
      preferredTime: null,
      interestedPlanId: "",
      note: "",
      assignedToStaffId: "",
      marketingConsent: false,
      whatsappAgreed: false,
      ...initial,
    },
  });
  const errors = form.formState.errors;
  const source = useWatch({ control: form.control, name: "source" });
  const agreed = useWatch({ control: form.control, name: "whatsappAgreed" });
  const { setValue } = form;
  const setFirstFollowUp = useCallback((v: { dueAt: string; note: string } | null) => setValue("followUp", v), [setValue]);

  return (
    <>
      {trigger ? (
        trigger(() => d.setOpen(true))
      ) : editing ? (
        <Button variant="outline" onClick={() => d.setOpen(true)}>
          <Pencil aria-hidden /> Edit
        </Button>
      ) : (
        <Button onClick={() => d.setOpen(true)}>
          <Plus aria-hidden /> Add lead
        </Button>
      )}
      <Dialog open={d.open} onOpenChange={d.setOpen}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
          <form
            noValidate
            className="grid gap-4"
            onSubmit={form.handleSubmit(() =>
              d.start(async () => {
                const values = form.getValues();
                const r: Result<{ leadId: string; existing?: boolean }> = editing
                  ? await updateLeadAction(gymSlug, { ...values, leadId: initial!.leadId })
                  : await createLeadAction(gymSlug, values);
                // The server names the follow-up's time "dueAt".
                if (!report(r, (f, m) => form.setError((f === "dueAt" ? "followUp.dueAt" : f) as "phone", { message: m }))) return;
                if (!editing && r.data.existing) toast.info("This person already has an open lead. We added a note to it.");
                else toast.success(editing ? "Lead saved." : "Lead added.");
                d.close();
                if (!editing) {
                  form.reset();
                  router.push(`${gymBase(gymSlug)}/marketing/leads/${r.data.leadId}`);
                } else router.refresh();
              })
            )}
          >
            <DialogHeader>
              <DialogTitle>{editing ? "Edit lead" : "Add a lead"}</DialogTitle>
              <DialogDescription>Someone who asked about joining: a walk-in, a call, a message or a referral.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="lead-first">First name</Label>
                <Input id="lead-first" {...form.register("firstName")} aria-invalid={!!errors.firstName} />
                <FieldError message={errors.firstName?.message} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="lead-last">Last name</Label>
                <Input id="lead-last" {...form.register("lastName")} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="lead-phone">Mobile</Label>
                <Input id="lead-phone" type="tel" inputMode="tel" {...form.register("phone")} aria-invalid={!!errors.phone} />
                <FieldError message={errors.phone?.message} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="lead-email">Email (optional)</Label>
                <Input id="lead-email" type="email" {...form.register("email")} aria-invalid={!!errors.email} />
                <FieldError message={errors.email?.message} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="lead-source">Where they heard about us</Label>
                <NativeSelect id="lead-source" {...form.register("source")}>
                  {LEAD_SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {LEAD_SOURCE_LABELS[s]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="lead-detail">Campaign or detail (optional)</Label>
                <Input id="lead-detail" placeholder="e.g. New year offer" {...form.register("sourceDetail")} />
              </div>
            </div>
            {source === "REFERRAL" && (
              <div className="grid gap-2">
                <Label htmlFor="member-picker">Referred by</Label>
                {initial?.referredByName && !referrer && <p className="text-sm text-muted-foreground">Currently: {initial.referredByName}</p>}
                <MemberPicker
                  gymSlug={gymSlug}
                  value={referrer}
                  invalid={!!errors.referredByMemberId}
                  onChange={(m) => {
                    setReferrer(m);
                    form.setValue("referredByMemberId", m?.id ?? initial?.referredByMemberId ?? "", { shouldValidate: !!m });
                  }}
                />
                <FieldError message={errors.referredByMemberId?.message} />
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="grid gap-2">
                <Label htmlFor="lead-goal">Goal</Label>
                <NativeSelect id="lead-goal" {...form.register("goal", { setValueAs: (v) => v || null })}>
                  <option value="">Not asked</option>
                  {LEAD_GOALS.map((g) => (
                    <option key={g} value={g}>
                      {LEAD_GOAL_LABELS[g]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="lead-time">Best time</Label>
                <NativeSelect id="lead-time" {...form.register("preferredTime", { setValueAs: (v) => v || null })}>
                  <option value="">Any</option>
                  {PREFERRED_TIMES.map((t) => (
                    <option key={t} value={t}>
                      {PREFERRED_TIME_LABELS[t]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="lead-plan">Interested in</Label>
                <NativeSelect id="lead-plan" {...form.register("interestedPlanId")}>
                  <option value="">Not sure yet</option>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>
            {canAssignOthers && (
              <div className="grid gap-2">
                <Label htmlFor="lead-assignee">Assigned to</Label>
                <NativeSelect id="lead-assignee" {...form.register("assignedToStaffId")}>
                  <option value="">{editing ? "Nobody" : "Me"}</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            <div className="grid gap-1">
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5 size-4" {...form.register("whatsappAgreed")} />
                <span>Agreed to get WhatsApp messages</span>
              </label>
              {autoFirstReply && <p className="pl-6 text-[13px] text-muted-foreground">Ask them first. They get the First reply right away, and reminders if they don&apos;t answer.</p>}
              {initial?.oldTickOnly && !agreed && <p className="pl-6 text-[13px] text-muted-foreground">Ticked on the join page for membership updates only.</p>}
            </div>
            {!editing && (
              <FirstFollowUpFields timezone={timezone} whatsappFirst={autoFirstReply && !!agreed} onChange={setFirstFollowUp} error={errors.followUp?.dueAt?.message ?? errors.followUp?.message} />
            )}
            <div className="grid gap-2">
              <Label htmlFor="lead-note">Note (optional)</Label>
              <Textarea id="lead-note" rows={2} {...form.register("note")} />
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 size-4" {...form.register("marketingConsent")} />
              <span>They agreed to receive offers on WhatsApp or SMS.</span>
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => d.setOpen(false)} disabled={d.pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={d.pending}>
                {d.pending && <Loader2 className="animate-spin" aria-hidden />} {editing ? "Save" : "Add lead"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─────────────────────────────── Working a lead ───────────────────────────────

/** Stage buttons on the lead page (Joined and Trial booked are set by the sale and Book trial). */
export function StageMenu({ gymSlug, leadId, stage }: { gymSlug: string; leadId: string; stage: LeadStage }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const targets = (["NEW", "CONTACTED"] as const).filter((s) => s !== stage);
  if (stage === "JOINED" || stage === "LOST") return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {targets.map((s) => (
        <Button
          key={s}
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              if (report(await moveStageAction(gymSlug, { leadId, stage: s }))) router.refresh();
            })
          }
        >
          Move to {LEAD_STAGE_LABELS[s]}
        </Button>
      ))}
    </div>
  );
}

export function AssignSelect({ gymSlug, leadId, staff, value }: { gymSlug: string; leadId: string; staff: Option[]; value: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <NativeSelect
      aria-label="Assigned to"
      className="h-8 w-auto"
      value={value ?? ""}
      disabled={pending}
      onChange={(e) =>
        start(async () => {
          if (report(await assignLeadAction(gymSlug, { leadId, staffId: e.target.value }))) {
            toast.success("Lead reassigned.");
            router.refresh();
          }
        })
      }
    >
      <option value="">Nobody</option>
      {staff.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
    </NativeSelect>
  );
}

export function FollowUpDialog({ gymSlug, leadId, defaultDueAt }: { gymSlug: string; leadId: string; defaultDueAt: string }) {
  const router = useRouter();
  const d = useDialog();
  const form = useForm<z.input<typeof followUpSchema>, unknown, z.output<typeof followUpSchema>>({
    resolver: zodResolver(followUpSchema),
    defaultValues: { leadId, dueAt: defaultDueAt, note: "" },
  });
  const errors = form.formState.errors;
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => d.setOpen(true)}>
        <CalendarClock aria-hidden /> Follow-up
      </Button>
      <Dialog open={d.open} onOpenChange={d.setOpen}>
        <DialogContent>
          <form
            noValidate
            className="grid gap-4"
            onSubmit={form.handleSubmit((values) =>
              d.start(async () => {
                if (!report(await setFollowUpAction(gymSlug, values), (f, m) => form.setError(f as "note", { message: m }))) return;
                toast.success("Follow-up set. We'll remind you when it's due.");
                d.close();
                form.reset({ leadId, dueAt: defaultDueAt, note: "" });
                router.refresh();
              })
            )}
          >
            <DialogHeader>
              <DialogTitle>Set a follow-up</DialogTitle>
              <DialogDescription>You&apos;ll get a reminder when it&apos;s due.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="fu-when">When</Label>
              <Input id="fu-when" type="datetime-local" {...form.register("dueAt")} aria-invalid={!!errors.dueAt} />
              <FieldError message={errors.dueAt?.message} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="fu-note">What to do</Label>
              <Input id="fu-note" placeholder="e.g. Call about the 3-month plan" {...form.register("note")} aria-invalid={!!errors.note} />
              <FieldError message={errors.note?.message} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => d.setOpen(false)} disabled={d.pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={d.pending}>
                {d.pending && <Loader2 className="animate-spin" aria-hidden />} Set follow-up
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Log a call or a note; WhatsApp opens a chat (wa.me) and records that you did. */
export function LogButtons({ gymSlug, leadId }: { gymSlug: string; leadId: string }) {
  const router = useRouter();
  const d = useDialog();
  const [kind, setKind] = useState<"NOTE" | "CALL">("NOTE");
  const [body, setBody] = useState("");
  const open = (k: "NOTE" | "CALL") => {
    setKind(k);
    setBody("");
    d.setOpen(true);
  };
  const whatsapp = () =>
    d.start(async () => {
      // Open the window first (inside the click) so pop-up blockers allow it, then point it at the chat.
      const win = window.open("about:blank", "_blank");
      const r = await logActivityAction(gymSlug, { leadId, kind: "WHATSAPP", body: "" });
      if (!report(r)) {
        win?.close();
        return;
      }
      if (r.data.waUrl && win) win.location.href = r.data.waUrl;
      else win?.close();
      router.refresh();
    });
  return (
    <>
      <Button size="sm" variant="outline" onClick={whatsapp} disabled={d.pending}>
        <MessageCircle aria-hidden /> WhatsApp
      </Button>
      <Button size="sm" variant="outline" onClick={() => open("CALL")}>
        <Phone aria-hidden /> Log call
      </Button>
      <Button size="sm" variant="outline" onClick={() => open("NOTE")}>
        <StickyNote aria-hidden /> Note
      </Button>
      <Dialog open={d.open} onOpenChange={d.setOpen}>
        <DialogContent>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              d.start(async () => {
                if (!report(await logActivityAction(gymSlug, { leadId, kind, body }))) return;
                d.close();
                router.refresh();
              });
            }}
          >
            <DialogHeader>
              <DialogTitle>{kind === "CALL" ? "Log a call" : "Add a note"}</DialogTitle>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="log-body">{kind === "CALL" ? "How did it go? (optional)" : "Note"}</Label>
              <Textarea id="log-body" rows={3} value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => d.setOpen(false)} disabled={d.pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={d.pending || (kind === "NOTE" && !body.trim())}>
                {d.pending && <Loader2 className="animate-spin" aria-hidden />} Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function BookTrialDialog({
  gymSlug,
  leadId,
  today,
  trialDays,
  matchingMembers,
  canOverride,
}: {
  gymSlug: string;
  leadId: string;
  today: string;
  trialDays: number;
  matchingMembers: { id: string; name: string; memberNumber: number }[];
  canOverride: boolean;
}) {
  const router = useRouter();
  const d = useDialog();
  const [startDate, setStartDate] = useState(today);
  const [memberId, setMemberId] = useState(matchingMembers[0]?.id ?? "");
  const [override, setOverride] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => d.setOpen(true)}>
        <CalendarPlus aria-hidden /> Book trial
      </Button>
      <Dialog open={d.open} onOpenChange={d.setOpen}>
        <DialogContent>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              d.start(async () => {
                const r = await bookTrialAction(gymSlug, { leadId, startDate, memberId, managerOverride: override });
                if (!report(r)) return;
                toast.success(`Free trial booked until ${r.data.endDate}. They can check in at the desk or with their QR code.`);
                d.close();
                router.refresh();
              });
            }}
          >
            <DialogHeader>
              <DialogTitle>Book a free trial</DialogTitle>
              <DialogDescription>
                {trialDays} day{trialDays === 1 ? "" : "s"} of free access. They&apos;re added as a trial visitor (not counted as a member) and can check in like anyone else.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="trial-start">First day</Label>
              <Input id="trial-start" type="date" min={today} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            {matchingMembers.length > 1 && (
              <div className="grid gap-2">
                <Label htmlFor="trial-member">Who is taking the trial?</Label>
                <NativeSelect id="trial-member" value={memberId} onChange={(e) => setMemberId(e.target.value)}>
                  {matchingMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} (#{m.memberNumber})
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            {canOverride && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5 size-4" checked={override} onChange={(e) => setOverride(e.target.checked)} />
                <span>Allow even if they had a trial before or were a member</span>
              </label>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => d.setOpen(false)} disabled={d.pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={d.pending || !startDate}>
                {d.pending && <Loader2 className="animate-spin" aria-hidden />} Book free trial
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function MarkLostDialog({ gymSlug, leadId }: { gymSlug: string; leadId: string }) {
  const router = useRouter();
  const d = useDialog();
  const form = useForm<z.input<typeof markLostSchema>, unknown, z.output<typeof markLostSchema>>({
    resolver: zodResolver(markLostSchema),
    defaultValues: { leadId, reason: "NO_RESPONSE", note: "" },
  });
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => d.setOpen(true)}>
        <XCircle aria-hidden /> Mark as lost
      </Button>
      <Dialog open={d.open} onOpenChange={d.setOpen}>
        <DialogContent>
          <form
            noValidate
            className="grid gap-4"
            onSubmit={form.handleSubmit((values) =>
              d.start(async () => {
                if (!report(await markLostAction(gymSlug, values))) return;
                d.close();
                router.refresh();
              })
            )}
          >
            <DialogHeader>
              <DialogTitle>Mark as lost</DialogTitle>
              <DialogDescription>You can reopen it later if they come back.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="lost-reason">Reason</Label>
              <NativeSelect id="lost-reason" {...form.register("reason")}>
                {LOST_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {LOST_REASON_LABELS[r]}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="lost-note">Note (optional)</Label>
              <Input id="lost-note" {...form.register("note")} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => d.setOpen(false)} disabled={d.pending}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={d.pending}>
                {d.pending && <Loader2 className="animate-spin" aria-hidden />} Mark as lost
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ReopenButton({ gymSlug, leadId }: { gymSlug: string; leadId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          if (report(await reopenLeadAction(gymSlug, { leadId }))) router.refresh();
        })
      }
    >
      <RotateCcw aria-hidden /> Reopen
    </Button>
  );
}

/** "Stop automatic messages for {name}" / "Turn automatic messages back on" on the lead page. */
export function AutomaticMessagesButton({ gymSlug, leadId, firstName, mode }: { gymSlug: string; leadId: string; firstName: string; mode: "stop" | "resume" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = mode === "stop" ? await stopAutomaticAction(gymSlug, { leadId }) : await resumeAutomaticAction(gymSlug, { leadId });
          if (!report(r)) return;
          toast.success(mode === "stop" ? "Automatic messages stopped." : "Automatic messages are back on.");
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : mode === "stop" ? <BellOff aria-hidden /> : <BellRing aria-hidden />}{" "}
      {mode === "stop" ? `Stop automatic messages for ${firstName}` : "Turn automatic messages back on"}
    </Button>
  );
}

export function LinkMemberButtons({ gymSlug, leadId, members }: { gymSlug: string; leadId: string; members: { id: string; name: string; memberNumber: number }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap gap-2">
      {members.map((m) => (
        <Button
          key={m.id}
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              if (report(await linkMemberAction(gymSlug, { leadId, memberId: m.id }))) router.refresh();
            })
          }
        >
          This is {m.name} (#{m.memberNumber})
        </Button>
      ))}
    </div>
  );
}

export function DeleteLeadDialog({ gymSlug, leadId, hasProspect }: { gymSlug: string; leadId: string; hasProspect: boolean }) {
  const router = useRouter();
  const d = useDialog();
  const [alsoProspect, setAlsoProspect] = useState(true);
  return (
    <>
      <Button size="sm" variant="ghost" className="text-destructive" onClick={() => d.setOpen(true)}>
        <Trash2 aria-hidden /> Delete
      </Button>
      <Dialog open={d.open} onOpenChange={d.setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this lead?</DialogTitle>
            <DialogDescription>The lead and its history are removed for good. Use this for spam or test entries; otherwise mark it as lost.</DialogDescription>
          </DialogHeader>
          {hasProspect && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 size-4" checked={alsoProspect} onChange={(e) => setAlsoProspect(e.target.checked)} />
              <span>Also remove their trial visitor record (only if they never paid)</span>
            </label>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => d.setOpen(false)} disabled={d.pending}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              disabled={d.pending}
              onClick={() =>
                d.start(async () => {
                  if (!report(await deleteLeadAction(gymSlug, { leadId, deleteProspect: hasProspect && alsoProspect }))) return;
                  toast.success("Lead deleted.");
                  d.close();
                  router.push(`${gymBase(gymSlug)}/marketing`);
                })
              }
            >
              {d.pending && <Loader2 className="animate-spin" aria-hidden />} Delete lead
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─────────────────────────────── Settings ───────────────────────────────

export function MarketingSettingsForm({ gymSlug, initial, canWrite }: { gymSlug: string; initial: { joinFormEnabled: boolean; trialDays: number }; canWrite: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const form = useForm<z.input<typeof marketingSettingsSchema>, unknown, z.output<typeof marketingSettingsSchema>>({
    resolver: zodResolver(marketingSettingsSchema),
    defaultValues: initial,
  });
  const errors = form.formState.errors;
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={form.handleSubmit((values) =>
        start(async () => {
          if (!report(await marketingSettingsAction(gymSlug, values), (f, m) => form.setError(f as "trialDays", { message: m }))) return;
          toast.success("Saved.");
          router.refresh();
        })
      )}
    >
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4" disabled={!canWrite} {...form.register("joinFormEnabled")} />
        <span>
          <span className="font-medium">Join page is open</span>
          <span className="block text-muted-foreground">People can book a free trial from your link or QR code. New enquiries arrive as leads.</span>
        </span>
      </label>
      <div className="grid max-w-48 gap-2">
        <Label htmlFor="trial-days">Free trial length (days)</Label>
        <Input id="trial-days" type="number" min={TRIAL_DAYS.min} max={TRIAL_DAYS.max} disabled={!canWrite} {...form.register("trialDays")} aria-invalid={!!errors.trialDays} />
        <FieldError message={errors.trialDays ? `Between ${TRIAL_DAYS.min} and ${TRIAL_DAYS.max} days` : undefined} />
      </div>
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
