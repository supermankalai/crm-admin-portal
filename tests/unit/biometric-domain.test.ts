import { describe, expect, it } from "vitest";
import {
  bulkRemovalLimit,
  cleanDeviceName,
  clockSkewSeconds,
  commandLine,
  dailyUserQueryDue,
  deviceStatus,
  doorDecision,
  enrollmentView,
  freeFingerId,
  normalizePin,
  normalizeSerial,
  optionsReply,
  parseAttlog,
  parseCommandResults,
  parseFingerLines,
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
      { pin: "1042", name: "Ravi Kumar", grp: 1, isAdmin: false },
      { pin: "55", name: "Old", grp: null, isAdmin: false },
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
    expect(commandLine(8, { kind: "RESTORE_USER", pin: "1042", name: "Ravi\tKumar\nX" })).toBe("C:8:DATA UPDATE USERINFO PIN=1042\tName=Ravi Kumar X\tPri=0\tGrp=1");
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

describe("enrolling and blocked groups", () => {
  it("builds the lines for adding, blocking, unblocking and enrolling", () => {
    expect(commandLine(5, { kind: "BLOCK_USER", pin: "7", name: "Ravi K", grp: 100 })).toBe("C:5:DATA UPDATE USERINFO PIN=7\tName=Ravi K\tPri=0\tGrp=100");
    expect(commandLine(6, { kind: "UNBLOCK_USER", pin: "7", name: "Ravi K", grp: 1 })).toBe("C:6:DATA UPDATE USERINFO PIN=7\tName=Ravi K\tPri=0\tGrp=1");
    expect(commandLine(7, { kind: "ADD_USER", pin: "7", name: "Ravi K", grp: 100 })).toBe("C:7:DATA UPDATE USERINFO PIN=7\tName=Ravi K\tPri=0\tGrp=100");
    expect(commandLine(8, { kind: "RESTORE_USER", pin: "7", name: "Ravi K", grp: null })).toBe("C:8:DATA UPDATE USERINFO PIN=7\tName=Ravi K\tPri=0\tGrp=1");
    expect(commandLine(9, { kind: "ENROLL_FINGER", pin: "7", fid: 2 })).toBe("C:9:ENROLL_FP PIN=7\tFID=2\tRETRY=3\tOVERWRITE=0");
  });

  it("reads the group and the admin flag from user lines", () => {
    expect(parseUserLines("USER PIN=5\tName=A\tPri=14\tGrp=100\nPIN=6\tName=B\tPri=0").users).toEqual([
      { pin: "5", name: "A", grp: 100, isAdmin: true },
      { pin: "6", name: "B", grp: null, isAdmin: false },
    ]);
  });

  it("reads only the PIN and finger slot from fingerprint lines", () => {
    const r = parseFingerLines("FP PIN=5\tFID=3\tSize=9\tValid=1\tTMP=SECRET\nFP PIN=x\tFID=1\nFP PIN=6\tFID=12\nFACE PIN=7\tFID=0");
    expect(r).toEqual([{ pin: "5", fid: 3 }]);
    expect(JSON.stringify(r)).not.toContain("SECRET");
  });

  it("picks the lowest free finger slot", () => {
    expect(freeFingerId([])).toBe(0);
    expect(freeFingerId([0, 1, 3])).toBe(2);
    expect(freeFingerId([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])).toBeNull();
  });

  it("decides in, out or delete for each device user", () => {
    const base = { removeExpired: true, blockMode: true, deleted: false, override: "AUTO" as const, result: "ALLOWED" as const, endedOn: null, today: "2026-12-27", graceDays: 0 };
    expect(doorDecision({ ...base, removeExpired: false, deleted: true })).toBe("in");
    expect(doorDecision({ ...base, deleted: true })).toBe("delete");
    expect(doorDecision({ ...base, blockMode: false, deleted: true })).toBe("delete");
    expect(doorDecision({ ...base, override: "ALWAYS_ALLOW", result: "DENIED_EXPIRED", endedOn: "2026-12-01" })).toBe("in");
    expect(doorDecision({ ...base, override: "BLOCKED" })).toBe("out");
    expect(doorDecision({ ...base, result: "DENIED_FROZEN" })).toBe("out");
    expect(doorDecision({ ...base, result: "DENIED_NO_MEMBERSHIP" })).toBe("out");
    expect(doorDecision({ ...base, result: "DENIED_EXPIRED", endedOn: "2026-12-26", graceDays: 3 })).toBe("in");
    expect(doorDecision({ ...base, result: "DENIED_EXPIRED", endedOn: "2026-12-20", graceDays: 3 })).toBe("out");
    expect(doorDecision({ ...base, blockMode: false, result: "DENIED_FROZEN" })).toBe("in");
    expect(doorDecision({ ...base, blockMode: false, result: "DENIED_NO_MEMBERSHIP" })).toBe("in");
    expect(doorDecision({ ...base, blockMode: false, result: "DENIED_EXPIRED", endedOn: "2026-12-22" })).toBe("out");
  });

  it("describes an enrollment for the member page", () => {
    const now = new Date("2026-12-27T10:00:00Z");
    const ago = (s: number) => new Date(now.getTime() - s * 1000);
    expect(enrollmentView({ status: "QUEUED", returnCode: null, sentAt: null }, now).state).toBe("sending");
    expect(enrollmentView({ status: "SENT", returnCode: null, sentAt: ago(20) }, now)).toMatchObject({ state: "waiting", secondsLeft: 40 });
    expect(enrollmentView({ status: "SENT", returnCode: null, sentAt: ago(90) }, now)).toMatchObject({ state: "waiting", secondsLeft: 0 });
    expect(enrollmentView({ status: "DONE", returnCode: 0, sentAt: ago(70) }, now).state).toBe("done");
    expect(enrollmentView({ status: "FAILED", returnCode: 6, sentAt: ago(70) }, now).state).toBe("not_finished");
    const refused = enrollmentView({ status: "FAILED", returnCode: -1, sentAt: ago(5) }, now);
    expect(refused.state).toBe("failed");
    expect(refused.message).toContain("code -1");
    expect(enrollmentView({ status: "FAILED", returnCode: null, sentAt: null }, now).message).toMatch(/didn't pick it up/);
    expect(enrollmentView({ status: "FAILED", returnCode: null, sentAt: ago(200) }, now).message).toMatch(/didn't answer/);
  });

  it("asks for the user list again once a day, at night when it can", () => {
    const tz = "Asia/Kolkata";
    const at230 = new Date("2026-12-27T21:00:00Z"); // 02:30 IST on the 28th
    const at1400 = new Date("2026-12-27T08:30:00Z"); // 14:00 IST
    const hoursBefore = (d: Date, h: number) => new Date(d.getTime() - h * 3_600_000);
    expect(dailyUserQueryDue(null, at1400, tz)).toBe(true);
    expect(dailyUserQueryDue(hoursBefore(at230, 21), at230, tz)).toBe(true);
    expect(dailyUserQueryDue(hoursBefore(at1400, 21), at1400, tz)).toBe(false);
    expect(dailyUserQueryDue(hoursBefore(at1400, 49), at1400, tz)).toBe(true);
    expect(dailyUserQueryDue(hoursBefore(at230, 2), at230, tz)).toBe(false);
  });
});
