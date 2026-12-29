import { describe, expect, it } from "vitest";
import { planFreeze, planFreezeFrom, type MembershipRecord } from "@/domain/membership";
import { freezeApprovedText, freezeDeclinedText, freezeRequestText, preferenceFor, pushText, RECIPIENT_ROLES, referralRewardText } from "@/domain/notifications";
import { parseReferralCode, referralCode } from "@/domain/referral";
import { declineFreezeSchema, freezeRequestSchema, guestPassSchema, guestPassSettingsSchema } from "@/lib/validation/guest-freeze";

const TODAY = "2026-10-02";
const m = (over: Partial<MembershipRecord> = {}): MembershipRecord => ({
  id: "m1",
  status: "ACTIVE",
  startDate: "2026-09-15",
  endDate: "2026-12-14",
  cancelledAt: null,
  freezes: [],
  ...over,
});
const policy = { allowFreeze: true, maxFreezeDays: 30 };

describe("freezing from a chosen day", () => {
  it("starts on the chosen day and moves the end date out by the same days", () => {
    expect(planFreezeFrom(m(), policy, TODAY, "2026-10-05", 15)).toEqual({ freezeStart: "2026-10-05", freezeEnd: "2026-10-19", newEndDate: "2026-12-29", overLimit: false });
  });

  it("keeps planFreeze (from today) exactly as before", () => {
    expect(planFreeze(m(), policy, TODAY, 7)).toEqual({ freezeStart: TODAY, freezeEnd: "2026-10-08", newEndDate: "2026-12-21" });
  });

  it("refuses more than the days left unless staff allow it, and says so", () => {
    const used = m({ freezes: [{ startDate: "2026-09-16", endDate: "2026-09-25" }] }); // 10 used, 20 left
    expect(() => planFreezeFrom(used, policy, TODAY, TODAY, 21)).toThrow("Only 20 freeze days left on this membership.");
    expect(planFreezeFrom(used, policy, TODAY, TODAY, 21, { allowOverLimit: true }).overLimit).toBe(true);
  });

  it.each([
    ["in the past", "2026-10-01", 5, /can't start in the past/],
    ["more than 30 days ahead", "2026-11-02", 5, /within the next 30 days/],
    ["for no days", TODAY, 0, /at least one day/],
    ["for more than 90 days", TODAY, 91, /at most 90 days/],
  ])("refuses a start %s", (_label, start, days, error) => {
    expect(() => planFreezeFrom(m(), policy, TODAY, start, days, { allowOverLimit: true })).toThrow(error);
  });

  it("refuses a start after the membership ends", () => {
    expect(() => planFreezeFrom(m({ endDate: "2026-10-10" }), policy, TODAY, "2026-10-11", 3)).toThrow(/before your membership ends/);
  });

  it("refuses a freeze that overlaps another one", () => {
    const later = m({ freezes: [{ startDate: "2026-10-10", endDate: "2026-10-12" }] });
    expect(() => planFreezeFrom(later, policy, TODAY, "2026-10-05", 6)).toThrow(/overlaps a freeze/);
    expect(planFreezeFrom(later, policy, TODAY, "2026-10-05", 5).freezeEnd).toBe("2026-10-09");
  });

  it("allows a request for after the current freeze ends", () => {
    const frozen = m({ freezes: [{ startDate: "2026-09-30", endDate: "2026-10-04" }] });
    expect(planFreezeFrom(frozen, policy, TODAY, "2026-10-05", 3).freezeStart).toBe("2026-10-05");
  });

  it.each([
    ["the plan does not allow it", m(), { allowFreeze: false, maxFreezeDays: 0 }, /does not allow freezing/],
    ["it is being cancelled", m({ cancelledAt: new Date() }), policy, /being cancelled/],
    ["it is cancelled", m({ status: "CANCELLED" }), policy, /Only an active membership/],
    ["it has not started", m({ startDate: "2026-10-20" }), policy, /Only an active membership/],
  ])("refuses when %s", (_label, membership, p, error) => {
    expect(() => planFreezeFrom(membership, p, TODAY, TODAY, 3)).toThrow(error);
  });
});

describe("referral codes", () => {
  it("is the first name's letters, upper case, up to 6, then the member number", () => {
    expect(referralCode("Priya", 42)).toBe("PRIYA42");
    expect(referralCode("Sree-Lakshmi", 7)).toBe("SREELA7");
    expect(referralCode("  ", 9)).toBe("GYM9");
  });

  it("reads a code back, in any case and with spaces around it", () => {
    expect(parseReferralCode(" priya42 ")).toEqual({ name: "PRIYA", memberNumber: 42 });
    expect(parseReferralCode("GYM9")).toEqual({ name: "GYM", memberNumber: 9 });
  });

  it.each(["", "PRIYA", "42", "PRIYA-42", "ABCDEFG1", `P${"9".repeat(10)}`])("ignores %j", (code) => {
    expect(parseReferralCode(code)).toBeNull();
  });
});

describe("guest pass and freeze forms", () => {
  it("needs a name, a valid phone, a day and the friend's agreement", () => {
    expect(guestPassSchema.safeParse({ name: "Rahul K", phone: "98765 43210", visitDate: "2026-12-31", agreed: true }).success).toBe(true);
    expect(guestPassSchema.safeParse({ name: "R", phone: "98765 43210", visitDate: "2026-12-31", agreed: true }).success).toBe(false);
    expect(guestPassSchema.safeParse({ name: "Rahul K", phone: "123", visitDate: "2026-12-31", agreed: true }).success).toBe(false);
    expect(guestPassSchema.safeParse({ name: "Rahul K", phone: "98765 43210", visitDate: "2026-12-31", agreed: false }).success).toBe(false);
  });

  it("takes a start day, days, a reason and an optional note", () => {
    const ok = freezeRequestSchema.parse({ startDate: "2027-01-04", days: 15, reason: "TRAVEL", note: "  Going home  " });
    expect(ok).toEqual({ startDate: "2027-01-04", days: 15, reason: "TRAVEL", note: "Going home" });
    expect(freezeRequestSchema.parse({ startDate: "2027-01-04", days: 7, reason: "OTHER", note: "" }).note).toBeNull();
    expect(freezeRequestSchema.safeParse({ startDate: "2027-01-04", days: 7, reason: "BORED" }).success).toBe(false);
  });

  it("needs a reason to decline", () => {
    expect(declineFreezeSchema.safeParse({ note: " " }).success).toBe(false);
    expect(declineFreezeSchema.parse({ note: "Call the desk" }).note).toBe("Call the desk");
  });

  it("limits the gym's settings", () => {
    expect(guestPassSettingsSchema.parse({ guestPassEnabled: true, guestPassesPerMonth: 1, referralRewardDays: 15 })).toBeTruthy();
    expect(guestPassSettingsSchema.safeParse({ guestPassEnabled: true, guestPassesPerMonth: 0, referralRewardDays: 15 }).success).toBe(false);
    expect(guestPassSettingsSchema.safeParse({ guestPassEnabled: true, guestPassesPerMonth: 11, referralRewardDays: 15 }).success).toBe(false);
    expect(guestPassSettingsSchema.safeParse({ guestPassEnabled: true, guestPassesPerMonth: 1, referralRewardDays: 91 }).success).toBe(false);
    expect(guestPassSettingsSchema.parse({ guestPassEnabled: false, guestPassesPerMonth: 2, referralRewardDays: 0 }).referralRewardDays).toBe(0);
  });
});

describe("freeze and referral alerts", () => {
  it("sends freeze requests to owners and managers", () => {
    expect(RECIPIENT_ROLES.FREEZE_REQUEST).toEqual(["OWNER", "MANAGER"]);
  });

  it("words each alert", () => {
    expect(freezeRequestText("Priya Raman", 15, "Mon 4 Jan")).toEqual({ title: "Freeze request", body: "Priya Raman asked to freeze for 15 days from Mon 4 Jan." });
    expect(freezeApprovedText("4 Jan", "18 Jan", "5 Feb 2027")).toEqual({ title: "Freeze approved", body: "Your plan is frozen 4 Jan to 18 Jan. It now ends on 5 Feb 2027." });
    expect(freezeDeclinedText("Call the desk")).toEqual({ title: "Freeze not approved", body: "\"Call the desk\" Your plan stays active." });
    expect(referralRewardText("Rahul", 15)).toEqual({ title: "Your friend joined", body: "Rahul joined. 15 days were added to your plan." });
  });

  it("keeps lock screens generic and lets members switch these with Membership", () => {
    expect(pushText("FREEZE_APPROVED", "member", "Iron Temple").body).not.toMatch(/Jan|Feb/);
    expect(pushText("REFERRAL_REWARD", "member", "Iron Temple").body).not.toMatch(/Rahul/);
    expect(pushText("FREEZE_REQUEST", "staff", "Iron Temple").body).not.toMatch(/Priya/);
    expect(preferenceFor("FREEZE_DECLINED", "member")).toBe("membership");
    expect(preferenceFor("FREEZE_REQUEST", "staff")).toBe("staffAlerts");
  });
});
