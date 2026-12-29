import type { ReactNode } from "react";
import { AccessDenied } from "@/components/access-denied";
import { gymBase } from "@/lib/gym-url";
import { openDeletionRequestCount } from "@/server/services/deletion-requests";
import { browserList } from "@/server/services/members/browser";
import { memberFilterCounts, memberFilterOptions } from "@/server/services/members/overview";
import { hasFeature } from "@/server/plan/limits";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { MembersBrowser } from "./members-browser";

/**
 * Members: the full-width table on /members. A member, Add member and the import open as pages of
 * their own; the table's filters stay as they were for the way back.
 */
export default async function MembersLayout({ children, params }: { children: ReactNode; params: Promise<{ gymSlug: string }> }) {
  const { gymSlug } = await params;
  const ctx = await requireGymAccess(gymSlug);
  if (!hasPermission(ctx, "members.view")) return <AccessDenied what="members" />;
  const initial = await browserList(ctx, {});
  const counts = await memberFilterCounts(ctx);
  const deletionRequests = await openDeletionRequestCount(ctx);
  const options = await memberFilterOptions(ctx);
  const writable = ctx.access.writable && !ctx.supportSessionId;
  const base = gymBase(ctx.gym.slug);

  return (
    <MembersBrowser
      gymSlug={ctx.gym.slug}
      base={`${base}/members`}
      title={hasPermission(ctx, "members.viewAll") ? "Members" : "My clients"}
      initial={initial}
      counts={counts}
      options={options}
      canCreate={hasPermission(ctx, "members.create") && writable}
      canImport={hasPermission(ctx, "members.import") && writable}
      canExport={hasPermission(ctx, "reports.export") && hasFeature(ctx, "csvExport")}
      sellBase={hasPermission(ctx, "payments.record") && writable ? `${base}/payments/sell` : null}
      deletionRequests={deletionRequests ? { count: deletionRequests, href: `${base}/deletion-requests` } : null}
    >
      {children}
    </MembersBrowser>
  );
}
