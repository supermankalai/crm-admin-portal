import type { DateString } from "./dates";
import { membershipStateOn, type MembershipRecord } from "./membership";

/**
 * GymPilot Studio: a shared library of exercise clips. Members whose current or upcoming
 * membership is on a plan the gym ticked "Includes Studio" play every clip; everyone else plays
 * one free clip per group. Pure functions, no I/O.
 */

export const STUDIO_SETS = ["MEN", "WOMEN"] as const;
export type StudioSet = (typeof STUDIO_SETS)[number];
export const STUDIO_SET_LABELS: Record<StudioSet, string> = { MEN: "Men", WOMEN: "Women" };

export const STUDIO_GROUPS = ["CHEST", "BACK", "SHOULDERS", "BICEPS", "TRICEPS", "FOREARMS", "ABS", "HIPS", "CALVES", "TRAPEZIUS", "CARDIO", "MIX"] as const;
export type StudioGroup = (typeof STUDIO_GROUPS)[number];
export const STUDIO_GROUP_LABELS: Record<StudioGroup, string> = {
  CHEST: "Chest",
  BACK: "Back",
  SHOULDERS: "Shoulders",
  BICEPS: "Biceps",
  TRICEPS: "Triceps",
  FOREARMS: "Forearms",
  ABS: "Abs",
  HIPS: "Hips",
  CALVES: "Calves",
  TRAPEZIUS: "Trapezius",
  CARDIO: "Cardio",
  MIX: "Mix",
};

export const STUDIO_LIMITS = { linkTtlSeconds: 300, defaultTickMinDays: 180, topClips: 5, videoHeight: 720 } as const;

const SET_FOLDERS: Record<string, StudioSet> = { men: "MEN", girl: "WOMEN", women: "WOMEN" };

export function setFromFolder(name: string): StudioSet | null {
  return SET_FOLDERS[name.trim().toLowerCase()] ?? null;
}

export function groupFromFolder(name: string): StudioGroup | null {
  const key = name.trim().toUpperCase();
  return (STUDIO_GROUPS as readonly string[]).includes(key) ? (key as StudioGroup) : null;
}

export type StudioMembership = MembershipRecord & { includesStudio: boolean; planName: string };

/** Unlocked by any running or upcoming membership on a ticked plan; "until" is the latest end. */
export function studioAccess(memberships: StudioMembership[], today: DateString): { unlocked: boolean; until: DateString | null; planName: string | null } {
  const unlocking = memberships.filter((m) => m.includesStudio && ["active", "upcoming"].includes(membershipStateOn(m, today)));
  if (!unlocking.length) return { unlocked: false, until: null, planName: null };
  const latest = unlocking.reduce((a, b) => (b.endDate > a.endDate ? b : a));
  return { unlocked: true, until: latest.endDate, planName: latest.planName };
}
