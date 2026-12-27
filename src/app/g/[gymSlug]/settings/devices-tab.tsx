import { gymBase } from "@/lib/gym-url";
import Link from "next/link";
import { AlertTriangle, Clock } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/domain/dates";
import { formatMemberNumber } from "@/domain/member-search";
import { getEnv } from "@/server/env";
import type { listDevices } from "@/server/services/biometric/devices";
import { ApproveRemovals, DeviceControls, DeviceDialog, LinkPinDialog, UnlinkPin } from "./device-forms";

type Data = Awaited<ReturnType<typeof listDevices>>;

const STATUS = {
  online: { label: "Online", tone: "good" },
  offline: { label: "Offline", tone: "bad" },
  never: { label: "Waiting for first call", tone: "warn" },
  off: { label: "Turned off", tone: "neutral" },
} as const;

/** A device clock this far off makes check-in times wrong; worth a warning. */
const SKEW_WARNING_SECONDS = 5 * 60;

/** How the device keeps out members who may not train, with how many it holds that way now. */
function keptOut(d: Data["devices"][number]): string {
  if (!d.removeExpired) return "Let in (attendance only)";
  const grace = d.removeGraceDays ? ` after ${d.removeGraceDays} ${d.removeGraceDays === 1 ? "day" : "days"}` : "";
  return d.blockGroup !== null ? `Moved to group ${d.blockGroup}${grace} (${d.counts.blocked} blocked)` : `Removed${grace} (${d.counts.removed} now)`;
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid content-start gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children ?? <span className="font-normal text-muted-foreground">Not yet</span>}</dd>
    </div>
  );
}

export function DevicesTab({ gymSlug, timeZone, readOnly, data }: { gymSlug: string; timeZone: string; readOnly: boolean; data: Data }) {
  const host = new URL(getEnv().APP_URL).hostname;
  const when = (d: Date | null) => (d ? formatDateTime(d, timeZone) : null);

  return (
    <>
      <Panel title="Connect a device" description="eSSL fingerprint and face terminals send punches straight to this app over the internet. Set this up once on each device." className="animate-rise-in">
          <ol className="grid list-decimal gap-2 pl-5 text-sm marker:font-semibold marker:text-muted-foreground">
            <li>
              On the device, open <span className="font-medium">Menu, Comm, Cloud Server Setting</span> (on some models: ADMS).
            </li>
            <li>
              Set <span className="font-medium">Server address</span> to <code className="rounded bg-muted px-1 font-mono">{host}</code>, <span className="font-medium">Server port</span> to{" "}
              <code className="rounded bg-muted px-1 font-mono">80</code>, turn <span className="font-medium">Enable domain name</span> on, and HTTPS and proxy off.
            </li>
            <li>Add the device here with its serial number. It shows as online within a minute.</li>
            <li>
              Enroll members from their page: <span className="font-medium">Add fingerprint</span> opens the enroll screen on the device. You can also add them on the device itself, with their{" "}
              <span className="font-medium">Device ID</span> (their member number) as the user ID.
            </li>
          </ol>
      </Panel>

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
          <Panel
            key={d.id}
            title={
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {d.name} <StatusDot tone={status.tone} className="font-normal">{status.label}</StatusDot>
              </span>
            }
            description={
              <>
                {d.location.name}, serial <span className="font-mono">{d.serialNumber}</span>
              </>
            }
            className="animate-rise-in"
            action={
              !readOnly && (
                <DeviceDialog
                  gymSlug={gymSlug}
                  locations={data.locations}
                  device={{ id: d.id, name: d.name, serialNumber: d.serialNumber, locationId: d.locationId, allowedIp: d.allowedIp, removeExpired: d.removeExpired, removeGraceDays: d.removeGraceDays, blockGroup: d.blockGroup, allowGroup: d.allowGroup }}
                />
              )
            }
          >
            <div className="grid gap-4">
              {d.held.length > 0 && (
                <div role="alert" className="grid gap-2 rounded-[14px] border border-warn/40 bg-warn/5 p-4 text-sm">
                  <p className="flex items-center gap-2 font-medium">
                    <AlertTriangle className="size-4 shrink-0 text-warn-text" aria-hidden /> {d.held.length} members are due to be {d.blockGroup !== null ? "blocked" : "removed"} at the door
                  </p>
                  <p className="text-muted-foreground">That&apos;s more than usual at once, so nothing was changed. Check the list, renew anyone who shouldn&apos;t be on it, then confirm.</p>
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
                      <ApproveRemovals gymSlug={gymSlug} deviceId={d.id} deviceName={d.name} count={d.held.length} blockMode={d.blockGroup !== null} />
                    </div>
                  )}
                </div>
              )}
              {d.clockSkewSeconds !== null && Math.abs(d.clockSkewSeconds) > SKEW_WARNING_SECONDS && (
                <p className="flex items-center gap-2 text-sm text-warn-text">
                  <Clock className="size-4 shrink-0" aria-hidden /> The device clock looks {Math.round(Math.abs(d.clockSkewSeconds) / 60)} minutes {d.clockSkewSeconds > 0 ? "fast" : "slow"}. Check its date
                  and time, or check-in times will be off.
                </p>
              )}
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-[14px] bg-foreground/[0.035] p-4 sm:grid-cols-4">
                <Fact label="Last call">{when(d.lastSeenAt)}</Fact>
                <Fact label="Last punch">{when(d.lastPunchAt)}</Fact>
                <Fact label="Users on device">{d.userCount ?? d.counts.onDevice}</Fact>
                <Fact label="Expired members">{keptOut(d)}</Fact>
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
            </div>
          </Panel>
        );
      })}

      {data.devices.length > 0 && (
        <Panel
          title="Device users not linked to anyone"
          description="User IDs on your devices that aren't a member number. Link each to a member so their punches count. (IDs from 900000 up are for staff.)"
          body="flush"
        >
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
                    <TableCell>{u.name || <span className="text-muted-foreground">No name</span>}</TableCell>
                    <TableCell className="text-xs">{u.devices.join(", ")}</TableCell>
                    <TableCell className={u.lastPunchAt ? "text-xs" : "text-xs text-muted-foreground"}>{when(u.lastPunchAt) ?? "Not yet"}</TableCell>
                    <TableCell className="text-right">{!readOnly && <LinkPinDialog gymSlug={gymSlug} pin={u.pin} deviceName={u.name} />}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>
      )}

      {data.links.length > 0 && (
        <Panel title="Linked device IDs" description="Device IDs you linked to members by hand." body="flush">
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
        </Panel>
      )}
    </>
  );
}
