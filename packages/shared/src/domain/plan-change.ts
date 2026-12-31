import { addDays, diffDays, type DateString } from "./dates";
import { freezeDaysUsed, MembershipRuleError, membershipStateOn, type MembershipRecord } from "./membership";

/**
 * Changing a membership part-way through: upgrading to a dearer plan, or handing the days left
 * to someone else. Pure functions, no I/O. Errors are MembershipRuleError with text for staff.
 */

/** How the money paid for the old plan counts in an upgrade. */
export const UPGRADE_CREDITS = ["UNUSED_DAYS", "FROM_START", "FULL"] as const;
export type UpgradeCreditWay = (typeof UPGRADE_CREDITS)[number];
export const UPGRADE_CREDIT_LABELS: Record<UpgradeCreditWay, string> = {
  UNUSED_DAYS: "Credit unused days",
  FROM_START: "Start from the first day",
  FULL: "Full credit, start today",
};
/** Full credit gives the used days away, so only owners and managers may use it. */
export const UPGRADE_CREDIT_MANAGERS_ONLY: readonly UpgradeCreditWay[] = ["FULL"];

export type ChangePolicy = {
  /** The plan's current list price. Upgrades go only to plans that cost more than this. */
  priceMinor: number;
  classCredits: number | null;
  allowUpgrade: boolean;
  allowTransfer: boolean;
  transferFeeMinor: number;
  transferMinDaysLeft: number;
  maxTransfers: number;
  /** The upgrade ways staff may use on this plan. */
  upgradeCredits: readonly UpgradeCreditWay[];
};

export type UpgradeTarget = { id: string; priceMinor: number; type: string; isActive: boolean; durationDays: number; classCredits: number | null };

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
 * Upgrade to a dearer plan, one of three ways:
 * - UNUSED_DAYS: starts today; only the part not used yet is credited (upgradeCredit).
 * - FROM_START: replaces the old plan from its first day; all that was paid counts, and the days
 *   (or classes) already used are inside the new plan. Refused once frozen (its dates moved) or
 *   when the new plan would already be over.
 * - FULL: starts today and all that was paid counts, so the days used are free.
 * Starting today, the old membership ends yesterday; one that only started today, or one replaced
 * from its first day, was never kept, so it is cancelled instead (`oldUnused`).
 */
export function planUpgrade(m: ChangingMembership, target: UpgradeTarget, today: DateString, way: UpgradeCreditWay = "UNUSED_DAYS") {
  if (!m.plan.allowUpgrade) throw new MembershipRuleError("This plan doesn't allow upgrades. Turn them on in the plan's settings.");
  assertChangeable(m, today, "upgraded");
  if (target.type === "TRIAL") throw new MembershipRuleError("Pick a paid plan to upgrade to.");
  if (!target.isActive) throw new MembershipRuleError("That plan is not on sale.");
  if (target.priceMinor <= m.plan.priceMinor) {
    throw new MembershipRuleError("Pick a plan that costs more than the current one. A cheaper plan starts at renewal.");
  }
  if (!m.plan.upgradeCredits.includes(way)) {
    throw new MembershipRuleError(`This plan doesn't allow “${UPGRADE_CREDIT_LABELS[way]}”. Change it in the plan's settings.`);
  }
  const unused = upgradeCredit(m, today);
  const paidMinor = Math.min(m.priceMinor, target.priceMinor);
  if (way === "FROM_START") {
    if (m.freezes.length > 0 || m.freezeDaysCarried > 0) {
      throw new MembershipRuleError("This membership was frozen, so its dates moved. Use “Credit unused days” instead.");
    }
    const endDate = addDays(m.startDate, target.durationDays - 1);
    if (endDate < today) {
      throw new MembershipRuleError(`Counted from ${m.startDate}, the new plan would already have ended. Use “Credit unused days” instead.`);
    }
    const classesUsed = m.plan.classCredits && m.classCreditsRemaining !== null ? Math.max(m.plan.classCredits - m.classCreditsRemaining, 0) : 0;
    return {
      way,
      ...unused,
      creditMinor: paidMinor,
      oldEndDate: m.startDate,
      oldUnused: true,
      startDate: m.startDate,
      endDate,
      classCredits: target.classCredits === null ? null : Math.max(target.classCredits - classesUsed, 0),
    };
  }
  const oldUnused = m.startDate >= today;
  return {
    way,
    ...unused,
    creditMinor: way === "FULL" ? paidMinor : unused.creditMinor,
    oldEndDate: oldUnused ? m.startDate : addDays(today, -1),
    oldUnused,
    startDate: today,
    endDate: addDays(today, target.durationDays - 1),
    classCredits: target.classCredits,
  };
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
