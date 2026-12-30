"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw, Unplug, Users } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { checkBody, renderBody, WA_DAYS_BEFORE, WA_KIND_LABEL, WA_PLACEHOLDERS, WA_SAMPLE_VALUES, WA_TIMING, type WaKind } from "@/domain/whatsapp";
import { bulkWhatsAppConsentAction, disconnectWhatsAppAction, refreshWhatsAppUsageAction, saveWhatsAppTemplateAction } from "./actions";

/** Client pieces of the WhatsApp tab (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md, "Screens"). */

const WHEN: Record<WaKind, string> = {
  WELCOME: "When a new member is added (or a trial visitor joins).",
  EXPIRING: "Before a membership ends, if it hasn't been renewed.",
  EXPIRED: "The day after a membership ended, if it wasn't renewed.",
  PAYMENT: "When a payment is recorded.",
  APP_INVITE: "When staff press Auto WhatsApp on a member's App card. It carries the link to set up the member app.",
  ...WA_TIMING,
};

export type MessageCardData = {
  kind: WaKind;
  enabled: boolean;
  daysBefore: number;
  liveBody: string | null;
  pending: { body: string; status: "PENDING" | "REJECTED"; rejectReason: string | null } | null;
  available: boolean;
  notSubmitted: boolean;
  /** This month, gym time. */
  sentThisMonth?: number;
  waiting?: number;
};

function StatusChip({ t }: { t: MessageCardData }) {
  if (t.pending?.status === "PENDING") return <StatusDot tone="warn">{t.available ? "New wording in review" : "In review by Meta"}</StatusDot>;
  if (t.pending?.status === "REJECTED") return <StatusDot tone="bad">Rejected by Meta</StatusDot>;
  if (t.available) return <StatusDot tone="good">Approved</StatusDot>;
  if (t.notSubmitted) return <StatusDot tone="bad">Not sent to Meta</StatusDot>;
  return <StatusDot tone="neutral">Not available</StatusDot>;
}

export function MessageCard({ gymSlug, t, canManage }: { gymSlug: string; t: MessageCardData; canManage: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  // Show the switch's new position straight away; it falls back to the saved value if the save fails.
  const [enabledShown, setEnabledShown] = useOptimistic(t.enabled);
  const shown = t.pending?.status === "PENDING" ? t.pending.body : (t.liveBody ?? t.pending?.body ?? "");
  const [body, setBody] = useState(shown);
  const [days, setDays] = useState(String(t.daysBefore));
  const check = useMemo(() => checkBody(t.kind, body), [t.kind, body]);
  const preview = renderBody(body, WA_SAMPLE_VALUES);
  const changed = body.trim() !== shown.trim() || (t.kind === "EXPIRING" && Number(days) !== t.daysBefore);

  // The switch sends the saved wording and days, so an unsaved edit in the box never blocks it.
  const save = (enabled: boolean, edited: boolean) =>
    start(async () => {
      setEnabledShown(enabled);
      const r = await saveWhatsAppTemplateAction(gymSlug, {
        kind: t.kind,
        body: edited ? body : shown,
        enabled,
        ...(t.kind === "EXPIRING" ? { daysBefore: edited ? days : String(t.daysBefore) } : {}),
      });
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.data.submitted ? (t.available ? "Sent to Meta for approval. The current wording keeps going out until then." : "Sent to Meta for approval.") : enabled ? "Switched on." : "Saved.");
      router.refresh();
    });

  const insert = (name: string) => setBody((b) => `${b}${b && !b.endsWith(" ") ? " " : ""}{${name}}`);

  return (
    <div className="grid gap-4 rounded-[22px] border bg-card p-5 shadow-card sm:p-6" role="region" aria-label={WA_KIND_LABEL[t.kind]}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="grid min-w-0 gap-1">
          <h3 className="text-[15px] font-semibold">{WA_KIND_LABEL[t.kind]}</h3>
          <StatusChip t={t} />
        </div>
        <span className="ml-auto">
          {canManage ? (
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
              <span className="w-6 text-right text-muted-foreground">{enabledShown ? "On" : "Off"}</span>
              <span className="relative inline-flex">
                <input
                  type="checkbox"
                  role="switch"
                  className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                  aria-label={`Send "${WA_KIND_LABEL[t.kind]}"`}
                  checked={enabledShown}
                  disabled={pending}
                  onChange={(e) => save(e.target.checked, false)}
                />
                <span
                  aria-hidden
                  className="h-6 w-11 rounded-full bg-muted-foreground/30 transition-colors peer-checked:bg-good peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-disabled:opacity-50 after:absolute after:left-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5"
                />
              </span>
            </label>
          ) : (
            <StatusDot tone={t.enabled ? "good" : "neutral"} className="text-sm">{t.enabled ? "On" : "Off"}</StatusDot>
          )}
        </span>
      </div>
      <div className="-mt-1 grid gap-0.5">
        <p className="text-sm text-muted-foreground">{WHEN[t.kind]}</p>
        {t.sentThisMonth !== undefined && (
          <p className="text-[13px] text-muted-foreground tabular-nums">
            {t.sentThisMonth} sent this month{t.waiting ? `, ${t.waiting} waiting` : ""}
          </p>
        )}
      </div>
      {t.pending?.status === "PENDING" && (
        <p className="rounded-[14px] border border-warn/40 bg-warn/5 px-3.5 py-2.5 text-sm">
          Meta checks every message before it can be sent. This usually takes a few minutes, sometimes up to 24 hours.{" "}
          {t.available ? "Until then the approved wording keeps going out." : "It starts going out once Meta approves it and the switch is on."} You can change the wording again after Meta answers.
        </p>
      )}
      {t.notSubmitted && !t.pending && (
        <p className="rounded-[14px] border border-bad/40 bg-bad/5 px-3.5 py-2.5 text-sm">Meta hasn&apos;t received this message yet. Check the wording and press &quot;Send to Meta&quot;.</p>
      )}
      {t.pending?.status === "REJECTED" && (
        <p className="rounded-[14px] border border-bad/40 bg-bad/5 px-3.5 py-2.5 text-sm">
          Meta rejected the new wording{t.pending.rejectReason ? `: ${t.pending.rejectReason}` : "."} Change it and save again.
        </p>
      )}
      {canManage ? (
        <>
          <div className="grid gap-2">
            <Label htmlFor={`body-${t.kind}`}>Wording</Label>
            <Textarea id={`body-${t.kind}`} rows={3} value={body} onChange={(e) => setBody(e.target.value)} disabled={pending || t.pending?.status === "PENDING"} />
            <div className="flex flex-wrap gap-1">
              {WA_PLACEHOLDERS[t.kind].map((p) => (
                <Button key={p} type="button" size="sm" variant="outline" onClick={() => insert(p)} disabled={pending || t.pending?.status === "PENDING"}>
                  {`{${p}}`}
                </Button>
              ))}
            </div>
            {check.errors.map((e) => (
              <p key={e} className="text-sm text-bad-text">
                {e}
              </p>
            ))}
            {check.offerWarning && <p className="text-sm text-warn-text">Words like &quot;offer&quot; or &quot;discount&quot; can make Meta treat this as marketing, which costs more and may be refused.</p>}
          </div>
          {t.kind === "EXPIRING" && (
            <div className="flex items-center gap-2 text-sm">
              <Label htmlFor="days-before">Send</Label>
              <Input id="days-before" type="number" min={WA_DAYS_BEFORE.min} max={WA_DAYS_BEFORE.max} className="w-20" value={days} onChange={(e) => setDays(e.target.value)} disabled={pending} />
              <span>days before the end date</span>
            </div>
          )}
          <div className="rounded-[14px] bg-foreground/[0.035] px-3.5 py-3 text-sm">
            <span className="text-xs text-muted-foreground">Preview</span>
            <p className="whitespace-pre-wrap">{preview}</p>
          </div>
          <div>
            <Button size="sm" onClick={() => save(t.enabled, true)} disabled={pending || t.pending?.status === "PENDING" || !(changed || t.notSubmitted) || check.errors.length > 0}>
              {pending && <Loader2 className="animate-spin" aria-hidden />} {t.notSubmitted || (changed && body.trim() !== shown.trim()) ? "Send to Meta" : "Save"}
            </Button>
          </div>
        </>
      ) : (
        <p className="rounded-[14px] bg-foreground/[0.035] px-3.5 py-3 text-sm whitespace-pre-wrap">{renderBody(shown, WA_SAMPLE_VALUES)}</p>
      )}
    </div>
  );
}

export function BulkConsentButton({ gymSlug, gymName, count }: { gymSlug: string; gymName: string; count: number }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={(open) => (
        <Button size="sm" variant="outline" onClick={open} disabled={count === 0}>
          <Users aria-hidden /> Mark all current members as agreed
        </Button>
      )}
      title="Mark all current members as agreed?"
      description={
        <>
          {count} member{count === 1 ? "" : "s"} will start getting the messages you switch on. Members who replied STOP or were switched off stay off.
          <br />
          <strong>I confirm these clients agreed to receive WhatsApp messages from {gymName}.</strong>
        </>
      }
      confirmLabel="I confirm"
      onConfirm={async () => {
        const r = await bulkWhatsAppConsentAction(gymSlug, { confirm: true });
        if (!r.ok) {
          toast.error(r.error);
          return false;
        }
        toast.success(`${r.data.updated} member${r.data.updated === 1 ? "" : "s"} marked as agreed.`);
        router.refresh();
        return true;
      }}
    />
  );
}

export function RefreshUsageButton({ gymSlug }: { gymSlug: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await refreshWhatsAppUsageAction(gymSlug, {});
          if (!r.ok) return void toast.error(r.error);
          toast.success("Usage refreshed.");
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />} Refresh now
    </Button>
  );
}

export function DisconnectWhatsAppButton({ gymSlug, phone }: { gymSlug: string; phone: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={(open) => (
        <Button size="sm" variant="outline" onClick={open}>
          <Unplug aria-hidden /> Disconnect
        </Button>
      )}
      title="Disconnect WhatsApp?"
      description={`Automatic messages from ${phone} stop, and messages still waiting are cancelled. Your wording and switches are kept for when you reconnect.`}
      confirmLabel="Disconnect"
      destructive
      onConfirm={async () => {
        const r = await disconnectWhatsAppAction(gymSlug, {});
        if (!r.ok) {
          toast.error(r.error);
          return false;
        }
        toast.success("WhatsApp disconnected.");
        router.refresh();
        return true;
      }}
    />
  );
}
