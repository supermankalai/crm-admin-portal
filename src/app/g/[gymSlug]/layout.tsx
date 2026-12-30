import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import { Fragment } from "react";
import { cookies } from "next/headers";
import { GymShell } from "@/components/layout/gym-shell";
import { GYM_NAV } from "@/components/layout/nav-config";
import { SubscriptionBanner } from "@/components/layout/subscription-banner";
import { SupportBanner } from "@/components/layout/support-banner";
import type { CommandLink } from "@/components/layout/command-search";
import { showAddEnquiry } from "@/domain/marketing";
import { ROLE_LABELS, type Permission } from "@/domain/permissions";
import { trialStripCookie, trialStripHidden, type SubscriptionAccess } from "@/domain/subscription-access";
import { listMyGyms } from "@/server/services/my-gyms";
import { unreadNotificationCount } from "@/server/services/notifications";
import { requireGymAccess } from "@/server/tenant";
import { logoutAction } from "../../(auth)/actions";
import { AddEnquiryButton } from "./marketing/add-enquiry";

type Props = { children: React.ReactNode; params: Promise<{ gymSlug: string }> };

/** Whether someone hid this gym's trial strip in the last day (from its cookie). */
async function isTrialStripHidden(gymSlug: string, access: SubscriptionAccess): Promise<boolean> {
  if (!access.isTrial || access.daysRemaining === null) return false;
  const hiddenAt = (await cookies()).get(trialStripCookie(gymSlug))?.value;
  return trialStripHidden(hiddenAt, Date.now(), Math.max(access.daysRemaining, 0));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const ctx = await requireGymAccess((await params).gymSlug);
  return { title: { default: ctx.gym.name, template: `%s · ${ctx.gym.name}` } };
}

export default async function GymLayout({ children, params }: Props) {
  const { gymSlug } = await params;
  const ctx = await requireGymAccess(gymSlug);
  const gyms = await listMyGyms(ctx.user.id);
  const canSeeNotifications = ctx.permissions.has("notifications.view") && !ctx.supportSessionId;
  const unread = canSeeNotifications ? await unreadNotificationCount(ctx) : 0;
  const base = gymBase(ctx.gym.slug);
  const trialHidden = await isTrialStripHidden(ctx.gym.slug, ctx.access);
  const can = (p: Permission) => ctx.permissions.has(p);
  // Support sessions and read-only gyms (expired subscription): no shortcuts to forms that would be refused.
  const canWrite = !ctx.supportSessionId && ctx.access.writable;
  const actions: CommandLink[] = [];
  if (can("members.create") && canWrite) actions.push({ label: "Add member", href: `${base}/members/new`, keywords: ["new", "join", "register"] });
  if (can("members.import") && canWrite) actions.push({ label: "Import members from Excel", href: `${base}/members/import`, keywords: ["upload", "csv", "spreadsheet"] });
  if (can("payments.record") && canWrite) actions.push({ label: "Record a payment", href: `${base}/payments/sell`, keywords: ["sell", "renew", "collect", "membership"] });
  if (can("classes.manage") && canWrite) actions.push({ label: "Schedule a class", href: `${base}/classes/new`, keywords: ["new", "session", "add"] });
  if (can("leads.view") && ctx.plan?.features.marketing) actions.push({ label: "Open the lead board", href: `${base}/marketing`, keywords: ["enquiries", "leads", "follow"] });

  return (
    <GymShell
      gym={{ slug: ctx.gym.slug, name: ctx.gym.name, brandColor: ctx.gym.brandColor, logoUrl: ctx.gym.logoFileId ? `/api/g/${ctx.gym.slug}/files/${ctx.gym.logoFileId}` : null }}
      base={base}
      notifications={canSeeNotifications ? { href: `${base}/notifications`, unread } : undefined}
      roleLabel={ctx.supportSessionId ? "Support (read-only)" : ROLE_LABELS[ctx.role]}
      user={{ name: ctx.user.name, email: ctx.user.email, isSuperAdmin: ctx.user.isSuperAdmin }}
      nav={GYM_NAV.filter((item) => can(item.permission) && (!item.feature || ctx.plan?.features[item.feature])).map((item) => ({
        label: item.label,
        hub: item.hub,
        group: item.group,
        icon: item.icon,
        keywords: item.keywords,
        href: `${base}/${item.path}`,
      }))}
      actions={actions}
      addMemberHref={can("members.create") && canWrite ? `${base}/members/new` : undefined}
      headerActions={showAddEnquiry(ctx.permissions, { marketing: !!ctx.plan?.features.marketing, writable: canWrite }) ? <AddEnquiryButton key="add-enquiry" gymSlug={ctx.gym.slug} timezone={ctx.gym.timezone} /> : undefined}
      canSearchMembers={can("members.view")}
      gyms={gyms.map(({ gym, role }) => ({ slug: gym.slug, name: gym.name, brandColor: gym.brandColor, roleLabel: ROLE_LABELS[role] }))}
      // Elements handed to the client shell carry a key: React 19.3 in dev otherwise warns "Each child in
      // a list should have a unique key" when they arrive from the server after the shell renders.
      banner={
        <Fragment key="banner">
          {ctx.supportSessionId && <SupportBanner key="support" gymName={ctx.gym.name} />}
          <SubscriptionBanner
            key="subscription"
            access={ctx.access}
            canManageBilling={ctx.permissions.has("billing.manage")}
            gymSlug={ctx.gym.slug}
            billingHref={`${base}/billing`}
            trialHidden={trialHidden}
          />
        </Fragment>
      }
      logoutAction={logoutAction}
    >
      {children}
    </GymShell>
  );
}
