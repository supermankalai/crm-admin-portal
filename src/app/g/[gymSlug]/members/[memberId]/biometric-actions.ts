"use server";

import { revalidatePath } from "next/cache";
import { doorAccessSchema, enrollSchema, enrollStatusSchema } from "@/lib/validation/biometric";
import { gymAction } from "@/server/actions/gym-action";
import { getRequestMeta } from "@/server/security/request-meta";
import { enrollmentStatus, setDoorAccess, startEnrollment } from "@/server/services/biometric/devices";

const refresh = (slug: string, memberId: string) => {
  revalidatePath(`/g/${slug}/members/${memberId}`);
  revalidatePath(`/g/${slug}/members`);
};

/** "Add fingerprint": the device opens its enroll screen for this member. */
export const startEnrollmentAction = gymAction({ permission: "checkin.perform", schema: enrollSchema, write: true }, async (ctx, input) => {
  const result = await startEnrollment(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug, input.memberId);
  return result;
});

/** Where an enrollment stands; the card asks every 2 seconds while it waits. */
export const enrollmentStatusAction = gymAction({ permission: "checkin.perform", schema: enrollStatusSchema, write: false }, (ctx, input) =>
  enrollmentStatus(ctx, input)
);

/** Automatic, always allow or block now, on every device. */
export const setDoorAccessAction = gymAction({ permission: "members.edit", schema: doorAccessSchema, write: true }, async (ctx, input) => {
  const result = await setDoorAccess(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug, input.memberId);
  return result;
});
