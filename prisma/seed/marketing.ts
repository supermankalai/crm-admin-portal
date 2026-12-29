import type { PrismaClient } from "@/generated/prisma/client";
import { encryptField, phoneBlindIndex } from "@/server/crypto";
import { GYMS } from "./config";
import { at, id } from "./lib";

/**
 * Leads (docs/MARKETING.md): a handful per gym across every stage, with history, so the lead board,
 * the overview and the isolation tests have data in each gym. Deterministic (no faker).
 * The joined lead is credited to an existing member; trial stages have no trial membership.
 */
const LEADS = [
  { first: "Sneha", last: "Varma", source: "INSTAGRAM", detail: "New Year offer", stage: "NEW", days: 0 },
  { first: "Karthik", last: "Nair", source: "INSTAGRAM", detail: "New Year offer", stage: "NEW", days: -1 },
  { first: "Ananya", last: "Rao", source: "FACEBOOK", detail: null, stage: "CONTACTED", days: -3 },
  { first: "Arjun", last: "Pillai", source: "WALK_IN", detail: null, stage: "CONTACTED", days: -4 },
  { first: "Meera", last: "Krishnan", source: "WEBSITE_FORM", detail: null, stage: "TRIAL_BOOKED", days: -5 },
  { first: "Priya", last: "Menon", source: "INSTAGRAM", detail: "New Year offer", stage: "TRIAL_VISITED", days: -6 },
  { first: "Rahul", last: "Dev", source: "REFERRAL", detail: null, stage: "JOINED", days: -12 },
  { first: "Deepak", last: "Anand", source: "FACEBOOK", detail: null, stage: "LOST", days: -20 },
] as const;

export async function seedMarketing(db: PrismaClient) {
  for (const [gymIndex, spec] of GYMS.entries()) {
    const gym = await db.gym.findUniqueOrThrow({ where: { slug: spec.slug }, select: { id: true } });
    const gymId = gym.id;
    const desk = await db.staffMember.findFirst({ where: { gymId, role: "FRONT_DESK", status: "ACTIVE" }, select: { id: true } });
    const owner = await db.staffMember.findFirstOrThrow({ where: { gymId, role: "OWNER" }, select: { id: true } });
    const members = await db.member.findMany({ where: { gymId, deletedAt: null }, orderBy: { memberNumber: "asc" }, take: 2, select: { id: true } });
    const staffId = desk?.id ?? owner.id;

    for (const [i, l] of LEADS.entries()) {
      const leadId = id();
      // Numbers in the 7000xxxxxx range never collide with seeded members' numbers.
      const phone = `+91 7000${String(gymIndex).padStart(2, "0")}${String(i).padStart(4, "0")}`;
      const createdAt = at(l.days, 9 + i);
      const joined = l.stage === "JOINED";
      await db.lead.create({
        data: {
          id: leadId,
          gymId,
          firstName: l.first,
          lastName: l.last,
          phoneEnc: encryptField(phone, { gymId, model: "Lead", field: "phone", recordId: leadId }),
          phoneBlindIndex: phoneBlindIndex(gymId, phone)!,
          source: l.source,
          sourceDetail: l.detail,
          referredByMemberId: l.source === "REFERRAL" ? members[1]?.id ?? null : null,
          assignedToStaffId: l.stage === "NEW" && i === 0 ? null : staffId,
          stage: l.stage,
          lostReason: l.stage === "LOST" ? "TOO_FAR" : null,
          nextFollowUpAt: l.stage === "CONTACTED" ? at(i === 2 ? -1 : 0, 11) : null,
          nextFollowUpNote: l.stage === "CONTACTED" ? "Call back about plans" : null,
          followUpNotifiedAt: l.stage === "CONTACTED" ? createdAt : null,
          marketingConsent: l.source !== "WALK_IN",
          consentAt: l.source !== "WALK_IN" ? createdAt : null,
          memberId: joined ? members[0]?.id ?? null : null,
          trialVisitedAt: l.stage === "TRIAL_VISITED" || joined ? at(l.days + 1, 7, 12) : null,
          stageBeforeJoin: joined ? "TRIAL_VISITED" : null,
          joinedAt: joined ? at(l.days + 3, 18) : null,
          joinedAmountMinor: joined ? 800000 : null,
          createdVia: l.source === "WEBSITE_FORM" ? "JOIN_FORM" : "STAFF",
          newNotifiedAt: createdAt,
          createdById: l.source === "WEBSITE_FORM" ? null : staffId,
          createdAt,
        },
      });
      await db.leadActivity.create({ data: { gymId, leadId, kind: "CREATED", automatic: l.source === "WEBSITE_FORM", staffId: l.source === "WEBSITE_FORM" ? null : staffId, body: l.detail ? `From ${l.detail}` : null, at: createdAt } });
      if (l.stage !== "NEW") await db.leadActivity.create({ data: { gymId, leadId, kind: "CALL", staffId, body: "Asked about morning batches and prices.", at: at(l.days, 16) } });
      if (l.stage === "TRIAL_VISITED" || joined) {
        await db.leadActivity.create({ data: { gymId, leadId, kind: "TRIAL_VISIT", automatic: true, body: "Checked in by fingerprint at 7:12 am", at: at(l.days + 1, 7, 12) } });
      }
      if (joined) await db.leadActivity.create({ data: { gymId, leadId, kind: "JOINED", automatic: true, body: "Bought a membership (₹8,000)", at: at(l.days + 3, 18) } });
      if (l.stage === "LOST") await db.leadActivity.create({ data: { gymId, leadId, kind: "LOST", staffId, body: "Too far from home or work", at: at(l.days + 2, 12) } });
    }

    // A friend a member gave a guest pass to, visiting tomorrow (docs/MARKETING.md, "Guest passes and referrals").
    const host = members[1] ?? members[0];
    if (host) {
      const leadId = id();
      const phone = `+91 7000${String(gymIndex).padStart(2, "0")}9900`;
      const sentAt = at(0, 8);
      const visit = at(1, 10);
      await db.lead.create({
        data: {
          id: leadId, gymId, firstName: "Kavin", lastName: "Raj",
          phoneEnc: encryptField(phone, { gymId, model: "Lead", field: "phone", recordId: leadId }),
          phoneBlindIndex: phoneBlindIndex(gymId, phone)!,
          source: "REFERRAL", sourceDetail: "Guest pass", referredByMemberId: host.id, stage: "NEW",
          nextFollowUpAt: visit, nextFollowUpNote: "Guest pass: free visit", marketingConsent: true, consentAt: sentAt,
          whatsappUpdates: true, whatsappUpdatesAt: sentAt, whatsappUpdatesSource: "GUEST_PASS",
          autoStatus: "STOPPED", autoEndedAt: sentAt, autoEndReason: "GUEST_PASS", createdVia: "GUEST_PASS", newNotifiedAt: sentAt, createdAt: sentAt,
        },
      });
      await db.leadActivity.create({ data: { gymId, leadId, kind: "CREATED", automatic: true, body: "Guest pass from a member", at: sentAt } });
      await db.guestPass.create({ data: { gymId, memberId: host.id, leadId, visitDate: new Date(`${visit.toISOString().slice(0, 10)}T00:00:00Z`), createdAt: sentAt } });
    }

    // A member asking to freeze their plan, waiting for the owner.
    const plan = await db.membership.findFirst({ where: { gymId, cancelledAt: null, status: "ACTIVE", endDate: { gt: at(30, 0) } }, orderBy: { endDate: "desc" }, select: { id: true, memberId: true } });
    if (plan) {
      const from = at(5, 10);
      await db.freezeRequest.create({
        data: { gymId, memberId: plan.memberId, membershipId: plan.id, startDate: new Date(`${from.toISOString().slice(0, 10)}T00:00:00Z`), days: 10, reason: "TRAVEL", note: "Going home for a wedding", createdAt: at(0, 9) },
      });
    }
  }
}
