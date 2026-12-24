import "server-only";
import { createId } from "@paralleldrive/cuid2";
import { formatMemberNumber } from "@/domain/member-search";
import { dedupeKey, deletionRequestText } from "@/domain/notifications";
import type { MemberInput } from "@/lib/validation/members";
import { recordMemberAudit } from "@/server/audit/tenant-audit";
import { encryptOptional, phoneBlindIndex } from "@/server/crypto";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { inAppChannel } from "@/server/notifications";
import type { RequestMeta } from "@/server/security/request-meta";
import { inMember, inMemberAction, type MemberContext } from "@/server/tenant/member";
import { randomUUID } from "node:crypto";
import type { Gender } from "@/domain/gender";
import { signedFilePath } from "@/server/mobile/files";
import { getStorage } from "@/server/storage";
import { assertMemberWritable } from "./fitness/common";
import { processPhoto } from "./fitness/progress";
import { isUniqueViolation, memberCrypto, type EmergencyContact } from "./members/shared";

/**
 * A member's own profile in the app: contact details, emergency contact, and asking the gym to
 * delete their account. Members can't update the Member table directly; contact changes go
 * through member_update_own_contact() (only those columns, only their own row) with values the
 * app server has already encrypted.
 */

type Contact = Pick<MemberInput, "email" | "phone" | "address" | "emergencyContact">;

const EMAIL_TAKEN = "Another member of this gym already uses this email address.";

export async function memberProfile(ctx: MemberContext) {
  const crypto = memberCrypto(ctx.gym.id, ctx.memberId);
  return inMember(ctx, async (tx) => {
    const m = await tx.member.findFirst({
      where: { id: ctx.memberId, deletedAt: null },
      select: { firstName: true, lastName: true, memberNumber: true, email: true, phoneEnc: true, addressEnc: true, emergencyContactEnc: true },
    });
    if (!m) throw new NotFoundError("Member not found.");
    const request = await tx.accountDeletionRequest.findFirst({ where: { memberId: ctx.memberId }, orderBy: { createdAt: "desc" }, select: { status: true, createdAt: true, resolutionNote: true } });
    return {
      name: `${m.firstName} ${m.lastName}`,
      memberNumber: formatMemberNumber(m.memberNumber),
      email: m.email,
      phone: crypto.dec("phone", m.phoneEnc),
      address: crypto.dec("address", m.addressEnc),
      emergencyContact: crypto.decEmergency(m.emergencyContactEnc),
      deletionRequest: request ? { status: request.status, requestedAt: request.createdAt.toISOString(), note: request.status === "REJECTED" ? request.resolutionNote : null } : null,
    };
  });
}

export async function updateMemberProfile(ctx: MemberContext, input: Contact, meta: RequestMeta) {
  assertMemberWritable(ctx);
  const before = await memberProfile(ctx);
  const crypto = memberCrypto(ctx.gym.id, ctx.memberId);
  const emergency: EmergencyContact | null = input.emergencyContact?.name ? input.emergencyContact : null;
  const changed = (
    [
      ["email", before.email, input.email],
      ["phone", before.phone, input.phone],
      ["address", before.address, input.address],
      ["emergencyContact", JSON.stringify(before.emergencyContact), JSON.stringify(emergency)],
    ] as const
  )
    .filter(([, a, b]) => (a ?? null) !== (b ?? null))
    .map(([field]) => field);
  if (!changed.length) return before;
  try {
    await inMemberAction(ctx, async (tx) => {
      await tx.$executeRaw`SELECT member_update_own_contact(
        ${input.email},
        ${crypto.enc("phone", input.phone)},
        ${phoneBlindIndex(ctx.gym.id, input.phone)},
        ${encryptOptional(input.address, { gymId: ctx.gym.id, model: "Member", field: "address", recordId: ctx.memberId })},
        ${crypto.encEmergency(emergency)}
      )`;
      // Field names only — never the old or new values.
      await recordMemberAudit(tx, ctx, { action: "member.self_update", entityType: "Member", entityId: ctx.memberId, changes: { fields: changed } }, meta);
    });
  } catch (error) {
    if (isUniqueViolation(error, "emailKey")) throw new ValidationError(EMAIL_TAKEN, { email: [EMAIL_TAKEN] });
    throw error;
  }
  return memberProfile(ctx);
}

/** File a deletion request; the gym's owners and managers are told in their inbox. */
export async function requestAccountDeletion(ctx: MemberContext, reason: string | null, meta: RequestMeta) {
  const id = createId();
  try {
    return await inMemberAction(ctx, async (tx) => {
      const row = await tx.accountDeletionRequest.create({
        data: {
          id,
          gymId: ctx.gym.id,
          memberId: ctx.memberId,
          userId: ctx.user.id,
          reasonEnc: encryptOptional(reason, { gymId: ctx.gym.id, model: "AccountDeletionRequest", field: "reason", recordId: id }),
        },
        select: { createdAt: true },
      });
      const managers = await tx.$queryRaw<{ gym_manager_user_ids: string }[]>`SELECT gym_manager_user_ids()`;
      await inAppChannel.send(
        tx,
        managers.map((m) => ({
          gymId: ctx.gym.id,
          recipientUserId: m.gym_manager_user_ids,
          type: "DELETION_REQUEST" as const,
          ...deletionRequestText(),
          entityType: "AccountDeletionRequest",
          entityId: id,
          dedupeKey: dedupeKey("DELETION_REQUEST", id, m.gym_manager_user_ids),
        }))
      );
      await recordMemberAudit(tx, ctx, { action: "account.deletion_requested", entityType: "AccountDeletionRequest", entityId: id }, meta);
      return { status: "REQUESTED" as const, requestedAt: row.createdAt.toISOString() };
    });
  } catch (error) {
    if (isUniqueViolation(error, "one_open")) throw new ConflictError("You've already asked for your account to be deleted. The gym will be in touch.");
    throw error;
  }
}

/**
 * Set the member's own profile photo (the Home member card; staff see the same photo on the web).
 * The picture is processed like a progress photo (rotated, resized, every bit of metadata dropped),
 * saved, then recorded by member_set_own_photo(), which only ever changes the current member. The
 * replaced photo's file is deleted; if the database step fails, the new file is.
 */
export async function uploadOwnPhoto(ctx: MemberContext, raw: Buffer, meta: RequestMeta) {
  assertMemberWritable(ctx);
  const photo = await processPhoto(raw);
  const key = `${ctx.gym.id}/member-photo/${randomUUID()}.jpg`;
  const storage = getStorage();
  await storage.put(key, photo.bytes);
  let result: { file_id: string; old_storage_key: string | null };
  try {
    result = await inMemberAction(ctx, async (tx) => {
      const [row] = await tx.$queryRaw<{ file_id: string; old_storage_key: string | null }[]>`
        SELECT * FROM member_set_own_photo(${key}, ${photo.mimeType}, ${photo.bytes.length}::integer, ${photo.sha256})`;
      await recordMemberAudit(tx, ctx, { action: "member.photo_update", entityType: "Member", entityId: ctx.memberId, changes: { fileId: row.file_id, bytes: photo.bytes.length } }, meta);
      return row;
    });
  } catch (error) {
    await storage.remove(key).catch(() => undefined); // don't leave orphaned files behind
    throw error;
  }
  if (result.old_storage_key) await storage.remove(result.old_storage_key).catch(() => undefined);
  return { photoUrl: signedFilePath(result.file_id, ctx.user.id, ctx.gym.id) };
}

/** Set or clear the member's own gender (it only picks the app's default picture). */
export async function setOwnGender(ctx: MemberContext, gender: Gender | null, meta: RequestMeta) {
  assertMemberWritable(ctx);
  await inMemberAction(ctx, async (tx) => {
    await tx.$executeRaw`SELECT member_set_own_gender(${gender})`;
    await recordMemberAudit(tx, ctx, { action: "member.gender_update", entityType: "Member", entityId: ctx.memberId, changes: { fields: ["gender"] } }, meta); // field name only, never the value
  });
  return { gender };
}
