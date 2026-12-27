import { describe, expect, it } from "vitest";
import { biometricHeader, ptHeader, type HeaderDevice, type HeaderPackage } from "@/domain/member-header";

const device = (over: Partial<HeaderDevice> = {}): HeaderDevice => ({ deviceId: "d1", name: "Front door", ready: true, user: null, enrollment: null, ...over });
const user = (access: NonNullable<HeaderDevice["user"]>["access"], needsEnroll = false, fingers = 1) => ({ access, needsEnroll, fingers });

describe("biometricHeader", () => {
  it("shows nothing without device access, or when the device ID is someone else's", () => {
    expect(biometricHeader(null, true)).toBeNull();
    expect(biometricHeader({ takenBy: "Asha R", devices: [device()] }, true)).toBeNull();
  });

  it("shows the enroll in progress first, but only to staff who can enroll", () => {
    const access = { takenBy: null, devices: [device({ user: user("BLOCKED"), enrollment: { commandId: "c1", state: "waiting" } })] };
    expect(biometricHeader(access, true)).toEqual({ kind: "adding", deviceId: "d1", commandId: "c1" });
    expect(biometricHeader({ takenBy: null, devices: [device({ enrollment: { commandId: "c1", state: "sending" } })] }, true)).toEqual({ kind: "adding", deviceId: "d1", commandId: "c1" });
    // Without check-in permission there's no status polling: fall through to what the device holds.
    expect(biometricHeader(access, false)).toEqual({ kind: "blocked", devices: ["Front door"] });
  });

  it("ignores finished enrolls", () => {
    expect(biometricHeader({ takenBy: null, devices: [device({ user: user("ACTIVE"), enrollment: { commandId: "c1", state: "done" } })] }, true)).toMatchObject({ kind: "added" });
    expect(biometricHeader({ takenBy: null, devices: [device({ enrollment: { commandId: "c1", state: "not_finished" } })] }, true)).toEqual({ kind: "add" });
  });

  it("says blocked when any device keeps them out, even if another lets them in", () => {
    for (const access of ["BLOCKED", "BLOCKING", "REMOVED", "REMOVING"] as const) {
      const r = biometricHeader({ takenBy: null, devices: [device({ deviceId: "a", name: "Back gate", user: user("ACTIVE") }), device({ deviceId: "b", name: "Front door", user: user(access) })] }, true);
      expect(r).toEqual({ kind: "blocked", devices: ["Front door"] });
    }
  });

  it("says added when a finger is on at least one device, listing the devices still without one", () => {
    const r = biometricHeader(
      {
        takenBy: null,
        devices: [
          device({ deviceId: "a", name: "Back gate", ready: false }),
          device({ deviceId: "b", name: "Front door", user: user("ACTIVE", false, 2) }),
          device({ deviceId: "c", name: "Gym floor", user: user("ACTIVE", true, 0) }),
          device({ deviceId: "d", name: "Studio", user: user("UNBLOCKING", false, 1) }),
        ],
      },
      false
    );
    expect(r).toEqual({
      kind: "added",
      enrolled: [
        { deviceId: "b", name: "Front door", fingers: 2 },
        { deviceId: "d", name: "Studio", fingers: 1 },
      ],
      missing: [
        { deviceId: "a", name: "Back gate", ready: false },
        { deviceId: "c", name: "Gym floor", ready: true },
      ],
    });
  });

  it("offers Add biometric when no device has their finger, only to staff who can enroll", () => {
    const access = { takenBy: null, devices: [device({ user: user("ACTIVE", true, 0) }), device({ deviceId: "d2", user: user("RESTORING", true, 0) })] };
    expect(biometricHeader(access, true)).toEqual({ kind: "add" });
    expect(biometricHeader(access, false)).toBeNull();
  });
});

const pkg = (state: HeaderPackage["state"], name = "Strength 10"): HeaderPackage => ({ name, remaining: 8, sessionsTotal: 10, state, startsOn: "2026-12-27", expiresOn: "2027-01-26", trainer: { name: "Arun" } });

describe("ptHeader", () => {
  it("shows nothing when PT isn't shown to this staff member", () => {
    expect(ptHeader(null, true, 3)).toBeNull();
  });

  it("says PT active for active or upcoming packages, listing only those", () => {
    const r = ptHeader([pkg("expired", "Old"), pkg("active", "Strength 10"), pkg("upcoming", "Cardio 5"), pkg("used_up", "Done")], false, 0);
    expect(r).toEqual({ kind: "active", running: [pkg("active", "Strength 10"), pkg("upcoming", "Cardio 5")] });
  });

  it("offers Sell PT only to staff who can sell, with a package on sale", () => {
    const ended = [pkg("used_up"), pkg("expired"), pkg("cancelled")];
    expect(ptHeader(ended, true, 2)).toEqual({ kind: "sell" });
    expect(ptHeader([], true, 1)).toEqual({ kind: "sell" });
    expect(ptHeader(ended, false, 2)).toBeNull();
    expect(ptHeader(ended, true, 0)).toBeNull();
  });
});
