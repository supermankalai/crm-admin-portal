import { Fingerprint } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatDateTime } from "@/domain/dates";
import type { memberDeviceAccess } from "@/server/services/biometric/devices";

type Access = NonNullable<Awaited<ReturnType<typeof memberDeviceAccess>>>;

const STATE = {
  ACTIVE: { label: "On device", variant: "success" },
  REMOVING: { label: "Being removed", variant: "warning" },
  REMOVED: { label: "Removed", variant: "danger" },
  RESTORING: { label: "Being added back", variant: "info" },
  BLOCKING: { label: "Being blocked", variant: "warning" },
  BLOCKED: { label: "Blocked", variant: "danger" },
  UNBLOCKING: { label: "Being unblocked", variant: "info" },
} as const;

/** "Device ID" on the member page: the number to enroll them under, and where they're enrolled. */
export function DeviceAccess({ access: card, timeZone }: { access: Access; timeZone: string }) {
  const access = { ...card, enrolled: card.devices.flatMap((d) => (d.user ? [{ device: d.name, ...d.user }] : [])) };
  return (
    <div className="grid gap-1">
      <dt className="flex items-center gap-1 text-xs text-muted-foreground">
        <Fingerprint className="size-3.5" aria-hidden /> Device ID
      </dt>
      <dd className="grid gap-1.5 text-sm">
        <span>
          <span className="font-mono font-medium">{access.pin}</span>
          {access.linked && <span className="text-xs text-muted-foreground"> (linked by hand)</span>}
        </span>
        {access.enrolled.length === 0 ? (
          <span className="text-xs text-muted-foreground">Not on any device yet. On the device, add user {access.pin} and enroll their finger or face.</span>
        ) : (
          <ul className="grid gap-1" aria-label="Attendance devices">
            {access.enrolled.map((e) => (
              <li key={e.device} className="grid gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <span>{e.device}</span>
                  <Badge variant={STATE[e.access].variant}>{STATE[e.access].label}</Badge>
                </span>
                <span className="text-xs text-muted-foreground">
                  {e.access === "REMOVED"
                    ? `Membership expired; removed${e.removedAt ? ` on ${formatDate(e.removedAt, timeZone)}` : ""}. Added back automatically after renewal, then they enroll again.`
                    : e.needsEnroll
                      ? "Added back after renewal. Enroll their finger or face on the device again."
                      : e.lastPunchAt
                        ? `Last punch ${formatDateTime(e.lastPunchAt, timeZone)}`
                        : "No punches yet"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </dd>
    </div>
  );
}
