import type { ReactNode } from "react";
import { AccessDenied } from "@/components/access-denied";
import { gymBase } from "@/lib/gym-url";
import { openDeletionRequestCount } from "@/server/services/deletion-requests";
import { browserList } from "@/server/services/members/browser";
import { memberFilterCounts } from "@/server/services/members/overview";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { MembersBrowser } from "./members-browser";

/**
 * Members split view: the list on the left stays mounted while the pages inside (overview,
 * a member, add, edit) change on the right. Under the lg breakpoint they are separate screens.
 */
export default async function MembersLayout({ children, params }: { children: ReactNode; params: Promise<{ gymSlug: string }> }) {
  const { gymSlug } = await params;
  const ctx = await requireGymAccess(gymSlug);
  if (!hasPermission(ctx, "members.view")) return <AccessDenied what="members" />;
  const initial = await browserList(ctx, {});
  const counts = await memberFilterCounts(ctx);
  const deletionRequests = await openDeletionRequestCount(ctx);
  const writable = ctx.access.writable && !ctx.supportSessionId;
  const base = gymBase(ctx.gym.slug);

  return (
    <MembersBrowser
      gymSlug={ctx.gym.slug}
      base={`${base}/members`}
      title={hasPermission(ctx, "members.viewAll") ? "Members" : "My clients"}
      initial={initial}
      counts={counts}
      canCreate={hasPermission(ctx, "members.create") && writable}
      canImport={hasPermission(ctx, "members.import") && writable}
      deletionRequests={deletionRequests ? { count: deletionRequests, href: `${base}/deletion-requests` } : null}
    >
      {children}
    </MembersBrowser>
  );
}
