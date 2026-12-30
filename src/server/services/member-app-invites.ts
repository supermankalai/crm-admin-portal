import "server-only";
import { createId } from "@paralleldrive/cuid2";
import { normalisePhone } from "@/domain/phone";
import { recordAudit } from "@/server/audit/tenant-audit";
import { encryptField, userPhoneBlindIndex } from "@/server/crypto";
import { getEmailProvider } from "@/server/email";
import { getEnv } from "@/server/env";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { inviteCodeHash, inviteLinkHash, newInviteCode, newOpaqueToken } from "@/server/mobile/crypto";
import { maskEmail } from "@/server/mobile/identifier";
import { assertFeature } from "@/server/plan/limits";
import type { RequestMeta } from "@/server/security/request-meta";
import { getSmsProvider, maskPhone } from "@/server/sms";
import { assertCan, assertWritable, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { memberCrypto } from "./members/shared";
import { cancelQueued, cannotMessage, queueMessage } from "./whatsapp/queue";

/**
 * Inviting a member to the member app. The invite is bound to the member's email or phone on
 * record; whoever redeems it gets an account for exactly that identity. Only a hash of the link
 * token / front-desk code is stored. A new invite replaces any pending one for the member.
 */

export const INVITE_LINK_DAYS = 7;
export const INVITE_CODE_MINUTES = 30;
/** WHATSAPP opens WhatsApp Web on the staff member's device; WHATSAPP_AUTO sends from the gym's connected number. */
export type InviteChannel = "EMAIL" | "SMS" | "WHATSAPP" | "WHATSAPP_AUTO" | "CODE";

/** Why Auto WhatsApp can't send this member's invite, in words for the App card (null: it can). */
function autoWhatsAppBlocker(reason: string | null, firstName: string): string | null {
  switch (reason) {
    case null:
      return null;
    case "not_connected":
      return "Connect the gym's WhatsApp first, in Grow → WhatsApp.";
    case "switched_off":
      return "Switch on the “App invite” message in Grow → WhatsApp first.";
    case "no_wording":
      return "Meta hasn't approved the “App invite” message yet. Use WhatsApp Web for now.";
    case "no_consent":
      return `${firstName} hasn't agreed to WhatsApp messages. Use WhatsApp Web instead.`;
    case "no_phone":
      return `Add a mobile number for ${firstName} first.`;
    case "trial_visitor":
      return "Trial visitors don't get automatic WhatsApp messages. Use WhatsApp Web instead.";
    default:
      return "Auto WhatsApp can't reach this member. Use WhatsApp Web instead.";
  }
}

export async function createMemberAppInvite(ctx: TenantContext, memberId: string, channel: InviteChannel, meta: RequestMeta) {
  assertCan(ctx, "members.editContact");
  assertWritable(ctx);
  assertFeature(ctx, "memberApp");
  if (!ctx.staffId) throw new ForbiddenError();
  const staffId = ctx.staffId;

  const prepared = await inTenant(ctx, async (tx) => {
    const member = await tx.member.findFirst({ where: { id: memberId, deletedAt: null }, select: { id: true, firstName: true, email: true, phoneEnc: true, appAccount: { select: { status: true } } } });
    if (!member) throw new NotFoundError("Member not found.");
    if (member.appAccount?.status === "ACTIVE") throw new ValidationError(`${member.firstName} already uses the app.`);

    const rawPhone = memberCrypto(ctx.gym.id, member.id).dec("phone", member.phoneEnc);
    const phone = rawPhone ? normalisePhone(rawPhone) : null;
    const email = member.email?.toLowerCase() ?? null;
    let bindTo: { email: string } | { phone: string };
    if (channel === "EMAIL") {
      if (!email) throw new ValidationError(`Add an email address for ${member.firstName} first, or send the invite on WhatsApp.`);
      bindTo = { email };
    } else if (channel === "SMS" || channel === "WHATSAPP" || channel === "WHATSAPP_AUTO") {
      if (!phone) throw new ValidationError(`Add a mobile number for ${member.firstName} first, or send the invite by email.`);
      bindTo = { phone };
    } else {
      if (!email && !phone) throw new ValidationError(`Add an email address or mobile number for ${member.firstName} first.`);
      bindTo = email ? { email } : { phone: phone! };
    }

    if (channel === "WHATSAPP_AUTO") {
      const blocker = autoWhatsAppBlocker(await cannotMessage(tx, ctx.gym.id, member.id, "APP_INVITE"), member.firstName);
      if (blocker) throw new ValidationError(blocker);
    }

    const inviteId = createId();
    const secret = channel === "CODE" ? newInviteCode() : newOpaqueToken();
    const tokenHash = channel === "CODE" ? inviteCodeHash(secret) : inviteLinkHash(secret);
    const expiresAt = new Date(Date.now() + (channel === "CODE" ? INVITE_CODE_MINUTES * 60_000 : INVITE_LINK_DAYS * 86_400_000));

    await tx.memberAppInvite.updateMany({ where: { memberId: member.id, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.memberAppInvite.create({
      data: {
        id: inviteId,
        gymId: ctx.gym.id,
        memberId: member.id,
        channel: channel === "WHATSAPP_AUTO" ? "WHATSAPP" : channel,
        tokenHash,
        email: "email" in bindTo ? bindTo.email : null,
        phoneEnc: "phone" in bindTo ? encryptField(bindTo.phone, { gymId: ctx.gym.id, model: "MemberAppInvite", field: "phone", recordId: inviteId }) : null,
        phoneBlindIndex: "phone" in bindTo ? userPhoneBlindIndex(bindTo.phone) : null,
        expiresAt,
        createdById: staffId,
      },
      select: { id: true },
    });
    // The new invite revokes the old ones, so an old invite's WhatsApp still waiting would carry a dead link.
    await cancelQueued(tx, ctx.gym.id, { memberId: member.id, kinds: ["APP_INVITE"] }, "replaced");
    if (channel === "WHATSAPP_AUTO") {
      const link = `${getEnv().APP_URL}/app/invite/${secret}`;
      const queued = await queueMessage(tx, ctx.gym.id, { memberId: member.id, kind: "APP_INVITE", dedupeKey: `app_invite:${inviteId}`, values: { link } });
      if (queued !== "queued") throw new ValidationError("Auto WhatsApp can't reach this member. Use WhatsApp Web instead.");
    }
    await recordAudit(tx, ctx, { action: "member.app_invite", entityType: "Member", entityId: member.id, changes: { channel, inviteId, expiresAt: expiresAt.toISOString() } }, meta);
    return { inviteId, secret, expiresAt, firstName: member.firstName, bindTo };
  });

  const link = `${getEnv().APP_URL}/app/invite/${prepared.secret}`;
  let sentTo: string | null = null;
  let whatsappUrl: string | null = null;
  if (channel === "EMAIL" && "email" in prepared.bindTo) {
    await getEmailProvider().send({
      to: prepared.bindTo.email,
      subject: `${ctx.gym.name} invited you to the member app`,
      text: `Hi ${prepared.firstName},\n\n${ctx.gym.name} has invited you to the GymPilot member app: your membership card, class bookings and workouts in one place.\n\nOpen this link on your phone to set up your account (valid for ${INVITE_LINK_DAYS} days):\n${link}\n\nIf you weren't expecting this, you can ignore this email.`,
    });
    sentTo = maskEmail(prepared.bindTo.email);
  } else if (channel === "SMS" && "phone" in prepared.bindTo) {
    await getSmsProvider().send({ to: prepared.bindTo.phone, text: `${ctx.gym.name} invited you to the GymPilot member app. Set up your account (valid ${INVITE_LINK_DAYS} days): ${link}` });
    sentTo = maskPhone(prepared.bindTo.phone);
  } else if (channel === "WHATSAPP" && "phone" in prepared.bindTo) {
    // Nothing is sent from here: WhatsApp opens on the staff member's device with this typed in.
    const text = `Hi ${prepared.firstName}, ${ctx.gym.name} has invited you to the GymPilot member app: your membership card, class bookings and workouts in one place.\n\nSet up your account here (valid for ${INVITE_LINK_DAYS} days):\n${link}`;
    whatsappUrl = `https://wa.me/${prepared.bindTo.phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
    sentTo = maskPhone(prepared.bindTo.phone);
  } else if (channel === "WHATSAPP_AUTO" && "phone" in prepared.bindTo) {
    // Queued above; the WhatsApp job sends it from the gym's number within minutes (not at night).
    sentTo = maskPhone(prepared.bindTo.phone);
  }

  return {
    inviteId: prepared.inviteId,
    channel,
    expiresAt: prepared.expiresAt.toISOString(),
    // The front-desk code is shown once to the staff member and never stored in clear.
    code: channel === "CODE" ? prepared.secret : null,
    sentTo,
    whatsappUrl,
  };
}

/** The member's app status for the web profile: account (if any) and any pending invite. */
export async function memberAppStatus(ctx: TenantContext, memberId: string) {
  return inTenant(ctx, async (tx) => {
    const [account, invite] = await Promise.all([
      tx.memberAccount.findFirst({ where: { memberId }, select: { status: true, lastLoginAt: true, createdAt: true } }),
      tx.memberAppInvite.findFirst({ where: { memberId, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" }, select: { channel: true, expiresAt: true } }),
    ]);
    const member = await tx.member.findFirst({ where: { id: memberId, deletedAt: null }, select: { firstName: true } });
    const autoWhatsApp = member ? autoWhatsAppBlocker(await cannotMessage(tx, ctx.gym.id, memberId, "APP_INVITE"), member.firstName) : null;
    return { account, invite, autoWhatsApp };
  });
}

/**
 * Turn a member's app access off (lost phone, left the gym) or back on. Off takes effect on their
 * next request: the server re-checks the account every time.
 */
export async function setMemberAppAccess(ctx: TenantContext, memberId: string, enabled: boolean, meta: RequestMeta) {
  assertCan(ctx, "members.editContact");
  assertWritable(ctx);
  return inTenant(ctx, async (tx) => {
    const account = await tx.memberAccount.findFirst({ where: { memberId, member: { deletedAt: null } }, select: { id: true, status: true } });
    if (!account) throw new NotFoundError("This member hasn't set up the app.");
    const status = enabled ? "ACTIVE" : "DISABLED";
    if (account.status !== status) {
      await tx.memberAccount.update({ where: { id: account.id }, data: { status }, select: { id: true } });
      await recordAudit(tx, ctx, { action: enabled ? "member.app_enabled" : "member.app_disabled", entityType: "Member", entityId: memberId }, meta);
    }
    return { status };
  });
}
