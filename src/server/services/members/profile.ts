import "server-only";
import { toDateString } from "@/domain/dates";
import { freezeDaysUsed, membershipStateOn, memberStatusOn } from "@/domain/membership";
import { tryDecrypt } from "@/server/crypto";
import { NotFoundError } from "@/server/errors";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { memberCrypto, todayFor, visibilityWhere } from "./shared";

/**
 * Everything on the member profile, decrypted for display. Sections the role may not see
 * (payments for trainers; health notes for front desk) are not even queried.
 */
export async function getMemberProfile(ctx: TenantContext, memberId: string) {
  assertCan(ctx, "members.view");
  const today = todayFor(ctx);
  const canSeePayments = ctx.permissions.has("payments.view");
  const canSeeHealth = ctx.permissions.has("members.edit") || ctx.permissions.has("members.notes");
  const canSeeNotes = ctx.permissions.has("members.notes") || ctx.permissions.has("members.edit");

  return inTenant(ctx, async (tx) => {
    const member = await tx.member.findFirst({ where: { id: memberId, ...visibilityWhere(ctx) } });
    if (!member) throw new NotFoundError("Member not found.");

    const memberships = await tx.membership.findMany({
      where: { memberId },
      orderBy: { startDate: "desc" },
      include: {
        plan: { select: { id: true, priceMinor: true, isActive: true, name: true, type: true, allowFreeze: true, maxFreezeDays: true, cancellationNoticeDays: true, cancellationFeeMinor: true, classCredits: true, allowUpgrade: true, allowTransfer: true } },
        freezes: { orderBy: { startDate: "asc" }, select: { id: true, startDate: true, endDate: true, reason: true } },
        changedFrom: { select: { memberId: true, endReason: true, plan: { select: { name: true } }, member: { select: { id: true, firstName: true, lastName: true } } } },
        changedTo: { select: { memberId: true, plan: { select: { name: true } }, member: { select: { id: true, firstName: true, lastName: true } } } },
      },
    });
    const checkIns = await tx.checkIn.findMany({
      where: { memberId },
      orderBy: { checkedInAt: "desc" },
      take: 30,
      select: { id: true, checkedInAt: true, result: true, method: true, location: { select: { name: true } } },
    });
    const visits30d = await tx.checkIn.count({ where: { memberId, result: "ALLOWED", checkedInAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } });
    const visitsTotal = await tx.checkIn.count({ where: { memberId, result: "ALLOWED" } });
    const trainers = await tx.trainerClient.findMany({ where: { memberId }, select: { trainer: { select: { id: true, user: { select: { name: true } } } } } });
    const notes = canSeeNotes
      ? await tx.memberNote.findMany({
          where: { memberId },
          orderBy: { createdAt: "desc" },
          take: 50,
          select: { id: true, bodyEnc: true, createdAt: true, author: { select: { role: true, user: { select: { name: true } } } } },
        })
      : [];
    const payments = canSeePayments
      ? await tx.payment.findMany({
          where: { memberId, deletedAt: null },
          orderBy: { receivedAt: "desc" },
          take: 50,
          select: { id: true, amountMinor: true, currency: true, method: true, status: true, receivedAt: true, reference: true, invoice: { select: { number: true } }, refunds: { select: { amountMinor: true } } },
        })
      : [];
    const openInvoices = canSeePayments
      ? await tx.invoice.findMany({
          where: { memberId, status: "OPEN", deletedAt: null },
          orderBy: { dueDate: "asc" },
          select: { id: true, number: true, totalMinor: true, amountPaidMinor: true, dueDate: true, currency: true },
        })
      : [];

    const crypto = memberCrypto(ctx.gym.id, member.id);
    const membershipRecords = memberships.map((s) => ({
      ...s,
      startDate: toDateString(s.startDate),
      endDate: toDateString(s.endDate),
      freezes: s.freezes.map((f) => ({ ...f, startDate: toDateString(f.startDate), endDate: toDateString(f.endDate) })),
    }));

    return {
      today,
      member: {
        id: member.id,
        memberNumber: member.memberNumber,
        firstName: member.firstName,
        lastName: member.lastName,
        email: member.email,
        phone: crypto.dec("phone", member.phoneEnc),
        address: crypto.dec("address", member.addressEnc),
        dateOfBirth: crypto.dec("dateOfBirth", member.dateOfBirthEnc),
        emergencyContact: crypto.decEmergency(member.emergencyContactEnc),
        healthNotes: canSeeHealth ? crypto.dec("healthNotes", member.healthNotesEnc) : null,
        hasHealthNotes: !!member.healthNotesEnc,
        photoFileId: member.photoFileId,
        gender: member.gender,
        prospect: member.prospect,
        joinedAt: member.joinedAt,
      },
      status: memberStatusOn(membershipRecords, today),
      memberships: membershipRecords.map((s) => ({
        id: s.id,
        planName: s.plan.name,
        planType: s.plan.type,
        /** The plan as it is sold today, for "Renew". */
        plan: { id: s.plan.id, priceMinor: s.plan.priceMinor, isActive: s.plan.isActive },
        startDate: s.startDate,
        endDate: s.endDate,
        priceMinor: s.priceMinor,
        classCreditsRemaining: s.classCreditsRemaining,
        isTest: s.isTest,
        cancelledAt: s.cancelledAt,
        cancelReason: s.cancelReason,
        endReason: s.endReason,
        state: membershipStateOn(s, today),
        /** Where it came from: the plan it was upgraded from, or who transferred it (another member). */
        changedFrom: s.changedFrom
          ? { planName: s.changedFrom.plan.name, otherMember: s.changedFrom.memberId === memberId ? null : { id: s.changedFrom.member.id, name: `${s.changedFrom.member.firstName} ${s.changedFrom.member.lastName}` } }
          : null,
        /** Where it went: the plan it was upgraded to, or who got the days. */
        changedTo: s.changedTo[0]
          ? { planName: s.changedTo[0].plan.name, otherMember: s.changedTo[0].memberId === memberId ? null : { id: s.changedTo[0].member.id, name: `${s.changedTo[0].member.firstName} ${s.changedTo[0].member.lastName}` } }
          : null,
        canUpgrade: s.plan.allowUpgrade && s.plan.type !== "TRIAL",
        canTransfer: s.plan.allowTransfer,
        /** Extra days added on top of the plan (offers, custom, extending). */
        bonusDays: s.bonusDays,
        /** Current, frozen or upcoming, and not being cancelled: extra time can be added. */
        canExtend: s.plan.type !== "TRIAL" && !s.cancelledAt && ["active", "frozen", "upcoming"].includes(membershipStateOn(s, today)),
        freezes: s.freezes,
        freeze: { allowed: s.plan.allowFreeze, maxDays: s.plan.maxFreezeDays, usedDays: freezeDaysUsed(s) },
        cancellation: { noticeDays: s.plan.cancellationNoticeDays, feeMinor: s.plan.cancellationFeeMinor },
      })),
      checkIns,
      visits: { last30Days: visits30d, total: visitsTotal },
      trainers: trainers.map((t) => ({ id: t.trainer.id, name: t.trainer.user.name })),
      notes: notes.map((n) => ({
        id: n.id,
        body: tryDecrypt(n.bodyEnc, { gymId: ctx.gym.id, model: "MemberNote", field: "body", recordId: n.id }) ?? "[This note could not be decrypted]",
        createdAt: n.createdAt,
        author: n.author.user.name,
        authorRole: n.author.role,
      })),
      payments: payments.map((p) => ({ ...p, refundedMinor: p.refunds.reduce((sum, r) => sum + r.amountMinor, 0) })),
      openInvoices,
      permissions: { canSeePayments, canSeeHealth, canSeeNotes },
    };
  });
}

export type MemberProfile = Awaited<ReturnType<typeof getMemberProfile>>;
