import { describe, expect, it } from "vitest";
import { biometricHeader, dialogEnrollment, liveEnrollment, ptHeader, type HeaderDevice, type HeaderPackage } from "@/domain/member-header";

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

describe("liveEnrollment", () => {
  const e = (commandId: string, state: "sending" | "waiting" | "done" | "not_finished" | "failed", base?: string | null) => ({ commandId, state, ...(base !== undefined ? { base } : {}) });

  it("uses whichever exists", () => {
    expect(liveEnrollment(undefined, null)).toBeNull();
    expect(liveEnrollment(undefined, e("s", "waiting"))).toEqual(e("s", "waiting"));
    expect(liveEnrollment(e("m", "sending", null), null)).toEqual(e("m", "sending", null));
  });

  it("keeps the live view of the same command, unless the page already knows it finished", () => {
    expect(liveEnrollment(e("c", "waiting"), e("c", "sending"))).toEqual(e("c", "waiting"));
    expect(liveEnrollment(e("c", "done"), e("c", "waiting"))).toEqual(e("c", "done"));
    expect(liveEnrollment(e("c", "waiting"), e("c", "done"))).toEqual(e("c", "done"));
  });

  it("keeps a command started here over the page's older one, and takes a newer one from the page", () => {
    // Started here while the page still showed command "old".
    expect(liveEnrollment(e("new", "sending", "old"), e("old", "not_finished"))).toEqual(e("new", "sending", "old"));
    // The page has since shown someone else's newer command.
    expect(liveEnrollment(e("new", "done", "old"), e("other", "waiting"))).toEqual(e("other", "waiting"));
    // A command watched from the page is replaced by the page's next one.
    expect(liveEnrollment(e("c1", "done"), e("c2", "waiting"))).toEqual(e("c2", "waiting"));
  });
});

describe("dialogEnrollment", () => {
  const e = (commandId: string, state: "sending" | "waiting" | "done") => ({ commandId, state });
  it("shows nothing while the device still has the enroll from before the press", () => {
    expect(dialogEnrollment(null, null)).toBeNull();
    expect(dialogEnrollment(e("old", "done"), "old")).toBeNull();
  });
  it("follows the device's newer enroll, whatever the start call returned", () => {
    // The stuck dialog: the device finished while the dialog waited for one exact id.
    expect(dialogEnrollment(e("new", "done"), "old")).toEqual(e("new", "done"));
    expect(dialogEnrollment(e("new", "waiting"), "old")).toEqual(e("new", "waiting"));
  });
  it("with no enroll before the press, follows the first one that appears", () => {
    expect(dialogEnrollment(e("first", "sending"), null)).toEqual(e("first", "sending"));
  });
});
