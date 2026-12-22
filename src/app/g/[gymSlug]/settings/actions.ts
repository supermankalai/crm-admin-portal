"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { deviceActiveSchema, deviceIdSchema, deviceSchema, linkPinSchema, unlinkPinSchema } from "@/lib/validation/biometric";
import { brandingSchema, gymProfileSchema, locationSchema, memberAppSettingsSchema, openingHoursSchema } from "@/lib/validation/settings";
import { onlinePaySwitchSchema, razorpayKeysSchema } from "@/lib/validation/online-pay";
import { gymAction, type ActionResult } from "@/server/actions/gym-action";
import { disconnectRazorpay, saveRazorpayKeys, setOnlinePayEnabled } from "@/server/services/online-pay/settings";
import { getRequestMeta } from "@/server/security/request-meta";
import { approveRemovals, linkPin, refreshDeviceUsers, saveDevice, setDeviceActive, unlinkPin } from "@/server/services/biometric/devices";
import { removeGymLogo, saveLocation, saveOpeningHours, setGymLogo, updateBranding, updateGymProfile, updateMemberAppSettings } from "@/server/services/settings";

// Settings affect every page of the gym (name, colour, time zone, currency), so refresh the layout.
const refresh = (slug: string) => revalidatePath(`/g/${slug}`, "layout");

export const updateGymProfileAction = gymAction({ permission: "settings.manage", schema: gymProfileSchema, write: true }, async (ctx, input) => {
  const r = await updateGymProfile(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  return r;
});

export const saveOpeningHoursAction = gymAction({ permission: "settings.manage", schema: openingHoursSchema, write: true }, async (ctx, input) => {
  await saveOpeningHours(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  return { saved: true };
});

export const saveLocationAction = gymAction({ permission: "settings.manage", schema: locationSchema, write: true }, async (ctx, input) => {
  const r = await saveLocation(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  return r;
});

export const updateBrandingAction = gymAction({ permission: "settings.manage", schema: brandingSchema, write: true }, async (ctx, input) => {
  await updateBranding(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  return { saved: true };
});

const logoSchema = z.object({ file: z.instanceof(File, { message: "Choose an image to upload" }) });

const uploadLogo = gymAction({ permission: "settings.manage", schema: logoSchema, write: true }, async (ctx, { file }) => {
  await setGymLogo(ctx, Buffer.from(await file.arrayBuffer()), await getRequestMeta());
  refresh(ctx.gym.slug);
  return { uploaded: true };
});

export async function uploadGymLogoAction(gymSlug: string, formData: FormData): Promise<ActionResult<{ uploaded: boolean }>> {
  return uploadLogo(gymSlug, { file: formData.get("file") });
}

export const removeGymLogoAction = gymAction({ permission: "settings.manage", schema: z.object({}), write: true }, async (ctx) => {
  await removeGymLogo(ctx, await getRequestMeta());
  refresh(ctx.gym.slug);
  return { removed: true };
});

export const updateMemberAppSettingsAction = gymAction({ permission: "settings.manage", schema: memberAppSettingsSchema, write: true }, async (ctx, input) => {
  const r = await updateMemberAppSettings(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  return r;
});

// ── Biometric devices (docs/BIOMETRIC_ATTENDANCE.md) ──

const refreshDevices = (slug: string) => revalidatePath(`/g/${slug}/settings`);

export const saveDeviceAction = gymAction({ permission: "settings.manage", schema: deviceSchema, write: true }, async (ctx, input) => {
  const r = await saveDevice(ctx, input, await getRequestMeta());
  refreshDevices(ctx.gym.slug);
  return r;
});

export const setDeviceActiveAction = gymAction({ permission: "settings.manage", schema: deviceActiveSchema, write: true }, async (ctx, input) => {
  const r = await setDeviceActive(ctx, input, await getRequestMeta());
  refreshDevices(ctx.gym.slug);
  return r;
});

export const approveRemovalsAction = gymAction({ permission: "settings.manage", schema: deviceIdSchema, write: true }, async (ctx, input) => {
  const r = await approveRemovals(ctx, input, await getRequestMeta());
  refreshDevices(ctx.gym.slug);
  return r;
});

export const refreshDeviceUsersAction = gymAction({ permission: "settings.manage", schema: deviceIdSchema, write: true }, async (ctx, input) => {
  const r = await refreshDeviceUsers(ctx, input);
  refreshDevices(ctx.gym.slug);
  return r;
});

export const linkPinAction = gymAction({ permission: "settings.manage", schema: linkPinSchema, write: true }, async (ctx, input) => {
  const r = await linkPin(ctx, input, await getRequestMeta());
  refreshDevices(ctx.gym.slug);
  return r;
});

export const unlinkPinAction = gymAction({ permission: "settings.manage", schema: unlinkPinSchema, write: true }, async (ctx, input) => {
  const r = await unlinkPin(ctx, input, await getRequestMeta());
  refreshDevices(ctx.gym.slug);
  return r;
});

// ── Online payments (owners): Razorpay keys and the "Members can pay online" switch ──

export const saveRazorpayKeysAction = gymAction({ permission: "payments.online.manage", schema: razorpayKeysSchema, write: true }, async (ctx, input) => {
  await saveRazorpayKeys(ctx, input, await getRequestMeta());
  revalidatePath(`/g/${ctx.gym.slug}/settings`);
  return { saved: true };
});

export const disconnectRazorpayAction = gymAction({ permission: "payments.online.manage", schema: z.object({}), write: true }, async (ctx) => {
  await disconnectRazorpay(ctx, await getRequestMeta());
  revalidatePath(`/g/${ctx.gym.slug}/settings`);
  return { disconnected: true };
});

export const setOnlinePayEnabledAction = gymAction({ permission: "payments.online.manage", schema: onlinePaySwitchSchema, write: true }, async (ctx, { enabled }) => {
  await setOnlinePayEnabled(ctx, enabled, await getRequestMeta());
  revalidatePath(`/g/${ctx.gym.slug}/settings`);
  return { enabled };
});
