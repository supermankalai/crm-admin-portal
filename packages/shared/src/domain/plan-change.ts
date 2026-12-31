import { addDays, diffDays, type DateString } from "./dates";
import { freezeDaysUsed, MembershipRuleError, membershipStateOn, type MembershipRecord } from "./membership";

/**
 * Changing a membership part-way through: upgrading to a dearer plan, or handing the days left
 * to someone else. Pure functions, no I/O. Errors are MembershipRuleError with text for staff.
 */

export type ChangePolicy = {
  /** The plan's current list price. Upgrades go only to plans that cost more than this. */
  priceMinor: number;
  classCredits: number | null;
  allowUpgrade: boolean;
  allowTransfer: boolean;
  transferFeeMinor: number;
  transferMinDaysLeft: number;
  maxTransfers: number;
};

export type ChangingMembership = MembershipRecord & {
  /** What was paid for this membership before tax, after any discount (0 when given free). */
  priceMinor: number;
  classCreditsRemaining: number | null;
  /** Freeze days used before it was transferred to this member. */
  freezeDaysCarried: number;
  /** How many times these days have already been handed to someone else. */
  transferCount: number;
  plan: ChangePolicy;
};

/** Checks shared by upgrades and transfers: only a membership in use today, not frozen or being cancelled. */
function assertChangeable(m: ChangingMembership, today: DateString, what: "upgraded" | "transferred") {
  const state = membershipStateOn(m, today);
  if (state === "frozen") throw new MembershipRuleError(`Unfreeze the membership before it can be ${what}.`);
  if (state === "upcoming") throw new MembershipRuleError(`This membership hasn't started yet. Cancel it and sell the plan you want instead.`);
  if (state !== "active") throw new MembershipRuleError(`Only a current membership can be ${what}.`);
  if (m.cancelledAt) throw new MembershipRuleError(`This membership is being cancelled, so it can't be ${what}.`);
}

/**
 * Credit for the part not used yet. Day-based plans: what was paid ÷ the days paid for × the days
 * left, today included. Freeze days pushed the end date out for free, so they are not paid days.
 * Class packs: by classes left. Rounded down to the paisa, never more than was paid.
 */
export function upgradeCredit(m: ChangingMembership, today: DateString) {
  const daysLeft = Math.max(diffDays(today, m.endDate) + 1, 0);
  if (m.plan.classCredits && m.classCreditsRemaining !== null) {
    const left = Math.min(Math.max(m.classCreditsRemaining, 0), m.plan.classCredits);
    return { creditMinor: Math.floor((m.priceMinor * left) / m.plan.classCredits), daysLeft, basis: "classes" as const };
  }
  // Only this membership's own freezes moved its end date (carried days were used before a transfer).
  const paidDays = diffDays(m.startDate, m.endDate) + 1 - freezeDaysUsed({ freezes: m.freezes });
  const creditMinor = paidDays > 0 ? Math.min(Math.floor((m.priceMinor * daysLeft) / paidDays), m.priceMinor) : 0;
  return { creditMinor, daysLeft, basis: "days" as const };
}

/**
 * Upgrade: the new plan starts today for its full length and the unused part of the old one is
 * credited. The old membership ends yesterday; one that only started today was never used, so it
 * is cancelled instead (`oldUnused`, its end date stays on its start day).
 */
export function planUpgrade(m: ChangingMembership, target: { id: string; priceMinor: number; type: string; isActive: boolean }, today: DateString) {
  if (!m.plan.allowUpgrade) throw new MembershipRuleError("This plan doesn't allow upgrades. Turn them on in the plan's settings.");
  assertChangeable(m, today, "upgraded");
  if (target.type === "TRIAL") throw new MembershipRuleError("Pick a paid plan to upgrade to.");
  if (!target.isActive) throw new MembershipRuleError("That plan is not on sale.");
  if (target.priceMinor <= m.plan.priceMinor) {
    throw new MembershipRuleError("Pick a plan that costs more than the current one. A cheaper plan starts at renewal.");
  }
  const oldUnused = m.startDate >= today;
  return { ...upgradeCredit(m, today), oldEndDate: oldUnused ? m.startDate : addDays(today, -1), oldUnused };
}

/**
 * Transfer: the days left go to another person, starting today and ending on the same day. Freeze
 * days already used go with them (the allowance is per membership, not per person).
 */
export function planTransfer(m: ChangingMembership, today: DateString) {
  if (!m.plan.allowTransfer) throw new MembershipRuleError("This plan doesn't allow transfers. Turn them on in the plan's settings.");
  assertChangeable(m, today, "transferred");
  if (m.transferCount >= m.plan.maxTransfers) {
    throw new MembershipRuleError(
      m.plan.maxTransfers === 0 ? "This plan doesn't allow transfers." : "This membership has already been transferred the most times its plan allows."
    );
  }
  const daysLeft = diffDays(today, m.endDate) + 1;
  if (daysLeft < m.plan.transferMinDaysLeft) {
    throw new MembershipRuleError(`Only ${daysLeft} day${daysLeft === 1 ? "" : "s"} left. This plan needs at least ${m.plan.transferMinDaysLeft} days left to transfer.`);
  }
  const giverUnused = m.startDate >= today;
  return {
    daysLeft,
    giverEndDate: giverUnused ? m.startDate : addDays(today, -1),
    giverUnused,
    receiverStart: today,
    receiverEnd: m.endDate,
    feeMinor: m.plan.transferFeeMinor,
    freezeDaysUsed: freezeDaysUsed(m),
    classCredits: m.classCreditsRemaining,
    transferCount: m.transferCount + 1,
  };
}
