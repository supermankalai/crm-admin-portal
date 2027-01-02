"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  cancelMembershipSchema,
  freezeSchema,
  memberIdSchema,
  memberListQuerySchema,
  memberImportSchema,
  memberNoteSchema,
  memberSchema,
  membershipIdSchema,
} from "@/lib/validation/members";
import { memberAppAccessSchema, memberAppInviteSchema } from "@/lib/validation/announcements";
import { gymAction, type ActionResult } from "@/server/actions/gym-action";
import { getRequestMeta } from "@/server/security/request-meta";
import { addMemberNote, createMember, setMemberPhoto, softDeleteMember, updateMember } from "@/server/services/members/commands";
import { browserList } from "@/server/services/members/browser";
import { importMembers, previewMemberImport } from "@/server/services/members/import";
import { cancelMembership, freezeMembership, unfreezeMembership } from "@/server/services/members/memberships";
import { approveFreezeRequest, declineFreezeRequest } from "@/server/services/members/freeze-requests";
import { declineFreezeSchema } from "@/lib/validation/guest-freeze";
import { createMemberAppInvite, setMemberAppAccess } from "@/server/services/member-app-invites";
import { extendMembershipSchema, transferMembershipSchema, upgradeMembershipSchema } from "@/lib/validation/payments";
import { transferMembership, upgradeMembership } from "@/server/services/members/plan-change";
import { extendMembership } from "@/server/services/members/extend";

const refresh = (slug: string, memberId?: string) => {
  revalidatePath(`/g/${slug}/members`);
  if (memberId) revalidatePath(`/g/${slug}/members/${memberId}`);
  revalidatePath(`/g/${slug}/dashboard`);
};

/** The members table: same search, filters and visibility as the page. */
export const listMembersAction = gymAction(
  { permission: "members.view", schema: memberListQuerySchema, write: false },
  async (ctx, input) => browserList(ctx, input)
);

export const createMemberAction = gymAction({ permission: "members.create", schema: memberSchema, write: true }, async (ctx, input) => {
  const result = await createMember(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug);
  return result;
});

/** Partial: front desk sends only contact fields; the service refuses anything else for them. */
const memberUpdatePayload = memberSchema.partial().extend({ memberId: z.string().min(1).max(64) });

export const updateMemberAction = gymAction({ permission: "members.editContact", schema: memberUpdatePayload, write: true }, async (ctx, input) => {
  const { memberId, ...fields } = input;
  const defined = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
  const result = await updateMember(ctx, memberId, defined, await getRequestMeta());
  refresh(ctx.gym.slug, memberId);
  return result;
});

export const deleteMemberAction = gymAction({ permission: "members.delete", schema: memberIdSchema, write: true }, async (ctx, { memberId }) => {
  await softDeleteMember(ctx, memberId, await getRequestMeta());
  refresh(ctx.gym.slug);
  return { deleted: true };
});

export const addNoteAction = gymAction({ permission: "members.notes", schema: memberNoteSchema, write: true }, async (ctx, { memberId, body }) => {
  const result = await addMemberNote(ctx, memberId, body, await getRequestMeta());
  refresh(ctx.gym.slug, memberId);
  return result;
});

export const freezeMembershipAction = gymAction({ permission: "members.edit", schema: freezeSchema.extend({ memberId: z.string().min(1).max(64) }), write: true }, async (ctx, input) => {
  const result = await freezeMembership(ctx, input.membershipId, input.days, await getRequestMeta());
  refresh(ctx.gym.slug, input.memberId);
  return result;
});

export const unfreezeMembershipAction = gymAction({ permission: "members.edit", schema: membershipIdSchema.extend({ memberId: z.string().min(1).max(64) }), write: true }, async (ctx, input) => {
  const result = await unfreezeMembership(ctx, input.membershipId, await getRequestMeta());
  refresh(ctx.gym.slug, input.memberId);
  return { newEndDate: result.newEndDate };
});

const freezeRequestRef = z.object({ requestId: z.string().min(1).max(64), memberId: z.string().min(1).max(64) });

/** Approve a member's freeze request: the same freeze staff make by hand, from the day they asked. */
export const approveFreezeRequestAction = gymAction({ permission: "members.edit", schema: freezeRequestRef, write: true }, async (ctx, input) => {
  const result = await approveFreezeRequest(ctx, input.requestId, await getRequestMeta());
  refresh(ctx.gym.slug, input.memberId);
  return result;
});

/** Decline a member's freeze request; the member sees the reason. */
export const declineFreezeRequestAction = gymAction({ permission: "members.edit", schema: freezeRequestRef.extend(declineFreezeSchema.shape), write: true }, async (ctx, input) => {
  await declineFreezeRequest(ctx, input.requestId, input.note, await getRequestMeta());
  refresh(ctx.gym.slug, input.memberId);
  return { declined: true };
});

export const cancelMembershipAction = gymAction({ permission: "members.edit", schema: cancelMembershipSchema.extend({ memberId: z.string().min(1).max(64) }), write: true }, async (ctx, input) => {
  const result = await cancelMembership(ctx, input.membershipId, input.reason, await getRequestMeta());
  refresh(ctx.gym.slug, input.memberId);
  return result;
});

export const upgradeMembershipAction = gymAction({ permission: "payments.record", schema: upgradeMembershipSchema, write: true }, async (ctx, input) => {
  const result = await upgradeMembership(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug, result.memberId);
  revalidatePath(`/g/${ctx.gym.slug}/payments`);
  return result;
});

export const extendMembershipAction = gymAction({ permission: "payments.record", schema: extendMembershipSchema, write: true }, async (ctx, input) => {
  const result = await extendMembership(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug, result.memberId);
  revalidatePath(`/g/${ctx.gym.slug}/payments`);
  return result;
});

export const transferMembershipAction = gymAction({ permission: "members.edit", schema: transferMembershipSchema, write: true }, async (ctx, input) => {
  const result = await transferMembership(ctx, input, await getRequestMeta());
  refresh(ctx.gym.slug, result.giverId);
  refresh(ctx.gym.slug, result.receiverId);
  revalidatePath(`/g/${ctx.gym.slug}/payments`);
  return result;
});

const photoSchema = z.object({
  memberId: z.string().min(1).max(64),
  file: z.instanceof(File, { message: "Choose an image to upload" }),
});

const uploadPhoto = gymAction({ permission: "members.editContact", schema: photoSchema, write: true }, async (ctx, { memberId, file }) => {
  await setMemberPhoto(ctx, memberId, Buffer.from(await file.arrayBuffer()), await getRequestMeta());
  refresh(ctx.gym.slug, memberId);
  return { uploaded: true };
});

export async function uploadMemberPhotoAction(gymSlug: string, formData: FormData): Promise<ActionResult<{ uploaded: boolean }>> {
  return uploadPhoto(gymSlug, { memberId: formData.get("memberId"), file: formData.get("file") });
}

// ── Bulk import (owners) ──

export const previewMemberImportAction = gymAction({ permission: "members.import", schema: memberImportSchema, write: true }, async (ctx, { rows }) => {
  return previewMemberImport(ctx, rows);
});

export const importMembersAction = gymAction({ permission: "members.import", schema: memberImportSchema, write: true }, async (ctx, { rows }) => {
  const result = await importMembers(ctx, rows, await getRequestMeta());
  refresh(ctx.gym.slug);
  return result;
});

// ── Member app ──

export const inviteToAppAction = gymAction({ permission: "members.editContact", schema: memberAppInviteSchema, write: true }, async (ctx, { memberId, channel }) => {
  const r = await createMemberAppInvite(ctx, memberId, channel, await getRequestMeta());
  refresh(ctx.gym.slug, memberId);
  return r;
});

export const setAppAccessAction = gymAction({ permission: "members.editContact", schema: memberAppAccessSchema, write: true }, async (ctx, { memberId, enabled }) => {
  const r = await setMemberAppAccess(ctx, memberId, enabled, await getRequestMeta());
  refresh(ctx.gym.slug, memberId);
  return r;
});
