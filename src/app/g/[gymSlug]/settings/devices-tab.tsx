import { gymBase } from "@/lib/gym-url";
import Link from "next/link";
import { AlertTriangle, Clock } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/domain/dates";
import { formatMemberNumber } from "@/domain/member-search";
import { getEnv } from "@/server/env";
import type { listDevices } from "@/server/services/biometric/devices";
import { ApproveRemovals, DeviceControls, DeviceDialog, LinkPinDialog, UnlinkPin } from "./device-forms";

type Data = Awaited<ReturnType<typeof listDevices>>;

const STATUS = {
  online: { label: "Online", variant: "success" },
  offline: { label: "Offline", variant: "danger" },
  never: { label: "Waiting for first call", variant: "warning" },
  off: { label: "Turned off", variant: "secondary" },
} as const;

/** A device clock this far off makes check-in times wrong; worth a warning. */
const SKEW_WARNING_SECONDS = 5 * 60;

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children ?? <span className="text-muted-foreground">—</span>}</dd>
    </div>
  );
}

export function DevicesTab({ gymSlug, timeZone, readOnly, data }: { gymSlug: string; timeZone: string; readOnly: boolean; data: Data }) {
  const host = new URL(getEnv().APP_URL).hostname;
  const when = (d: Date | null) => (d ? formatDateTime(d, timeZone) : null);

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Connect a device</CardTitle>
          <CardDescription>eSSL fingerprint and face terminals send punches straight to this app over the internet. Set this up once on each device.</CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="grid list-decimal gap-2 pl-5 text-sm">
            <li>
              On the device, open <span className="font-medium">Menu → Comm → Cloud Server Setting</span> (on some models: ADMS).
            </li>
            <li>
              Set <span className="font-medium">Server address</span> to <code className="rounded bg-muted px-1 font-mono">{host}</code>, <span className="font-medium">Server port</span> to{" "}
              <code className="rounded bg-muted px-1 font-mono">80</code>, turn <span className="font-medium">Enable domain name</span> on, and HTTPS and proxy off.
            </li>
            <li>Add the device here with its serial number. It shows as online within a minute.</li>
            <li>
              Add each member on the device with their <span className="font-medium">Device ID</span> as the user ID (it&apos;s their member number, shown on their page), then enroll their finger or
              face.
            </li>
          </ol>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {data.devices.length === 0 ? "No devices yet." : `${data.devices.length} ${data.devices.length === 1 ? "device" : "devices"}.`}
          {data.locations.length === 0 && " Add a location first."}
        </p>
        {!readOnly && <DeviceDialog gymSlug={gymSlug} locations={data.locations} />}
      </div>

      {data.devices.map((d) => {
        const status = STATUS[d.status];
        return (
          <Card key={d.id}>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
              <div className="grid gap-1">
                <CardTitle className="flex flex-wrap items-center gap-2">
                  {d.name} <Badge variant={status.variant}>{status.label}</Badge>
                </CardTitle>
                <CardDescription>
                  {d.location.name} · <span className="font-mono">{d.serialNumber}</span>
                </CardDescription>
              </div>
              {!readOnly && (
                <DeviceDialog
                  gymSlug={gymSlug}
                  locations={data.locations}
                  device={{ id: d.id, name: d.name, serialNumber: d.serialNumber, locationId: d.locationId, allowedIp: d.allowedIp, removeExpired: d.removeExpired, removeGraceDays: d.removeGraceDays }}
                />
              )}
            </CardHeader>
            <CardContent className="grid gap-4">
              {d.held.length > 0 && (
                <div role="alert" className="grid gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                  <p className="flex items-center gap-2 font-medium">
                    <AlertTriangle className="size-4" aria-hidden /> {d.held.length} members are due to be removed for expired memberships
                  </p>
                  <p className="text-muted-foreground">That&apos;s more than usual at once, so nothing was removed. Check the list, renew anyone who shouldn&apos;t be on it, then confirm.</p>
                  <ul className="flex flex-wrap gap-x-3 gap-y-1">
                    {d.held.slice(0, 30).map((m) => (
                      <li key={m.pin}>
                        <Link href={`${gymBase(gymSlug)}/members/${m.memberId}`} className="underline-offset-4 hover:underline">
                          {m.name}
                        </Link>
                      </li>
                    ))}
                    {d.held.length > 30 && <li className="text-muted-foreground">and {d.held.length - 30} more</li>}
                  </ul>
                  {!readOnly && (
                    <div>
                      <ApproveRemovals gymSlug={gymSlug} deviceId={d.id} deviceName={d.name} count={d.held.length} />
                    </div>
                  )}
                </div>
              )}
              {d.clockSkewSeconds !== null && Math.abs(d.clockSkewSeconds) > SKEW_WARNING_SECONDS && (
                <p className="flex items-center gap-2 text-sm text-amber-700 dark:text-amber-400">
                  <Clock className="size-4" aria-hidden /> The device clock looks {Math.round(Math.abs(d.clockSkewSeconds) / 60)} minutes {d.clockSkewSeconds > 0 ? "fast" : "slow"}. Check its date
                  and time, or check-in times will be off.
                </p>
              )}
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Fact label="Last call">{when(d.lastSeenAt)}</Fact>
                <Fact label="Last punch">{when(d.lastPunchAt)}</Fact>
                <Fact label="Users on device">{d.userCount ?? d.counts.onDevice}</Fact>
                <Fact label="Expired members">{d.removeExpired ? `Removed${d.removeGraceDays ? ` after ${d.removeGraceDays} days` : ""} (${d.counts.removed} now)` : "Not removed"}</Fact>
                {d.counts.needsEnroll > 0 && <Fact label="To enroll again">{d.counts.needsEnroll}</Fact>}
                {d.counts.pending > 0 && <Fact label="Waiting to send">{d.counts.pending} changes</Fact>}
                {d.allowedIp && (
                  <Fact label="Accepts only from">
                    <span className="font-mono">{d.allowedIp}</span>
                  </Fact>
                )}
                {d.firmware && <Fact label="Firmware">{d.firmware}</Fact>}
              </dl>
              {!readOnly && <DeviceControls gymSlug={gymSlug} deviceId={d.id} name={d.name} isActive={d.isActive} />}
            </CardContent>
          </Card>
        );
      })}

      {data.devices.length > 0 && (
        <Card className="gap-0 py-0">
          <CardHeader className="py-5">
            <CardTitle>Device users not linked to anyone</CardTitle>
            <CardDescription>
              User IDs on your devices that aren&apos;t a member number. Link each to a member so their punches count. (IDs from 900000 up are for staff.)
            </CardDescription>
          </CardHeader>
          {data.unlinked.length === 0 ? (
            <EmptyState title="Everyone on your devices is linked" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Device ID</TableHead>
                  <TableHead>Name on device</TableHead>
                  <TableHead>Device</TableHead>
                  <TableHead>Last punch</TableHead>
                  <TableHead className="sr-only">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.unlinked.map((u) => (
                  <TableRow key={u.pin}>
                    <TableCell className="font-mono">{u.pin}</TableCell>
                    <TableCell>{u.name || <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="text-xs">{u.devices.join(", ")}</TableCell>
                    <TableCell className="text-xs">{when(u.lastPunchAt) ?? "—"}</TableCell>
                    <TableCell className="text-right">{!readOnly && <LinkPinDialog gymSlug={gymSlug} pin={u.pin} deviceName={u.name} />}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
      )}

      {data.links.length > 0 && (
        <Card className="gap-0 py-0">
          <CardHeader className="py-5">
            <CardTitle>Linked device IDs</CardTitle>
            <CardDescription>Device IDs you linked to members by hand.</CardDescription>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Device ID</TableHead>
                <TableHead>Member</TableHead>
                <TableHead className="sr-only">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.links.map((l) => (
                <TableRow key={l.pin}>
                  <TableCell className="font-mono">{l.pin}</TableCell>
                  <TableCell>
                    <Link href={`${gymBase(gymSlug)}/members/${l.member.id}`} className="underline-offset-4 hover:underline">
                      {l.member.firstName} {l.member.lastName}
                    </Link>{" "}
                    <span className="font-mono text-xs text-muted-foreground">{formatMemberNumber(l.member.memberNumber)}</span>
                  </TableCell>
                  <TableCell className="text-right">{!readOnly && <UnlinkPin gymSlug={gymSlug} pin={l.pin} memberName={`${l.member.firstName} ${l.member.lastName}`} />}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </>
  );
}
