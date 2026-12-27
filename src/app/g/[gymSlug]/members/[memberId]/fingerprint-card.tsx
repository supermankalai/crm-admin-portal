"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Fingerprint, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { StatusDot } from "@/components/status-dot";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ENROLL_SCREEN_SECONDS } from "@/domain/biometric";
import { formatDate, formatDateTime } from "@/domain/dates";
import { cn } from "@/lib/utils";
import type { MemberDeviceAccess } from "@/server/services/biometric/devices";
import { setDoorAccessAction } from "./biometric-actions";
import { Countdown, settling, useEnrollment, useStartEnrollment } from "./enrollment-watch";

type Device = MemberDeviceAccess["devices"][number];
type Door = MemberDeviceAccess["door"];
type BadgeVariant = "success" | "warning" | "danger" | "info" | "outline";

type Props = {
  gymSlug: string;
  memberId: string;
  firstName: string;
  access: MemberDeviceAccess;
  timeZone: string;
  /** The member's status as the profile shows it, e.g. "Expired" or "Frozen". */
  membershipText: string;
  canEnroll: boolean;
  canEditDoor: boolean;
};

const STATE: Record<Exclude<NonNullable<Device["user"]>["access"], "ACTIVE">, { label: string; variant: BadgeVariant }> = {
  REMOVING: { label: "Being removed", variant: "warning" },
  REMOVED: { label: "Removed", variant: "danger" },
  RESTORING: { label: "Being added back", variant: "info" },
  BLOCKING: { label: "Being blocked", variant: "warning" },
  BLOCKED: { label: "Blocked", variant: "danger" },
  UNBLOCKING: { label: "Being unblocked", variant: "info" },
};

const DOOR = {
  AUTO: { label: "Automatic", hint: "Let in while their membership is active." },
  ALWAYS_ALLOW: { label: "Always allow", hint: "Let in on every device, even after their plan ends." },
  BLOCKED: { label: "Block now", hint: "Keep them out on every device, even with an active plan." },
} as const;

function badgeFor(user: Device["user"]): { label: string; variant: BadgeVariant } {
  if (!user) return { label: "Not on this device", variant: "outline" };
  if (user.access === "ACTIVE") return user.needsEnroll ? { label: "Needs a finger", variant: "warning" } : { label: "Enrolled", variant: "success" };
  return STATE[user.access];
}

function detailFor(d: Device, door: Door, membershipText: string, pin: string, tz: string): string {
  const u = d.user;
  if (!u) return `Not added yet. Add their fingerprint here, or add user ${pin} on the device.`;
  switch (u.access) {
    case "BLOCKED":
    case "BLOCKING":
      return door.access === "BLOCKED"
        ? `Blocked by the gym${door.note ? `: ${door.note}` : ""}. Their fingerprint stays on the device.`
        : `${membershipText}. Let back in automatically when their membership is active again. Their fingerprint stays on the device.`;
    case "REMOVED":
      return `Removed from the device${u.removedAt ? ` on ${formatDate(u.removedAt, tz)}` : ""}. Added back automatically when ${door.access === "BLOCKED" ? "their door access is automatic again" : "their membership is active"}, then they enroll again.`;
    case "REMOVING":
      return "Being taken off the device at its next call.";
    case "RESTORING":
      return "Being added back at the device's next call. They enroll again after that.";
    default: {
      if (u.needsEnroll) return "On the device without a fingerprint yet.";
      const fingers = u.fingers > 0 ? `${u.fingers} ${u.fingers === 1 ? "finger" : "fingers"}. ` : "";
      return `${fingers}${u.lastPunchAt ? `Last punch ${formatDateTime(u.lastPunchAt, tz)}.` : "No punches yet."}`;
    }
  }
}

/** The "Fingerprint" block on the member page: each device, enrolling from here, and door access. */
export function FingerprintCard(p: Props) {
  return (
    <div className="grid gap-4">
      {p.access.takenBy ? (
        <p role="note" className="rounded-[14px] border border-warn/40 bg-warn/5 px-3.5 py-3 text-sm">
          Device ID {p.access.pin} is linked to {p.access.takenBy}. Add {p.firstName} on the device under a free user ID, then link it to them under Settings, Devices.
        </p>
      ) : (
        <ul className="grid divide-y overflow-hidden rounded-[14px] border" aria-label="Attendance devices">
          {p.access.devices.map((d) => (
            <DeviceRow key={d.deviceId} device={d} {...p} />
          ))}
        </ul>
      )}
      <DoorAccess {...p} />
    </div>
  );
}

function DeviceRow({ device: d, access, timeZone, membershipText, canEnroll }: Props & { device: Device }) {
  const [pending, startTransition] = useTransition();
  const view = useEnrollment(d);
  const startEnrollment = useStartEnrollment();
  const waiting = settling(view);
  const unfinished = view?.state === "not_finished" || view?.state === "failed";
  const badge = badgeFor(d.user);
  const more = !!d.user && (d.user.fingers > 0 || (d.user.access === "ACTIVE" && !d.user.needsEnroll));

  const start = () =>
    startTransition(async () => {
      await startEnrollment(d);
    });

  return (
    <li className="grid gap-3 px-3.5 py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="grid min-w-[14rem] flex-1 gap-1">
          <span className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">{d.name}</span>
            <Badge variant={badge.variant}>{badge.label}</Badge>
            {!d.ready && <StatusDot tone="neutral" className="text-xs">Offline</StatusDot>}
          </span>
          <span className="text-xs text-muted-foreground">{detailFor(d, access.door, membershipText, access.pin, timeZone)}</span>
        </div>
        {canEnroll && !waiting && !unfinished && (
          <Button variant="outline" size="sm" onClick={start} disabled={pending} title={d.ready ? undefined : "The device hasn't called in for a few minutes. Check it's on and connected."}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Fingerprint aria-hidden />}
            {more ? "Add another finger" : "Add fingerprint"}
          </Button>
        )}
      </div>

      {view && (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            "flex items-center gap-3 rounded-[12px] border px-3 py-2.5 text-sm",
            view.state === "done" ? "border-good/30 bg-good/5" : unfinished ? "border-warn/40 bg-warn/5" : "bg-muted/40"
          )}
        >
          {waiting ? (
            <Countdown key={`${view.commandId}:${view.state}:${view.secondsLeft}`} seconds={view.secondsLeft ?? ENROLL_SCREEN_SECONDS} sending={view.state === "sending"} />
          ) : view.state === "done" ? (
            <CheckCircle2 className="size-5 shrink-0 text-good" aria-hidden />
          ) : null}
          <p className="min-w-0 flex-1">{view.message}</p>
          {canEnroll && unfinished && (
            <Button variant="outline" size="sm" onClick={start} disabled={pending}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCcw aria-hidden />} Try again
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/** One line on how the door treats them, e.g. "Automatic: let in while their membership is active." */
export function doorSummary(door: Door): string {
  return door.access === "AUTO"
    ? "Automatic: let in while their membership is active."
    : `${door.access === "BLOCKED" ? "Blocked by the gym" : "Always allowed"}${door.note ? `: ${door.note}` : "."}`;
}

function DoorAccess({ gymSlug, memberId, firstName, access, canEditDoor }: Props) {
  const [open, setOpen] = useState(false);
  const door = access.door;
  if (!canEditDoor && door.access === "AUTO") return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-[14px] border px-3.5 py-3 text-sm">
      <p className="grid min-w-[14rem] flex-1 gap-0.5">
        <span className="font-medium">Door access</span>
        <span className="text-xs text-muted-foreground">{doorSummary(door)}</span>
      </p>
      {canEditDoor && (
        <>
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
            Change
          </Button>
          <DoorAccessDialog open={open} onOpenChange={setOpen} gymSlug={gymSlug} memberId={memberId} firstName={firstName} door={door} />
        </>
      )}
    </div>
  );
}

/** Change a member's door access on every device: automatic, always allow, or block now. */
export function DoorAccessDialog({
  open,
  onOpenChange,
  gymSlug,
  memberId,
  firstName,
  door,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  gymSlug: string;
  memberId: string;
  firstName: string;
  door: Door;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const save = (access: Door["access"], note: string) =>
    startTransition(async () => {
      const r = await setDoorAccessAction(gymSlug, { memberId, access, note: access === "AUTO" ? null : note });
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.data.changed ? "Door access saved. Devices update at their next call." : "Nothing changed.");
      onOpenChange(false);
      router.refresh();
    });

  return (
    <Dialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <DialogContent>
        {/* Mounted only while open, so each opening starts from the saved choice. */}
        <DoorAccessForm firstName={firstName} door={door} pending={pending} onSave={save} onBack={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function DoorAccessForm({
  firstName,
  door,
  pending,
  onSave,
  onBack,
}: {
  firstName: string;
  door: Door;
  pending: boolean;
  onSave: (access: Door["access"], note: string) => void;
  onBack: () => void;
}) {
  const id = useId();
  const [choice, setChoice] = useState(door.access);
  const [note, setNote] = useState(door.note ?? "");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(choice, note);
      }}
      className="grid gap-4"
      noValidate
    >
      <DialogHeader>
        <DialogTitle>Door access for {firstName}</DialogTitle>
        <DialogDescription>Applies on every attendance device. Their membership and check-ins aren&apos;t changed.</DialogDescription>
      </DialogHeader>
      <fieldset className="grid gap-2">
        <legend className="sr-only">Door access</legend>
        {(Object.keys(DOOR) as (keyof typeof DOOR)[]).map((k) => (
          <label key={k} className={cn("flex cursor-pointer items-start gap-3 rounded-[12px] border px-3 py-2.5 text-sm", choice === k && "border-primary bg-primary/5")}>
            <input type="radio" name={`${id}-door`} className="mt-1" checked={choice === k} onChange={() => setChoice(k)} />
            <span className="grid gap-0.5">
              <span className="font-medium">{DOOR[k].label}</span>
              <span className="text-xs text-muted-foreground">{DOOR[k].hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {choice !== "AUTO" && (
        <div className="grid gap-2">
          <Label htmlFor={`${id}-note`}>Reason (optional)</Label>
          <Textarea id={`${id}-note`} rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder={choice === "BLOCKED" ? "e.g. Dues not paid" : "e.g. Trainer's family"} />
        </div>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onBack} disabled={pending}>
          Back
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Save door access
        </Button>
      </DialogFooter>
    </form>
  );
}
