import { describe, expect, it } from "vitest";
import {
  bulkRemovalLimit,
  cleanDeviceName,
  clockSkewSeconds,
  commandLine,
  deviceStatus,
  normalizePin,
  normalizeSerial,
  optionsReply,
  parseAttlog,
  parseCommandResults,
  parseUserLines,
  pinOwner,
  punchInstant,
  shouldRemoveFromDevice,
  verifyLabel,
} from "@/domain/biometric";
import { deviceSchema, linkPinSchema } from "@/lib/validation/biometric";

/** eSSL / ZKTeco ADMS protocol: parsing what devices send, building what we reply, access rules. */

describe("serials and PINs", () => {
  it("normalises serial numbers and rejects anything else", () => {
    expect(normalizeSerial(" cqz7224460123 ")).toBe("CQZ7224460123");
    expect(normalizeSerial("AB12")).toBeNull();
    expect(normalizeSerial("CQZ-722446")).toBeNull();
    expect(normalizeSerial(null)).toBeNull();
  });

  it("treats PINs as numbers (leading zeros don't matter) and splits members from staff", () => {
    expect(normalizePin("0042")).toBe("42");
    expect(normalizePin("12a")).toBeNull();
    expect(normalizePin("1234567890")).toBeNull();
    expect(pinOwner("1042")).toEqual({ kind: "member", memberNumber: 1042 });
    expect(pinOwner("900003")).toEqual({ kind: "staff", staffNumber: 3 });
    expect(pinOwner("900000")).toEqual({ kind: "none" });
    expect(pinOwner("0")).toEqual({ kind: "none" });
  });
});

describe("parsing device uploads", () => {
  it("reads ATTLOG lines and skips malformed ones", () => {
    const body = "1042\t2026-10-22 07:42:10\t0\t1\t0\t0\n\n0007\t2026-10-22 07:43:00\t0\t15\nabc\t2026-10-22 07:44:00\t0\t1\n1043\tyesterday\t0\t1\r\n";
    const r = parseAttlog(body);
    expect(r.punches).toEqual([
      { pin: "1042", local: "2026-10-22 07:42:10", status: 0, verify: 1 },
      { pin: "7", local: "2026-10-22 07:43:00", status: 0, verify: 15 },
    ]);
    expect(r.rejected).toBe(2);
  });

  it("reads users and never parses fingerprint or face lines", () => {
    const body = [
      "USER PIN=1042\tName=Ravi Kumar\tPri=0\tPasswd=\tCard=\tGrp=1\tTZ=0000000000000000\tVerify=0",
      "FP PIN=1042\tFID=6\tSize=1200\tValid=1\tTMP=SECRETTEMPLATEDATA",
      "FACE PIN=1042\tFID=0\tSIZE=2000\tVALID=1\tTMP=FACEDATA",
      "BIOPHOTO PIN=1042\tFileName=x.jpg\tSize=10\tContent=AAAA",
      "OPLOG 4\t0\t2026-10-22 07:00:00\t0\t0\t0\t0",
      "PIN=55\tName=Old\tTabbed",
    ].join("\n");
    const r = parseUserLines(body);
    expect(r.users).toEqual([
      { pin: "1042", name: "Ravi Kumar" },
      { pin: "55", name: "Old" },
    ]);
    expect(JSON.stringify(r)).not.toContain("SECRET");
    expect(JSON.stringify(r)).not.toContain("FACEDATA");
  });

  it("reads command results", () => {
    expect(parseCommandResults("ID=12&Return=0&CMD=DATA\nID=13&Return=-1002&CMD=DATA\ngarbage\n")).toEqual([
      { seq: 12, returnCode: 0 },
      { seq: 13, returnCode: -1002 },
    ]);
  });

  it("reads the device clock in the gym's time zone", () => {
    expect(punchInstant("2026-10-22 07:42:10", "Asia/Kolkata")?.toISOString()).toBe("2026-10-22T02:12:10.000Z");
    expect(punchInstant("2026-13-01 07:00:00", "Asia/Kolkata")).toBeNull();
  });

  it("measures clock skew only from punches sent in real time", () => {
    const now = new Date("2026-10-22T02:12:10Z");
    expect(clockSkewSeconds(new Date("2026-10-22T02:20:10Z"), now)).toBe(480);
    expect(clockSkewSeconds(new Date("2026-10-22T02:11:10Z"), now)).toBe(-60);
    expect(clockSkewSeconds(new Date("2026-10-21T02:12:10Z"), now)).toBeNull();
  });

  it("labels the verify type", () => {
    expect(verifyLabel(1)).toBe("Fingerprint");
    expect(verifyLabel(15)).toBe("Face");
    expect(verifyLabel(99)).toBe("Device");
    expect(verifyLabel(null)).toBe("Device");
  });
});

describe("what we send", () => {
  it("asks for punches and user changes only, never biometric uploads", () => {
    const reply = optionsReply("CQZ7224460123", { attlog: "9999", operlog: "0" });
    expect(reply.split("\n")[0]).toBe("GET OPTION FROM: CQZ7224460123");
    expect(reply).toContain("ATTLOGStamp=9999");
    expect(reply).toContain("Realtime=1");
    const flags = reply.split("\n").find((l) => l.startsWith("TransFlag="))!;
    expect(flags).not.toMatch(/FP|Face|Photo|Pic/i);
    expect(reply).not.toContain("TimeZone");
  });

  it("builds commands with a clean name", () => {
    expect(commandLine(7, { kind: "REMOVE_USER", pin: "1042" })).toBe("C:7:DATA DELETE USERINFO PIN=1042");
    expect(commandLine(8, { kind: "RESTORE_USER", pin: "1042", name: "Ravi\tKumar\nX" })).toBe("C:8:DATA UPDATE USERINFO PIN=1042\tName=Ravi Kumar X\tPri=0");
    expect(commandLine(9, { kind: "QUERY_USERS" })).toBe("C:9:DATA QUERY USERINFO");
    expect(cleanDeviceName("  A very long member name that goes on  ")).toHaveLength(24);
  });
});

describe("door access rules", () => {
  const expired = { result: "DENIED_EXPIRED" as const };
  it("removes a member only once the membership has ended and the grace days have passed", () => {
    expect(shouldRemoveFromDevice({ result: "ALLOWED" }, null, "2026-10-22", 0)).toBe(false);
    expect(shouldRemoveFromDevice(expired, "2026-10-21", "2026-10-22", 0)).toBe(true);
    expect(shouldRemoveFromDevice(expired, "2026-10-21", "2026-10-22", 1)).toBe(false);
    expect(shouldRemoveFromDevice(expired, "2026-10-20", "2026-10-22", 1)).toBe(true);
    expect(shouldRemoveFromDevice(expired, null, "2026-10-22", 7)).toBe(true); // cancelled
  });

  it("never removes frozen members or members without a membership yet", () => {
    expect(shouldRemoveFromDevice({ result: "DENIED_FROZEN" }, null, "2026-10-22", 0)).toBe(false);
    expect(shouldRemoveFromDevice({ result: "DENIED_NO_MEMBERSHIP" }, null, "2026-10-22", 0)).toBe(false);
  });

  it("holds large removal batches for confirmation", () => {
    expect(bulkRemovalLimit(0)).toBe(5);
    expect(bulkRemovalLimit(40)).toBe(5);
    expect(bulkRemovalLimit(400)).toBe(40);
  });

  it("shows a device offline after 10 quiet minutes", () => {
    const now = new Date("2026-10-22T10:00:00Z");
    expect(deviceStatus(null, now)).toBe("never");
    expect(deviceStatus(new Date("2026-10-22T09:55:00Z"), now)).toBe("online");
    expect(deviceStatus(new Date("2026-10-22T09:45:00Z"), now)).toBe("offline");
  });
});

describe("validation", () => {
  it("normalises the serial and checks the IP", () => {
    const ok = deviceSchema.safeParse({ name: "Main", serialNumber: "cqz7224460123", locationId: "loc", allowedIp: "", removeExpired: true, removeGraceDays: "2" });
    expect(ok.success && ok.data).toMatchObject({ serialNumber: "CQZ7224460123", allowedIp: null, removeGraceDays: 2 });
    expect(deviceSchema.safeParse({ name: "Main", serialNumber: "CQZ7224460123", locationId: "loc", allowedIp: "not-an-ip", removeExpired: true, removeGraceDays: 0 }).success).toBe(false);
    expect(deviceSchema.safeParse({ name: "Main", serialNumber: "x", locationId: "loc", allowedIp: "", removeExpired: true, removeGraceDays: 0 }).success).toBe(false);
    expect(deviceSchema.safeParse({ name: "Main", serialNumber: "CQZ7224460123", locationId: "loc", allowedIp: "", removeExpired: true, removeGraceDays: 31 }).success).toBe(false);
  });

  it("only links member-range device IDs", () => {
    expect(linkPinSchema.safeParse({ pin: "0055", memberId: "m" }).success && linkPinSchema.parse({ pin: "0055", memberId: "m" }).pin).toBe("55");
    expect(linkPinSchema.safeParse({ pin: "900001", memberId: "m" }).success).toBe(false);
    expect(linkPinSchema.safeParse({ pin: "0", memberId: "m" }).success).toBe(false);
  });
});
