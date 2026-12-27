import { describe, expect, it } from "vitest";
import { deviceSchema, doorAccessSchema, enrollSchema } from "@/lib/validation/biometric";

/** Form rules for blocked groups, enrolling and door overrides. */

const device = { name: "Main", serialNumber: "CQZ7224460123", locationId: "loc", allowedIp: "", removeExpired: true, removeGraceDays: 0 };

describe("device groups", () => {
  it("treats an empty blocked group as delete mode and reads a number otherwise", () => {
    expect(deviceSchema.parse({ ...device, blockGroup: "", allowGroup: "1" })).toMatchObject({ blockGroup: null, allowGroup: 1 });
    expect(deviceSchema.parse({ ...device, blockGroup: "100", allowGroup: 1 })).toMatchObject({ blockGroup: 100, allowGroup: 1 });
    // Older callers that don't send the fields get delete mode and group 1.
    expect(deviceSchema.parse(device)).toMatchObject({ blockGroup: null, allowGroup: 1 });
  });

  it("refuses a blocked group equal to the normal group, or out of range", () => {
    const same = deviceSchema.safeParse({ ...device, blockGroup: "1", allowGroup: 1 });
    expect(same.success).toBe(false);
    expect(same.error?.issues[0].path).toEqual(["blockGroup"]);
    expect(deviceSchema.safeParse({ ...device, blockGroup: "1000", allowGroup: 1 }).success).toBe(false);
    expect(deviceSchema.safeParse({ ...device, blockGroup: "100", allowGroup: 0 }).success).toBe(false);
    expect(deviceSchema.safeParse({ ...device, blockGroup: "abc", allowGroup: 1 }).success).toBe(false);
  });
});

describe("enroll and door access", () => {
  it("needs a member and a device", () => {
    expect(enrollSchema.safeParse({ memberId: "m", deviceId: "d" }).success).toBe(true);
    expect(enrollSchema.safeParse({ memberId: "", deviceId: "d" }).success).toBe(false);
  });

  it("keeps the reason short and drops an empty one", () => {
    expect(doorAccessSchema.parse({ memberId: "m", access: "BLOCKED", note: "  " }).note).toBeNull();
    expect(doorAccessSchema.parse({ memberId: "m", access: "AUTO", note: " dues " }).note).toBe("dues");
    expect(doorAccessSchema.safeParse({ memberId: "m", access: "BLOCKED", note: "x".repeat(201) }).success).toBe(false);
    expect(doorAccessSchema.safeParse({ memberId: "m", access: "OPEN", note: null }).success).toBe(false);
  });
});
