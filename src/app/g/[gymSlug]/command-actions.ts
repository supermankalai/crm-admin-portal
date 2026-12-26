"use server";

import { z } from "zod";
import { formatMemberNumber } from "@/domain/member-search";
import { gymAction } from "@/server/actions/gym-action";
import { listMembers } from "@/server/services/members/list";

/**
 * Member matches for the command search (Ctrl/⌘+K). Same search as the members page (name,
 * member number, phone, email) and the same visibility rules; trial visitors included.
 */
export const searchMembersAction = gymAction(
  { permission: "members.view", schema: z.object({ q: z.string().trim().max(80) }), write: false },
  async (ctx, { q }) => {
    if (q.length < 2) return [];
    const { rows } = await listMembers(ctx, { q, includeProspects: true });
    return rows.slice(0, 5).map((m) => ({
      id: m.id,
      name: m.name,
      number: formatMemberNumber(m.memberNumber),
      status: m.status,
      planName: m.planName,
      endDate: m.endDate,
    }));
  }
);
