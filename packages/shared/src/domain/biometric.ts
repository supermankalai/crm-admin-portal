import { TZDate } from "@date-fns/tz";
import { diffDays, type DateString } from "./dates";

/**
 * eSSL (ZKTeco) biometric devices in "cloud server" (ADMS / iclock push) mode. The device calls
 * us over HTTP with plain-text bodies; these helpers parse what it sends and build what we reply.
 * See docs/BIOMETRIC_ATTENDANCE.md.
 *
 * Fingerprint and face data never reach the database: we don't ask the device for it (TransFlag),
 * and if a device sends it anyway, only the PIN on those lines is read.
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

export type ParsedUser = { pin: string; name: string };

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
    users.push({ pin, name: cleanDeviceName(kv.get("Name") ?? "") });
  }
  return { users, lines: all.length };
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

export type DeviceCommandKind = "QUERY_USERS" | "REMOVE_USER" | "RESTORE_USER";

/**
 * One queued command as the device expects it: `C:<seq>:<command>`. Removing a user is the only
 * revocation every eSSL firmware accepts, and it erases their fingerprints and face on the device.
 */
export function commandLine(seq: number, cmd: { kind: DeviceCommandKind; pin?: string | null; name?: string | null }): string {
  switch (cmd.kind) {
    case "QUERY_USERS":
      return `C:${seq}:DATA QUERY USERINFO`;
    case "REMOVE_USER":
      return `C:${seq}:DATA DELETE USERINFO PIN=${cmd.pin}`;
    case "RESTORE_USER":
      return `C:${seq}:DATA UPDATE USERINFO PIN=${cmd.pin}\tName=${cleanDeviceName(cmd.name ?? "")}\tPri=0`;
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

/**
 * At most this many members are removed from one device in one go without an owner confirming
 * first. Protects against wiping everyone's fingerprints after a data mistake (a bulk import with
 * no memberships, a wrong date).
 */
export function bulkRemovalLimit(usersOnDevice: number): number {
  return Math.max(5, Math.ceil(usersOnDevice * 0.1));
}

export type DeviceStatus = "never" | "online" | "offline";

export function deviceStatus(lastSeenAt: Date | null, now: Date): DeviceStatus {
  if (!lastSeenAt) return "never";
  return now.getTime() - lastSeenAt.getTime() > OFFLINE_AFTER_MS ? "offline" : "online";
}
