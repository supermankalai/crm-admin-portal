import "server-only";
import { addDays, diffDays, fromDateString, toDateString, type DateString } from "@/domain/dates";
import { canExceedDiscountLimit } from "@/domain/billing";
import { membershipStateOn } from "@/domain/membership";
import { invoiceTotals } from "@/domain/money";
import { extendEndDate, type ExtraUnit } from "@/domain/offers";
import { recordAudit } from "@/server/audit/tenant-audit";
import type { Tx } from "@/server/db/context";
import { NotFoundError, ValidationError } from "@/server/errors";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import type { ExtendMembershipInput } from "@/lib/validation/payments";
import { nextInvoiceNumber, payAtSale } from "../billing/shared";
import { openOffers, recordExtension, resolveExtra, resolvedLabel } from "./extra-time";
import { todayFor, visibilityWhere } from "./shared";

const EXTENDABLE = ["active", "frozen", "upcoming"] as const;

async function loadMembership(tx: Tx, ctx: TenantContext, membershipId: string, today: DateString, lock: boolean) {
  if (lock) await tx.$queryRaw`SELECT id FROM "Membership" WHERE id = ${membershipId} FOR UPDATE`;
  const row = await tx.membership.findFirst({
    where: { id: membershipId, member: visibilityWhere(ctx) },
    include: {
      member: { select: { id: true, firstName: true, lastName: true } },
      plan: { select: { id: true, name: true, type: true, priceMinor: true, durationDays: true, allowCustomExtend: true, extendMinMonthMinor: true } },
      freezes: { select: { startDate: true, endDate: true } },
    },
  });
  if (!row) throw new NotFoundError("Membership not found.");
  const record = {
    id: row.id,
    status: row.status,
    startDate: toDateString(row.startDate),
    endDate: toDateString(row.endDate),
    cancelledAt: row.cancelledAt,
    freezes: row.freezes.map((f) => ({ startDate: toDateString(f.startDate), endDate: toDateString(f.endDate) })),
  };
  const state = membershipStateOn(record, today);
  let blocked: string | null = null;
  if (row.plan.type === "TRIAL") blocked = "A free trial can't be extended. Sell a plan instead.";
  else if (row.cancelledAt) blocked = "This membership is being cancelled, so it can't be extended.";
  else if (!(EXTENDABLE as readonly string[]).includes(state)) blocked = "Only a current, frozen or upcoming membership can be extended. Sell a new one instead.";
  return { row, record, state, blocked };
}

/** What the Extend screen needs: the membership, the plan's extending offers and the custom rules. */
export async function extendOptions(ctx: TenantContext, membershipId: string) {
  assertCan(ctx, "payments.record");
  const today = todayFor(ctx);
  return inTenant(ctx, async (tx) => {
    const { row, record, state, blocked } = await loadMembership(tx, ctx, membershipId, today, false);
    const offers = await openOffers(tx, [row.plan.id], "EXTENDING", today);
    const custom = row.plan.allowCustomExtend;
    return {
      today,
      member: { id: row.member.id, name: `${row.member.firstName} ${row.member.lastName}`.trim(), firstName: row.member.firstName },
      membership: { id: row.id, planName: row.plan.name, startDate: record.startDate, endDate: record.endDate, state, bonusDays: row.bonusDays },
      plan: { priceMinor: row.plan.priceMinor, durationDays: row.plan.durationDays, allowCustomExtend: custom, extendMinMonthMinor: row.plan.extendMinMonthMinor },
      offers: offers.map(({ id, name, extraCount, extraUnit, extraPriceMinor, endsOn }) => ({ id, name, extraCount, extraUnit, extraPriceMinor, endsOn })),
      canGoBelowMinimum: canExceedDiscountLimit(ctx.role),
      taxRateBps: ctx.gym.taxRateBps,
      blocked: blocked ?? (!custom && offers.length === 0 ? `${row.plan.name} has no offers for extending, and custom extra time is off. Turn it on in Setup → Membership plans.` : null),
    };
  });
}

/**
 * Add extra time to a membership someone has: move its last day, push any renewal booked after it
 * so the two don't overlap, and bill the extra price (if any) on its own invoice.
 */
export async function extendMembership(ctx: TenantContext, input: ExtendMembershipInput, meta: RequestMeta) {
  assertCan(ctx, "payments.record");
  if (!ctx.staffId) throw new ValidationError("Only staff can extend memberships.");
  const staffId = ctx.staffId;
  const today = todayFor(ctx);
  return inTenant(ctx, async (tx) => {
    const { row, record, blocked } = await loadMembership(tx, ctx, input.membershipId, today, true);
    if (blocked) throw new ValidationError(blocked);
    const extra = (await resolveExtra(tx, ctx, row.plan, input.extra, "EXTENDING", today, record.endDate))!;
    const newEnd = extendEndDate(record.endDate, extra.count, extra.unit as ExtraUnit);
    const days = diffDays(record.endDate, newEnd);
    await tx.membership.update({
      where: { id: row.id },
      data: { endDate: fromDateString(newEnd), bonusDays: { increment: days }, priceMinor: { increment: extra.priceMinor } },
      select: { id: true },
    });
    const moved = await pushLaterMemberships(tx, row.memberId, row.id, record.endDate, newEnd);

    let invoice: { id: string; number: number; totalMinor: number } | null = null;
    let paidMinor = 0;
    if (extra.priceMinor > 0) {
      const totals = invoiceTotals(extra.priceMinor, ctx.gym.taxRateBps);
      const number = await nextInvoiceNumber(tx, ctx);
      const dueDate = addDays(today, 7);
      const created = await tx.invoice.create({
        data: {
          gymId: ctx.gym.id,
          number,
          description: `${row.plan.name} extra time ${resolvedLabel(extra)}`,
          memberId: row.memberId,
          membershipId: row.id,
          currency: ctx.gym.currency,
          subtotalMinor: totals.subtotalMinor,
          taxMinor: totals.taxMinor,
          totalMinor: totals.totalMinor,
          issuedAt: new Date(),
          dueDate: fromDateString(dueDate),
        },
        select: { id: true },
      });
      invoice = { id: created.id, number, totalMinor: totals.totalMinor };
      paidMinor = await payAtSale(tx, ctx, staffId, { id: created.id, memberId: row.memberId, totalMinor: totals.totalMinor, dueDate }, input, meta, false);
    }
    await recordExtension(tx, ctx, { membershipId: row.id, kind: "EXTEND", extra, days, invoiceId: invoice?.id ?? null });
    await recordAudit(tx, ctx, {
      action: "membership.extend",
      entityType: "Membership",
      entityId: row.id,
      changes: {
        extra: resolvedLabel(extra),
        days,
        endDate: { from: record.endDate, to: newEnd },
        priceMinor: extra.priceMinor,
        ...(invoice ? { invoiceNumber: invoice.number, totalMinor: invoice.totalMinor, paidMinor } : {}),
        ...(moved.length ? { movedRenewals: moved } : {}),
        ...(extra.belowMinimum ? { belowMinimum: true, reason: extra.reason } : {}),
      },
    }, meta);
    return { membershipId: row.id, memberId: row.memberId, days, endDate: newEnd, invoiceId: invoice?.id ?? null, totalMinor: invoice?.totalMinor ?? 0, paidMinor };
  });
}

/** Renewals booked after the old end would now overlap: start each one after the one before it. */
async function pushLaterMemberships(tx: Tx, memberId: string, membershipId: string, oldEnd: DateString, newEnd: DateString) {
  const later = await tx.membership.findMany({
    where: { memberId, id: { not: membershipId }, status: { in: ["ACTIVE", "FROZEN"] }, cancelledAt: null, startDate: { gt: fromDateString(oldEnd) } },
    orderBy: { startDate: "asc" },
    select: { id: true, startDate: true, endDate: true },
  });
  const moved: { id: string; startDate: DateString }[] = [];
  let lastEnd = newEnd;
  for (const m of later) {
    const start = toDateString(m.startDate);
    const end = toDateString(m.endDate);
    if (start > lastEnd) break;
    const shift = diffDays(start, addDays(lastEnd, 1));
    const newStart = addDays(start, shift);
    lastEnd = addDays(end, shift);
    await tx.membership.update({ where: { id: m.id }, data: { startDate: fromDateString(newStart), endDate: fromDateString(lastEnd) }, select: { id: true } });
    moved.push({ id: m.id, startDate: newStart });
  }
  return moved;
}
