"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Fingerprint, Link2, Loader2, Pencil, Power, RefreshCw, Unlink } from "lucide-react";
import { toast } from "sonner";
import type { z } from "zod";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { MemberPicker, type PickedMember } from "@/components/members/member-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { MAX_GRACE_DAYS } from "@/domain/biometric";
import { deviceSchema } from "@/lib/validation/biometric";
import { approveRemovalsAction, linkPinAction, refreshDeviceUsersAction, saveDeviceAction, setDeviceActiveAction, unlinkPinAction } from "./actions";

type DeviceValues = z.input<typeof deviceSchema>;
export type EditableDevice = { id: string; name: string; serialNumber: string; locationId: string; allowedIp: string | null; removeExpired: boolean; removeGraceDays: number };

const Err = ({ message }: { message?: string }) => (message ? <p className="text-sm text-destructive">{message}</p> : null);

export function DeviceDialog({ gymSlug, locations, device }: { gymSlug: string; locations: { id: string; name: string }[]; device?: EditableDevice }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const blank: DeviceValues = { name: "", serialNumber: "", locationId: locations[0]?.id ?? "", allowedIp: "", removeExpired: true, removeGraceDays: 0 };
  const form = useForm<DeviceValues, unknown, z.output<typeof deviceSchema>>({
    resolver: zodResolver(deviceSchema),
    defaultValues: device ? { ...device, deviceId: device.id, allowedIp: device.allowedIp ?? "" } : blank,
  });
  const e = form.formState.errors;
  const prefix = device?.id ?? "new-device";

  return (
    <>
      {device ? (
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)} aria-label={`Edit ${device.name}`}>
          <Pencil aria-hidden /> Edit
        </Button>
      ) : (
        <Button onClick={() => setOpen(true)} disabled={locations.length === 0}>
          <Fingerprint aria-hidden /> Add device
        </Button>
      )}
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <form
            noValidate
            className="grid gap-4"
            onSubmit={form.handleSubmit(() =>
              startTransition(async () => {
                const r = await saveDeviceAction(gymSlug, { ...form.getValues(), deviceId: device?.id });
                if (!r.ok) {
                  for (const [field, messages] of Object.entries(r.fieldErrors ?? {})) if (messages?.[0]) form.setError(field as keyof DeviceValues, { message: messages[0] });
                  return void toast.error(r.error);
                }
                toast.success(device ? "Device saved." : "Device added. It shows as online once it calls in.");
                setOpen(false);
                if (!device) form.reset(blank);
                router.refresh();
              })
            )}
          >
            <DialogHeader>
              <DialogTitle>{device ? `Edit ${device.name}` : "Add an attendance device"}</DialogTitle>
              <DialogDescription>An eSSL fingerprint or face terminal set to send to this app (see &ldquo;Connect a device&rdquo;).</DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor={`${prefix}-name`}>Name</Label>
              <Input id={`${prefix}-name`} placeholder="Main entrance" {...form.register("name")} aria-invalid={!!e.name} />
              <Err message={e.name?.message} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${prefix}-serial`}>Serial number</Label>
              <Input id={`${prefix}-serial`} className="font-mono uppercase" disabled={!!device} {...form.register("serialNumber")} aria-invalid={!!e.serialNumber} aria-describedby={`${prefix}-serial-hint`} />
              <p id={`${prefix}-serial-hint`} className="text-xs text-muted-foreground">
                On the device: Menu → System Info → Device Info → Serial Number.
              </p>
              <Err message={e.serialNumber?.message} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${prefix}-location`}>Location</Label>
              <NativeSelect id={`${prefix}-location`} {...form.register("locationId")} aria-invalid={!!e.locationId}>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </NativeSelect>
              <Err message={e.locationId?.message} />
            </div>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 accent-[var(--primary)]" {...form.register("removeExpired")} />
              <span>
                <span className="font-medium">Remove expired members from the device</span>
                <span className="block text-muted-foreground">
                  So the door won&apos;t open for them. This erases their fingerprint and face on the device; after renewal they&apos;re added back and enroll again.
                </span>
              </span>
            </label>
            <div className="grid gap-2">
              <Label htmlFor={`${prefix}-grace`}>Days of grace after a membership ends</Label>
              <Input id={`${prefix}-grace`} type="number" min={0} max={MAX_GRACE_DAYS} className="w-28" {...form.register("removeGraceDays")} aria-invalid={!!e.removeGraceDays} />
              <Err message={e.removeGraceDays?.message} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${prefix}-ip`}>Only accept from IP address (optional)</Label>
              <Input id={`${prefix}-ip`} className="font-mono" placeholder="e.g. 203.0.113.7" {...form.register("allowedIp")} aria-invalid={!!e.allowedIp} aria-describedby={`${prefix}-ip-hint`} />
              <p id={`${prefix}-ip-hint`} className="text-xs text-muted-foreground">
                If the gym has a fixed internet IP, enter it: calls from anywhere else are refused.
              </p>
              <Err message={e.allowedIp?.message} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="animate-spin" aria-hidden />} {device ? "Save" : "Add device"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function useDeviceAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string) =>
    new Promise<boolean>((resolve) =>
      startTransition(async () => {
        const r = await fn();
        if (!r.ok) {
          toast.error(r.error);
          return resolve(false);
        }
        toast.success(success);
        router.refresh();
        resolve(true);
      })
    );
  return { pending, run };
}

export function DeviceControls({ gymSlug, deviceId, name, isActive }: { gymSlug: string; deviceId: string; name: string; isActive: boolean }) {
  const { pending, run } = useDeviceAction();
  return (
    <div className="flex flex-wrap gap-2">
      {isActive && (
        <Button variant="outline" size="sm" disabled={pending} onClick={() => run(() => refreshDeviceUsersAction(gymSlug, { deviceId }), "The device will send its user list on its next call.")}>
          <RefreshCw aria-hidden /> Refresh user list
        </Button>
      )}
      {isActive ? (
        <ConfirmDialog
          trigger={(open) => (
            <Button variant="outline" size="sm" onClick={open}>
              <Power aria-hidden /> Turn off
            </Button>
          )}
          title={`Turn off ${name}?`}
          description="The app stops accepting its punches (the device keeps them and sends them when you turn it back on) and stops removing or adding members on it."
          confirmLabel="Turn off"
          destructive
          onConfirm={() => run(() => setDeviceActiveAction(gymSlug, { deviceId, active: false }), "Device turned off.")}
        />
      ) : (
        <Button variant="outline" size="sm" disabled={pending} onClick={() => run(() => setDeviceActiveAction(gymSlug, { deviceId, active: true }), "Device turned on.")}>
          <Power aria-hidden /> Turn on
        </Button>
      )}
    </div>
  );
}

export function ApproveRemovals({ gymSlug, deviceId, deviceName, count }: { gymSlug: string; deviceId: string; deviceName: string; count: number }) {
  const { run } = useDeviceAction();
  return (
    <ConfirmDialog
      trigger={(open) => (
        <Button size="sm" variant="destructive" onClick={open}>
          Remove {count} members
        </Button>
      )}
      title={`Remove ${count} members from ${deviceName}?`}
      description="Their fingerprints and faces are erased on the device, so the door won't open for them. Anyone who renews is added back automatically and enrolls again."
      confirmLabel="Remove them"
      destructive
      onConfirm={() => run(() => approveRemovalsAction(gymSlug, { deviceId }), "Removals sent to the device.")}
    />
  );
}

export function LinkPinDialog({ gymSlug, pin, deviceName }: { gymSlug: string; pin: string; deviceName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<PickedMember | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} aria-label={`Link device ID ${pin}`}>
        <Link2 aria-hidden /> Link
      </Button>
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Link device ID {pin}</DialogTitle>
            <DialogDescription>
              {deviceName ? `Shown on the device as “${deviceName}”. ` : ""}Choose the member who uses this ID. Their punches from the last 30 days become check-ins.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="member-picker">Member</Label>
            <MemberPicker gymSlug={gymSlug} value={picked} onChange={setPicked} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button
              disabled={!picked || pending}
              onClick={() =>
                startTransition(async () => {
                  const r = await linkPinAction(gymSlug, { pin, memberId: picked!.id });
                  if (!r.ok) return void toast.error(r.error);
                  toast.success(r.data.replayed ? `Linked. ${r.data.replayed} earlier punches were recorded as check-ins.` : "Linked.");
                  setOpen(false);
                  router.refresh();
                })
              }
            >
              {pending && <Loader2 className="animate-spin" aria-hidden />} Link
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function UnlinkPin({ gymSlug, pin, memberName }: { gymSlug: string; pin: string; memberName: string }) {
  const { run } = useDeviceAction();
  return (
    <ConfirmDialog
      trigger={(open) => (
        <Button variant="ghost" size="sm" onClick={open} aria-label={`Unlink device ID ${pin}`}>
          <Unlink aria-hidden /> Unlink
        </Button>
      )}
      title={`Unlink device ID ${pin}?`}
      description={`New punches with this ID will no longer count for ${memberName}. Check-ins already recorded stay.`}
      confirmLabel="Unlink"
      destructive
      onConfirm={() => run(() => unlinkPinAction(gymSlug, { pin }), "Unlinked.")}
    />
  );
}
