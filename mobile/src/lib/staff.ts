import type { Permission } from "@fitcrm/shared/domain/permissions";
import type { MemberStatus, StaffClass } from "./staff-queries";

/** Display rules for the staff screens, kept out of the components so they can be tested. */

export const MEMBER_STATUS: Record<MemberStatus, { label: string; tone: "green" | "sky" | "red" | "zinc" }> = {
  active: { label: "Active", tone: "green" },
  frozen: { label: "Frozen", tone: "sky" },
  expired: { label: "Expired", tone: "red" },
  none: { label: "No membership", tone: "zinc" },
};

export function bookingText(c: Pick<StaffClass, "booked" | "capacity" | "waitlisted">) {
  return `${c.booked}/${c.capacity} booked${c.waitlisted ? ` · ${c.waitlisted} waiting` : ""}`;
}

export function can(permissions: readonly string[] | undefined, permission: Permission) {
  return !!permissions?.includes(permission);
}

/** Major-unit text for an amount in minor units ("1180.5"), for prefilling payment fields. */
export function minorToInput(minor: number) {
  const major = minor / 100;
  return Number.isInteger(major) ? String(major) : major.toFixed(2);
}
