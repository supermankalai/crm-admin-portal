"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ArrowDown, Ban, Check, CircleAlert, DoorOpen, Dumbbell, Fingerprint, Loader2, Plus, RotateCcw, type LucideIcon } from "lucide-react";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ENROLL_SCREEN_SECONDS } from "@/domain/biometric";
import { formatDate } from "@/domain/dates";
import { biometricHeader, dialogEnrollment, ptHeader } from "@/domain/member-header";
import { cn } from "@/lib/utils";
import type { MemberDeviceAccess } from "@/server/services/biometric/devices";
import { SellPackageDialog, type CatalogPackage } from "../../pt/package-forms";
import type { MemberPackage } from "../../pt/pt-shared";
import { Countdown, settling, useLiveDevices, useSecondsLeft, useStartEnrollment } from "./enrollment-watch";
import { DoorAccessDialog, doorSummary } from "./fingerprint-card";

type Device = MemberDeviceAccess["devices"][number];

/** Done (green) and kept out (red) looks on top of the outline button. */
const DONE = "border-good/40 bg-good/10 text-good-text hover:bg-good/15 hover:text-good-text";
const KEPT_OUT = "border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15 hover:text-destructive";

/** An icon with a small green tick, for a done button. */
function Ticked({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="relative inline-flex">
      <Icon aria-hidden />
      <span className="absolute -right-1.5 -bottom-1 grid size-3 place-items-center rounded-full bg-good ring-[1.5px] ring-card">
        <Check className="size-2 text-white" strokeWidth={4} aria-hidden />
      </span>
    </span>
  );
}

const fingersText = (n: number) => `${n} ${n === 1 ? "finger" : "fingers"}`;

// ─────────────────────────────── Biometric ───────────────────────────────

type BiometricProps = {
  gymSlug: string;
  memberId: string;
  firstName: string;
  access: MemberDeviceAccess;
  /** The member's status as the profile shows it, e.g. "Expired". */
  membershipText: string;
  canEnroll: boolean;
  canEditDoor: boolean;
  /** The Fingerprint block on the Overview tab. */
  fingerprintHref: string;
};

/** "Add biometric", "Adding…", "Biometric added" or "Biometric blocked" beside Renew. */
export function BiometricHeaderButton({ gymSlug, memberId, firstName, access, membershipText, canEnroll, canEditDoor, fingerprintHref }: BiometricProps) {
  const devices = useLiveDevices(access.devices);
  const state = biometricHeader({ takenBy: access.takenBy, devices }, canEnroll);
  const startEnrollment = useStartEnrollment();
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState<Step | null>(null);
  const [doorOpen, setDoorOpen] = useState(false);
  if (!state) return null;

  const start = (deviceId: string) => {
    const device = devices.find((d) => d.deviceId === deviceId);
    // The page's own copy, as the card passes: the store keeps the page's enroll as the one replaced.
    const onPage = access.devices.find((d) => d.deviceId === deviceId);
    if (!device || !onPage) return;
    // The dialog follows the device's next enroll after this one (see dialogEnrollment).
    setStep({ kind: "progress", deviceId, before: device.enrollment?.commandId ?? null });
    startTransition(async () => {
      const commandId = await startEnrollment(onPage);
      // Couldn't start (the error is shown): back to the devices, or close. Closed meanwhile: stay closed.
      if (!commandId) setStep((s) => (s === null ? s : devices.length > 1 ? { kind: "pick" } : null));
    });
  };
  // One device to use: start straight away. Otherwise (or if it's offline) ask which one.
  const add = () => (devices.length === 1 && devices[0].ready ? start(devices[0].deviceId) : setStep({ kind: "pick" }));

  const showCard = (
    <DropdownMenuItem asChild>
      <Link href={fingerprintHref}>
        <ArrowDown aria-hidden /> Show fingerprint card
      </Link>
    </DropdownMenuItem>
  );
  const changeDoor = canEditDoor && (
    <DropdownMenuItem onSelect={() => setDoorOpen(true)}>
      <DoorOpen aria-hidden /> Change door access
    </DropdownMenuItem>
  );

  let button;
  if (state.kind === "add") {
    button = (
      <Button variant="outline" onClick={add}>
        <Fingerprint aria-hidden /> Add biometric
      </Button>
    );
  } else if (state.kind === "adding") {
    const view = devices.find((d) => d.deviceId === state.deviceId)?.enrollment ?? null;
    button = (
      <Button variant="outline" onClick={() => setStep({ kind: "progress", deviceId: state.deviceId, before: null })}>
        <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> Adding…
        {view && <SecondsLeft key={`${view.commandId}:${view.state}:${view.secondsLeft}`} seconds={view.secondsLeft ?? ENROLL_SCREEN_SECONDS} sending={view.state === "sending"} />}
      </Button>
    );
  } else if (state.kind === "added") {
    const missing = state.missing.length ? `Not on ${state.missing.map((m) => m.name).join(", ")} yet.` : null;
    button = (
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className={DONE}>
            <Ticked icon={Fingerprint} /> Biometric added
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel className="grid gap-1 text-xs leading-relaxed font-normal text-muted-foreground">
            <span>On {state.enrolled.map((e) => (e.fingers ? `${e.name}, ${fingersText(e.fingers)}` : e.name)).join("; ")}.</span>
            {missing && <span>{missing}</span>}
            <span>Door access: {doorSummary(access.door)}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {canEnroll && (
            <DropdownMenuItem onSelect={add}>
              <Fingerprint aria-hidden /> Add another finger
            </DropdownMenuItem>
          )}
          {changeDoor}
          {showCard}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  } else {
    const why =
      access.door.access === "BLOCKED"
        ? `Blocked by the gym${access.door.note ? `: ${access.door.note}` : "."}`
        : `${membershipText}. Let back in automatically when their membership is active again.`;
    button = (
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className={KEPT_OUT}>
            <Ban aria-hidden /> Biometric blocked
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel className="grid gap-1 text-xs leading-relaxed font-normal text-muted-foreground">
            <span>Kept out at {state.devices.join(", ")}.</span>
            <span>{why}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {changeDoor}
          {showCard}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <>
      {button}
      {canEnroll && (
        <Dialog open={step !== null} onOpenChange={(o) => !o && setStep(null)}>
          <DialogContent className="sm:max-w-md">
            {step !== null && <AddBiometric step={step} devices={devices} firstName={firstName} pin={access.pin} pending={pending} onStart={start} onClose={() => setStep(null)} />}
          </DialogContent>
        </Dialog>
      )}
      {canEditDoor && <DoorAccessDialog open={doorOpen} onOpenChange={setDoorOpen} gymSlug={gymSlug} memberId={memberId} firstName={firstName} door={access.door} />}
    </>
  );
}

function SecondsLeft({ seconds, sending }: { seconds: number; sending: boolean }) {
  const left = useSecondsLeft(seconds, sending);
  if (sending) return null;
  return (
    <span className="font-medium tabular-nums text-muted-foreground">
      {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
    </span>
  );
}

/** Which device the enroll dialog is on. `before`: the device's enroll when staff pressed start, if any. */
type Step = { kind: "pick" } | { kind: "progress"; deviceId: string; before: string | null };

/** The enroll dialog's body, mounted fresh each time it opens. */
function AddBiometric({
  step,
  devices,
  firstName,
  pin,
  pending,
  onStart,
  onClose,
}: {
  step: Step;
  devices: Device[];
  firstName: string;
  pin: string;
  pending: boolean;
  onStart: (deviceId: string) => void;
  onClose: () => void;
}) {
  // Suggest the first online device that doesn't have their finger yet.
  const suggested = devices.find((d) => d.ready && !(d.user && !d.user.needsEnroll)) ?? devices.find((d) => d.ready);
  const [picked, setPicked] = useState(suggested?.deviceId ?? "");

  if (step.kind === "pick") {
    const anyReady = devices.some((d) => d.ready);
    return (
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (picked) onStart(picked);
        }}
      >
        <DialogHeader>
          <DialogTitle>Add biometric</DialogTitle>
          <DialogDescription>Which device is {firstName} standing at?</DialogDescription>
        </DialogHeader>
        <fieldset className="grid gap-2">
          <legend className="sr-only">Device</legend>
          {devices.map((d) => (
            <label
              key={d.deviceId}
              className={cn(
                "flex items-center gap-3 rounded-[12px] border px-3 py-2.5 text-sm",
                d.ready ? "cursor-pointer" : "cursor-not-allowed bg-muted/40 text-muted-foreground",
                picked === d.deviceId && "border-primary bg-primary/5"
              )}
            >
              <input type="radio" name="device" value={d.deviceId} checked={picked === d.deviceId} disabled={!d.ready} onChange={() => setPicked(d.deviceId)} />
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="font-medium">{d.name}</span>
                <span className="text-xs text-muted-foreground">{onDeviceText(d)}</span>
              </span>
              {d.ready ? <StatusDot tone="good" className="text-xs">Online</StatusDot> : <span className="text-xs">Offline</span>}
            </label>
          ))}
        </fieldset>
        {!anyReady && <p className="text-sm text-muted-foreground">No device has called in for a few minutes. Check it&apos;s on and connected, then try again.</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!picked || pending}>
            Start
          </Button>
        </DialogFooter>
      </form>
    );
  }

  const device = devices.find((d) => d.deviceId === step.deviceId);
  const view = dialogEnrollment(device?.enrollment ?? null, step.before);
  const name = device?.name ?? "the device";

  if (view?.state === "done") {
    return (
      <div className="grid justify-items-center gap-3 text-center">
        <span className="mt-2 grid size-14 place-items-center rounded-full bg-good/10">
          <Check className="size-7 text-good" strokeWidth={2.5} aria-hidden />
        </span>
        <DialogHeader className="items-center text-center">
          <DialogTitle>Biometric added</DialogTitle>
          <DialogDescription>
            {firstName}&apos;s fingerprint is saved on {name}. They can punch in now.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="w-full">
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </div>
    );
  }

  if (view && !settling(view)) {
    return (
      <div className="grid justify-items-center gap-3 text-center">
        <span className="mt-2 grid size-14 place-items-center rounded-full bg-warn/10">
          <CircleAlert className="size-7 text-warn-text" aria-hidden />
        </span>
        <DialogHeader className="items-center text-center">
          <DialogTitle>Not finished</DialogTitle>
          <DialogDescription>{view.message}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="w-full">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button onClick={() => onStart(step.deviceId)} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCcw aria-hidden />} Try again
          </Button>
        </DialogFooter>
      </div>
    );
  }

  return (
    <div className="grid justify-items-center gap-4 text-center" role="status" aria-live="polite">
      <DialogHeader className="self-stretch">
        <DialogTitle>Place finger on {name}</DialogTitle>
        <DialogDescription className="sr-only">The device is waiting for {firstName}&apos;s finger.</DialogDescription>
      </DialogHeader>
      <Countdown
        key={`${view?.commandId}:${view?.state}:${view?.secondsLeft}`}
        size="lg"
        seconds={view?.secondsLeft ?? ENROLL_SCREEN_SECONDS}
        sending={!view || view.state === "sending"}
      />
      <p className="text-sm text-muted-foreground">
        {view?.state === "waiting" ? `Ask ${firstName} to press the same finger on the sensor 3 times. The device beeps after each press.` : "Sending to the device…"}
      </p>
      <p className="text-xs text-muted-foreground">Device ID {pin}</p>
      <DialogFooter className="w-full">
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>
    </div>
  );
}

function onDeviceText(d: Device): string {
  const u = d.user;
  if (!u) return "Not added yet";
  if (u.access === "BLOCKED" || u.access === "BLOCKING" || u.access === "REMOVED" || u.access === "REMOVING") return "Kept out at the door";
  if (u.needsEnroll) return "On the device without a fingerprint";
  return u.fingers > 0 ? `${fingersText(u.fingers)} saved` : "Enrolled";
}

// ─────────────────────────────── PT ───────────────────────────────

/** "Sell PT" or "PT active" beside Renew. */
export function PtHeaderButton({
  gymSlug,
  today,
  currency,
  taxRateBps,
  catalog,
  trainers,
  member,
  packages,
  canSell,
  packagesHref,
}: {
  gymSlug: string;
  today: string;
  currency: string;
  taxRateBps: number;
  catalog: CatalogPackage[];
  trainers: { id: string; name: string }[];
  member: { id: string; name: string };
  /** Null when this staff member doesn't see PT packages. */
  packages: MemberPackage[] | null;
  canSell: boolean;
  /** The PT packages block on the Overview tab. */
  packagesHref: string;
}) {
  const [sellOpen, setSellOpen] = useState(false);
  const onSale = catalog.filter((p) => p.isActive).length;
  const state = ptHeader(packages, canSell, onSale);
  if (!state) return null;
  const canSellHere = canSell && onSale > 0;

  return (
    <>
      {state.kind === "sell" ? (
        <Button variant="outline" onClick={() => setSellOpen(true)}>
          <Dumbbell aria-hidden /> Sell PT
        </Button>
      ) : (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className={DONE}>
              <Ticked icon={Dumbbell} /> PT active
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            <DropdownMenuLabel className="grid gap-1 text-xs leading-relaxed font-normal text-muted-foreground">
              {state.running.map((p) => (
                <span key={p.id}>
                  {p.name}
                  {p.trainer ? ` with ${p.trainer.name}` : ""}: {p.remaining} of {p.sessionsTotal} sessions left, {p.state === "upcoming" ? `starts ${formatDate(p.startsOn)}` : `ends ${formatDate(p.expiresOn)}`}.
                </span>
              ))}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {canSellHere && (
              <DropdownMenuItem onSelect={() => setSellOpen(true)}>
                <Plus aria-hidden /> Sell another package
              </DropdownMenuItem>
            )}
            <DropdownMenuItem asChild>
              <Link href={packagesHref}>
                <ArrowDown aria-hidden /> Show PT packages
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {canSellHere && (
        <SellPackageDialog hideTrigger open={sellOpen} onOpenChange={setSellOpen} gymSlug={gymSlug} today={today} currency={currency} taxRateBps={taxRateBps} packages={catalog} trainers={trainers} member={member} />
      )}
    </>
  );
}
