/**
 * What the member page header's biometric and PT buttons show. Pure: the page passes in what it
 * already loaded for the Fingerprint block and the PT packages block.
 */
import type { EnrollState } from "./biometric";
import type { PackageState } from "./pt";

/** A device user's door state, as stored (Prisma's DeviceUserAccess). */
export type DeviceUserAccessState = "ACTIVE" | "REMOVING" | "REMOVED" | "RESTORING" | "BLOCKING" | "BLOCKED" | "UNBLOCKING";

export type HeaderDevice = {
  deviceId: string;
  name: string;
  ready: boolean;
  user: { access: DeviceUserAccessState; needsEnroll: boolean; fingers: number } | null;
  enrollment: { commandId: string; state: EnrollState } | null;
};

export type BiometricHeader =
  | { kind: "adding"; deviceId: string; commandId: string }
  | { kind: "blocked"; devices: string[] }
  | { kind: "added"; enrolled: { deviceId: string; name: string; fingers: number }[]; missing: { deviceId: string; name: string; ready: boolean }[] }
  | { kind: "add" };

const KEPT_OUT: ReadonlySet<DeviceUserAccessState> = new Set(["BLOCKED", "BLOCKING", "REMOVED", "REMOVING"]);
const LET_IN: ReadonlySet<DeviceUserAccessState> = new Set(["ACTIVE", "UNBLOCKING"]);

const enrolledOn = (d: HeaderDevice) => !!d.user && LET_IN.has(d.user.access) && !d.user.needsEnroll;

/**
 * In this order: an enroll waiting on a device (only for staff who can enroll, as only they can ask
 * how it's going), kept out on any device, a finger on at least one device, else "Add biometric"
 * for staff who can enroll. Nothing when the device ID belongs to someone else.
 */
export function biometricHeader(access: { takenBy: string | null; devices: HeaderDevice[] } | null, canEnroll: boolean): BiometricHeader | null {
  if (!access || access.takenBy) return null;
  const { devices } = access;
  if (canEnroll) {
    const waiting = devices.find((d) => d.enrollment?.state === "sending" || d.enrollment?.state === "waiting");
    if (waiting?.enrollment) return { kind: "adding", deviceId: waiting.deviceId, commandId: waiting.enrollment.commandId };
  }
  const blocked = devices.filter((d) => d.user && KEPT_OUT.has(d.user.access));
  if (blocked.length) return { kind: "blocked", devices: blocked.map((d) => d.name) };
  const enrolled = devices.filter(enrolledOn);
  if (enrolled.length) {
    return {
      kind: "added",
      enrolled: enrolled.map((d) => ({ deviceId: d.deviceId, name: d.name, fingers: d.user?.fingers ?? 0 })),
      missing: devices.filter((d) => !enrolledOn(d)).map((d) => ({ deviceId: d.deviceId, name: d.name, ready: d.ready })),
    };
  }
  return canEnroll ? { kind: "add" } : null;
}

export type HeaderPackage = {
  name: string;
  remaining: number;
  sessionsTotal: number;
  state: PackageState;
  startsOn: string;
  expiresOn: string;
  trainer: { name: string } | null;
};

/**
 * "PT active" while a package is active or yet to start; otherwise "Sell PT" for staff who can sell
 * and have a package on sale. `packages` is null when this staff member doesn't see PT packages.
 */
export function ptHeader<P extends HeaderPackage>(packages: P[] | null, canSell: boolean, onSale: number): { kind: "active"; running: P[] } | { kind: "sell" } | null {
  if (!packages) return null;
  const running = packages.filter((p) => p.state === "active" || p.state === "upcoming");
  if (running.length) return { kind: "active", running };
  return canSell && onSale > 0 ? { kind: "sell" } : null;
}

const settlingState = (s: EnrollState) => s === "sending" || s === "waiting";

/**
 * The enroll to show for one device, from the page's last render (`server`) and what this page
 * started or watched since (`mine`; `base` is the page's command when it was started here).
 * Same command: the live view, unless the page already knows it finished. Different commands:
 * one started here beats the page's older one; otherwise the page's is newer.
 */
export function liveEnrollment<E extends { commandId: string; state: EnrollState }>(mine: (E & { base?: string | null }) | undefined, server: E | null): E | null {
  if (!mine) return server;
  if (!server) return mine;
  if (mine.commandId === server.commandId) return settlingState(mine.state) && !settlingState(server.state) ? server : mine;
  return mine.base !== undefined && mine.base === server.commandId ? mine : server;
}

/**
 * What the enroll dialog shows for its device: the device's latest enroll once it is newer than
 * the one there when staff pressed start (`before`); until then the request is on its way. It
 * follows the device rather than the id the start call returns, so the dialog can't wait on an id
 * it never gets.
 */
export function dialogEnrollment<E extends { commandId: string }>(live: E | null, before: string | null): E | null {
  return live && live.commandId !== before ? live : null;
}
