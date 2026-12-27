import { TZDate } from "@date-fns/tz";
import { diffDays, type DateString } from "./dates";

/**
 * eSSL (ZKTeco) biometric devices in "cloud server" (ADMS / iclock push) mode. The device calls
 * us over HTTP with plain-text bodies; these helpers parse what it sends and build what we reply.
 * See docs/BIOMETRIC_ATTENDANCE.md.
 *
 * Fingerprint and face data never reach the database: we don't ask the device for it (TransFlag),
 * and if a device sends it anyway, only the PIN (and, on fingerprint lines, the finger slot) is
 * read. The template itself is never parsed.
 */

/** Staff PINs start here (900001, 900002…), so they never clash with member numbers. */
export const STAFF_PIN_BASE = 900_000;
/** Punches stamped this far in the future are kept but don't count (a wrong clock or a fake). */
export const FUTURE_TOLERANCE_MS = 10 * 60_000;
/** A device that hasn't called for this long shows as offline. */
export const OFFLINE_AFTER_MS = 10 * 60_000;
/** Owners and managers are alerted once a device has been silent this long during opening hours. */
export const OFFLINE_ALERT_AFTER_MS = 30 * 60_000;
/** How often (at most) a device's users are compared with memberships while it polls. */
export const ACCESS_SYNC_INTERVAL_MS = 2 * 60_000;
/** A command the device took but never answered is sent again after this long, up to 3 times. */
export const COMMAND_RESEND_AFTER_MS = 10 * 60_000;
export const COMMAND_MAX_ATTEMPTS = 3;
export const COMMANDS_PER_POLL = 10;
/** The longest grace period an owner can set before expired members are removed. */
export const MAX_GRACE_DAYS = 30;
/** Device access groups (Grp). Group 1 is every device's default "let in" group. */
export const MIN_GROUP = 1;
export const MAX_GROUP = 999;
/** Finger slots on a device: FID 0–9. */
export const MAX_FINGERS = 10;
/** An enroll request the device hasn't picked up this long after it was made is dropped. */
export const ENROLL_PICKUP_MS = 2 * 60_000;
/** An enroll request the device took but hasn't answered this long after is given up. */
export const ENROLL_ANSWER_MS = 3 * 60_000;
/** How long the device keeps its enroll screen open waiting for the finger. */
export const ENROLL_SCREEN_SECONDS = 60;
/** A device must have called this recently before staff can start an enrollment on it. */
export const DEVICE_READY_MS = 2 * 60_000;
/** Punches older than this don't move a device's "clock looks wrong" reading (backlogs). */
const SKEW_SAMPLE_MAX_AGE_MS = 5 * 60_000;

const SERIAL_RE = /^[A-Za-z0-9]{6,24}$/;
const PIN_RE = /^\d{1,9}$/;
const LOCAL_TIME_RE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;

/** The serial number as we store it (upper case), or null when it can't be one. */
export function normalizeSerial(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim();
  return SERIAL_RE.test(s) ? s.toUpperCase() : null;
}

/** Device PINs are digits; "0042" and "42" are the same person on the device. */
export function normalizePin(raw: string): string | null {
  const s = raw.trim();
  if (!PIN_RE.test(s)) return null;
  return String(Number(s));
}

export type PinOwner = { kind: "member"; memberNumber: number } | { kind: "staff"; staffNumber: number } | { kind: "none" };

/** Who a PIN belongs to by the numbering rule (a BiometricLink overrides this). */
export function pinOwner(pin: string): PinOwner {
  const n = Number(pin);
  if (!Number.isInteger(n) || n <= 0) return { kind: "none" };
  if (n > STAFF_PIN_BASE) return { kind: "staff", staffNumber: n - STAFF_PIN_BASE };
  if (n === STAFF_PIN_BASE) return { kind: "none" };
  return { kind: "member", memberNumber: n };
}

export const memberPin = (memberNumber: number) => String(memberNumber);

// ── What the device sends ──

export type ParsedPunch = { pin: string; local: string; status: number | null; verify: number | null };

const intOrNull = (v: string | undefined) => (v !== undefined && /^-?\d+$/.test(v.trim()) ? Number(v.trim()) : null);
const lines = (body: string) => body.split(/\r?\n/).map((l) => l.replace(/^\s+/, "")).filter(Boolean);

/** ATTLOG upload: `PIN \t yyyy-MM-dd HH:mm:ss \t status \t verify \t workcode …`, one per line. */
export function parseAttlog(body: string): { punches: ParsedPunch[]; rejected: number } {
  const punches: ParsedPunch[] = [];
  let rejected = 0;
  for (const line of lines(body)) {
    const f = line.split("\t");
    const pin = normalizePin(f[0] ?? "");
    const local = (f[1] ?? "").trim();
    if (!pin || !LOCAL_TIME_RE.test(local)) {
      rejected++;
      continue;
    }
    punches.push({ pin, local, status: intOrNull(f[2]), verify: intOrNull(f[3]) });
  }
  return { punches, rejected };
}

function keyValues(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of text.split("\t")) {
    const eq = part.indexOf("=");
    if (eq > 0) out.set(part.slice(0, eq).trim(), part.slice(eq + 1));
  }
  return out;
}

export type ParsedUser = { pin: string; name: string; grp: number | null; isAdmin: boolean };

/** Lines that carry fingerprint, face, palm or photo data. Only their PIN is ever read. */
const BIOMETRIC_LINE = /^(FP|FACE|FVEIN|BIODATA|BIOPHOTO|USERPIC|PALM)\s/i;

/**
 * OPERLOG upload, or the answer to DATA QUERY USERINFO: `USER PIN=1042 \t Name=Ravi …` lines (the
 * query answer may omit the "USER " prefix). Biometric lines are dropped here, unparsed; operation
 * log lines (OPLOG) are ignored.
 */
export function parseUserLines(body: string): { users: ParsedUser[]; lines: number } {
  const users: ParsedUser[] = [];
  const all = lines(body);
  for (const line of all) {
    if (BIOMETRIC_LINE.test(line)) continue;
    const rest = /^USER\s+/i.test(line) ? line.replace(/^USER\s+/i, "") : /^PIN=/i.test(line) ? line : null;
    if (rest === null) continue;
    const kv = keyValues(rest);
    const pin = normalizePin(kv.get("PIN") ?? "");
    if (!pin) continue;
    const grp = intOrNull(kv.get("Grp"));
    users.push({ pin, name: cleanDeviceName(kv.get("Name") ?? ""), grp: grp !== null && grp >= MIN_GROUP && grp <= MAX_GROUP ? grp : null, isAdmin: (intOrNull(kv.get("Pri")) ?? 0) !== 0 });
  }
  return { users, lines: all.length };
}

/**
 * Which finger slots a device holds for whom, from `FP PIN=… FID=… … TMP=…` lines (sent after an
 * enrollment, and with the user list). Only PIN and FID are read; the template is never touched.
 */
export function parseFingerLines(body: string): { pin: string; fid: number }[] {
  const out: { pin: string; fid: number }[] = [];
  for (const line of lines(body)) {
    if (!/^FP\s/i.test(line)) continue;
    let pinRaw: string | undefined;
    let fidRaw: string | undefined;
    for (const part of line.replace(/^FP\s+/i, "").split("\t")) {
      if (/^PIN=/i.test(part)) pinRaw = part.slice(4);
      else if (/^FID=/i.test(part)) fidRaw = part.slice(4);
    }
    const pin = normalizePin(pinRaw ?? "");
    const fid = intOrNull(fidRaw);
    if (pin && fid !== null && fid >= 0 && fid < MAX_FINGERS) out.push({ pin, fid });
  }
  return out;
}

/** The lowest free finger slot (0–9), or null when all ten are used. */
export function freeFingerId(used: number[]): number | null {
  for (let fid = 0; fid < MAX_FINGERS; fid++) if (!used.includes(fid)) return fid;
  return null;
}

export type CommandResult = { seq: number; returnCode: number };

/** devicecmd upload: `ID=12&Return=0&CMD=DATA`, one per line. */
export function parseCommandResults(body: string): CommandResult[] {
  const out: CommandResult[] = [];
  for (const line of lines(body)) {
    const fields = new Map(line.split("&").map((p) => [p.slice(0, p.indexOf("=")).trim(), p.slice(p.indexOf("=") + 1).trim()] as const));
    const seq = intOrNull(fields.get("ID"));
    const returnCode = intOrNull(fields.get("Return"));
    if (seq !== null && seq > 0 && returnCode !== null) out.push({ seq, returnCode });
  }
  return out;
}

/** The device clock is the gym's wall-clock time, with no zone. */
export function punchInstant(local: string, timeZone: string): Date | null {
  const m = LOCAL_TIME_RE.exec(local);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  return new Date(new TZDate(y, mo - 1, d, h, mi, s, timeZone).getTime());
}

/**
 * How far the device clock is off, from punches sent in real time (seconds; + = device ahead).
 * Null when the batch is a backlog, which says nothing about the clock.
 */
export function clockSkewSeconds(newest: Date, received: Date): number | null {
  const diff = newest.getTime() - received.getTime();
  if (diff < -SKEW_SAMPLE_MAX_AGE_MS) return null;
  return Math.round(diff / 1000);
}

const VERIFY: Record<number, string> = { 0: "Password", 1: "Fingerprint", 2: "Card", 3: "Password", 4: "Card", 15: "Face", 25: "Palm" };

/** "Fingerprint", "Face", "Card"… from the punch's verify type. */
export function verifyLabel(verify: number | null): string {
  return (verify !== null && VERIFY[verify]) || "Device";
}

// ── What we send ──

/** Names shown on the device: printable characters, no tabs or line breaks, at most 24. */
export function cleanDeviceName(name: string): string {
  return name
    .replace(/[\p{C}\t\r\n]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 24);
}

/**
 * The reply to the device's start-up call. TransFlag asks for punches and user changes only, never
 * fingerprint, face or photo uploads. TimeZone is left out on purpose: the device keeps the clock
 * the gym set on it, and we read punches in the gym's zone.
 */
export function optionsReply(serial: string, stamps: { attlog: string; operlog: string }): string {
  return [
    `GET OPTION FROM: ${serial}`,
    `ATTLOGStamp=${stamps.attlog}`,
    `OPERLOGStamp=${stamps.operlog}`,
    "ATTPHOTOStamp=None",
    "ErrorDelay=60",
    "Delay=10",
    "TransTimes=00:00;14:05",
    "TransInterval=1",
    "TransFlag=TransData AttLog OpLog EnrollUser ChgUser",
    "Realtime=1",
    "Encrypt=None",
  ].join("\n");
}

export type DeviceCommandKind = "QUERY_USERS" | "REMOVE_USER" | "RESTORE_USER" | "ADD_USER" | "ENROLL_FINGER" | "BLOCK_USER" | "UNBLOCK_USER";

/**
 * One queued command as the device expects it: `C:<seq>:<command>`.
 * - Adding, restoring, blocking and unblocking all write the user with a group (Grp). A group with
 *   no time period keeps them out while their fingerprint stays (proven on an eSSL F22).
 * - Removing a user erases their fingerprints and face on the device.
 * - ENROLL_FP opens the device's enroll screen; it answers once the finger is enrolled (Return=0)
 *   or after a timeout or ESC (Return=6).
 */
export function commandLine(seq: number, cmd: { kind: DeviceCommandKind; pin?: string | null; name?: string | null; grp?: number | null; fid?: number | null }): string {
  switch (cmd.kind) {
    case "QUERY_USERS":
      return `C:${seq}:DATA QUERY USERINFO`;
    case "REMOVE_USER":
      return `C:${seq}:DATA DELETE USERINFO PIN=${cmd.pin}`;
    case "RESTORE_USER":
    case "ADD_USER":
    case "BLOCK_USER":
    case "UNBLOCK_USER":
      return `C:${seq}:DATA UPDATE USERINFO PIN=${cmd.pin}\tName=${cleanDeviceName(cmd.name ?? "")}\tPri=0\tGrp=${cmd.grp ?? MIN_GROUP}`;
    case "ENROLL_FINGER":
      return `C:${seq}:ENROLL_FP PIN=${cmd.pin}\tFID=${cmd.fid ?? 0}\tRETRY=3\tOVERWRITE=0`;
  }
}

// ── Door access for expired members ──

/**
 * Should a member be taken off the device? Only when their last membership has run out (or was
 * cancelled) and the grace period has passed. Frozen members, members whose membership hasn't
 * started, and new members with no membership yet stay on: removing them would erase a
 * fingerprint the gym enrolled minutes ago.
 */
export function shouldRemoveFromDevice(
  decision: { result: "ALLOWED" | "DENIED_EXPIRED" | "DENIED_FROZEN" | "DENIED_NO_MEMBERSHIP" },
  endedOn: DateString | null,
  today: DateString,
  graceDays: number
): boolean {
  if (decision.result !== "DENIED_EXPIRED") return false;
  if (endedOn === null) return true; // cancelled
  return diffDays(endedOn, today) > graceDays;
}

export type DoorOverride = "AUTO" | "ALWAYS_ALLOW" | "BLOCKED";
export type CheckInResult = "ALLOWED" | "DENIED_EXPIRED" | "DENIED_FROZEN" | "DENIED_NO_MEMBERSHIP";

/**
 * What a device should do with one member: let them in, keep them out (blocked group, or removal
 * on devices without one), or delete them (deleted members). In order:
 * 1. The device doesn't manage the door (removeExpired off): always in.
 * 2. Deleted members are deleted from the device in both modes.
 * 3. An owner's override wins: Always allow / Block now.
 * 4. Blocked-group devices follow the check-in rules (expired after the grace days, frozen, not
 *    started, no plan): blocking keeps the fingerprint, so nothing is lost.
 * 5. Devices that can only remove keep part 1's rule: only ended memberships (after grace).
 */
export function doorDecision(i: {
  removeExpired: boolean;
  blockMode: boolean;
  deleted: boolean;
  override: DoorOverride;
  result: CheckInResult;
  endedOn: DateString | null;
  today: DateString;
  graceDays: number;
}): "in" | "out" | "delete" {
  if (!i.removeExpired) return "in";
  if (i.deleted) return "delete";
  if (i.override === "ALWAYS_ALLOW") return "in";
  if (i.override === "BLOCKED") return "out";
  const ended = shouldRemoveFromDevice({ result: i.result }, i.endedOn, i.today, i.graceDays);
  if (!i.blockMode) return ended ? "out" : "in";
  if (i.result === "ALLOWED") return "in";
  if (i.result === "DENIED_EXPIRED") return ended ? "out" : "in";
  return "out";
}

export type EnrollState = "sending" | "waiting" | "done" | "not_finished" | "failed";

/** An enroll request as the member page shows it. */
export function enrollmentView(
  c: { status: "QUEUED" | "SENT" | "DONE" | "FAILED"; returnCode: number | null; sentAt: Date | null },
  now: Date
): { state: EnrollState; secondsLeft: number | null; message: string } {
  switch (c.status) {
    case "QUEUED":
      return { state: "sending", secondsLeft: null, message: "Sending to the device…" };
    case "SENT": {
      const elapsed = c.sentAt ? Math.floor((now.getTime() - c.sentAt.getTime()) / 1000) : 0;
      return { state: "waiting", secondsLeft: Math.max(0, ENROLL_SCREEN_SECONDS - elapsed), message: "Waiting for the finger. Ask them to press the same finger on the device 3 times." };
    }
    case "DONE":
      return { state: "done", secondsLeft: null, message: "Fingerprint added." };
    case "FAILED":
      if (c.returnCode === 6) return { state: "not_finished", secondsLeft: null, message: "Not finished: no finger in time, or cancelled on the device." };
      if (c.returnCode !== null) return { state: "failed", secondsLeft: null, message: `The device refused (code ${c.returnCode}).` };
      return c.sentAt
        ? { state: "failed", secondsLeft: null, message: "The device didn't answer. Check it's on, then try again." }
        : { state: "failed", secondsLeft: null, message: "The device didn't pick it up. Check it's on and connected, then try again." };
  }
}

/** Night hours (device-local) for the daily user-list check: 01:00–04:59. */
const QUERY_NIGHT_FROM = 1;
const QUERY_NIGHT_TO = 5;

/**
 * Is it time to ask the device for its full user list again? Once a day, at night when the device
 * is quiet (after 20 hours), or at any hour once 48 hours have passed (a device off at night).
 */
export function dailyUserQueryDue(lastQueriedAt: Date | null, now: Date, timeZone: string): boolean {
  if (!lastQueriedAt) return true;
  const hours = (now.getTime() - lastQueriedAt.getTime()) / 3_600_000;
  if (hours >= 48) return true;
  if (hours < 20) return false;
  const hour = new TZDate(now.getTime(), timeZone).getHours();
  return hour >= QUERY_NIGHT_FROM && hour < QUERY_NIGHT_TO;
}

/**
 * At most this many members are blocked or removed on one device in one go without an owner
 * confirming first. Protects against locking everyone out, or wiping everyone's fingerprints, after
 * a data mistake (a bulk import with no memberships, a wrong date, switching on a blocked group).
 */
export function bulkRemovalLimit(usersOnDevice: number): number {
  return Math.max(5, Math.ceil(usersOnDevice * 0.1));
}

export type DeviceStatus = "never" | "online" | "offline";

export function deviceStatus(lastSeenAt: Date | null, now: Date): DeviceStatus {
  if (!lastSeenAt) return "never";
  return now.getTime() - lastSeenAt.getTime() > OFFLINE_AFTER_MS ? "offline" : "online";
}
