import "server-only";
import { hideInviteLink, renderBody, WA_DEFAULT_BODY, WA_KIND_LABEL, waMessageReason, type WaKind } from "@/domain/whatsapp";
import { logger } from "@/server/logger";
import { assertCan, hasPermission, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { assertMemberVisible } from "../members/shared";
import { whatsappStatus } from "./connect";
import { messageCrypto } from "./shared";
import { templateList } from "./templates";

/** What the WhatsApp tab and the member page show (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md, "Screens"). */

export type MemberMessage = { id: string; kind: WaKind; label: string; body: string; status: string; statusReason: string | null; reason: string | null; createdAt: Date; sentAt: Date | null };

/** A member's last 20 automatic messages: the wording they were sent, or the current wording while waiting. */
export async function memberMessages(ctx: TenantContext, memberId: string): Promise<MemberMessage[]> {
  assertCan(ctx, "members.view");
  return inTenant(ctx, async (tx) => {
    await assertMemberVisible(tx, ctx, memberId);
    const [rows, templates] = await Promise.all([
      tx.whatsAppMessage.findMany({ where: { memberId }, orderBy: { createdAt: "desc" }, take: 20 }),
      tx.whatsAppTemplate.findMany({ where: { gymId: ctx.gym.id }, select: { kind: true, liveBody: true } }),
    ]);
    const live = new Map(templates.map((t) => [t.kind, t.liveBody]));
    return rows.map((m) => {
      const c = messageCrypto(ctx.gym.id, m.id);
      let body = "";
      try {
        body = c.decBody(m.bodyEnc) ?? renderBody(live.get(m.kind) ?? WA_DEFAULT_BODY[m.kind], hideInviteLink(c.decParams(m.paramsEnc)));
      } catch {
        // An unreadable row (e.g. a key change) still shows its kind and status.
        logger.warn("whatsapp message unreadable", { messageId: m.id });
      }
      return { id: m.id, kind: m.kind, label: WA_KIND_LABEL[m.kind], body, status: m.status, statusReason: m.statusReason, reason: waMessageReason(m.status, m.statusReason, m.errorCode), createdAt: m.createdAt, sentAt: m.sentAt };
    });
  });
}

/** Everything the WhatsApp tab needs, in one call. */
export async function whatsappTab(ctx: TenantContext) {
  const [status, templates] = await Promise.all([whatsappStatus(ctx), templateList(ctx)]);
  return { status, templates, canManage: hasPermission(ctx, "marketing.manage") && ctx.access.writable && !ctx.supportSessionId };
}

/** The member page's WhatsApp card: agreement and recent messages (only when the plan has marketing). */
export async function memberWhatsApp(ctx: TenantContext, memberId: string) {
  if (!ctx.plan?.features.marketing) return null;
  const messages = await memberMessages(ctx, memberId);
  const consent = await inTenant(ctx, (tx) =>
    tx.member.findFirstOrThrow({ where: { id: memberId }, select: { whatsappOptIn: true, whatsappOptInAt: true, whatsappOptInSource: true, whatsappOptOutAt: true, whatsappOptOutSource: true } })
  );
  return { consent, messages };
}
