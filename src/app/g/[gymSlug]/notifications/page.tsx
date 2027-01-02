import { gymBase } from "@/lib/gym-url";
import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { AlertTriangle, BellOff, CalendarClock, CreditCard, PiggyBank, ReceiptText, Wallet, Dumbbell, Fingerprint, Gauge, Gift, Info, Megaphone, MessageCircle, PauseCircle, ShoppingBag, UserX, Users, type LucideIcon } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { StatusDot } from "@/components/status-dot";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/pagination";
import { Panel } from "@/components/panel";
import { Segmented } from "@/components/ui/segmented";
import { formatDateTime } from "@/domain/dates";
import type { NotificationType } from "@/generated/prisma/enums";
import { cn } from "@/lib/utils";
import { listNotifications, refreshNotifications } from "@/server/services/notifications";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { MarkAllRead, OpenNotification } from "./notification-actions";

export const metadata: Metadata = { title: "Notifications" };

const ICON: Record<NotificationType, LucideIcon> = {
  MEMBERSHIP_EXPIRING: CalendarClock,
  PAYMENT_OVERDUE: CreditCard,
  PLAN_LIMIT_NEAR: Gauge,
  SUBSCRIPTION_EXPIRING: AlertTriangle,
  SYSTEM: Info,
  CLASS_FULL: Users,
  ANNOUNCEMENT: Megaphone,
  DELETION_REQUEST: UserX,
  PT_ASSIGNED: Dumbbell,
  PT_ENDED: Dumbbell,
  PT_SESSION_BOOKED: CalendarClock,
  PT_SESSION_CANCELLED: CalendarClock,
  PT_SESSION_REMINDER: CalendarClock,
  PT_CREDITS_LOW: Dumbbell,
  PT_PACKAGE_EXPIRING: Dumbbell,
  LIVE_CLASS_STARTING: CalendarClock,
  LIVE_PT_STARTING: CalendarClock,
  DEVICE_OFFLINE: Fingerprint,
  DEVICE_REVIEW: Fingerprint,
  LEAD_NEW: Megaphone,
  LEAD_FOLLOW_UP_DUE: Megaphone,
  META_RECONNECT: Megaphone,
  WHATSAPP_ATTENTION: MessageCircle,
  SHOP_ORDER_READY: ShoppingBag,
  SHOP_ORDER_CANCELLED: ShoppingBag,
  ONLINE_PAYMENT_RECEIVED: CreditCard,
  ONLINE_PAYMENT_ATTENTION: CreditCard,
  FREEZE_REQUEST: PauseCircle,
  EXPENSE_APPROVAL: Wallet,
  BILL_DUE: ReceiptText,
  BUDGET_NEAR: PiggyBank,
  // Member-only kinds (never sent to staff), mapped for completeness.
  CLASS_REMINDER: CalendarClock,
  WAITLIST_PROMOTED: Users,
  PAYMENT_DUE: CreditCard,
  FREEZE_APPROVED: PauseCircle,
  FREEZE_DECLINED: PauseCircle,
  REFERRAL_REWARD: Gift,
};

export default async function NotificationsPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<{ view?: string; page?: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "notifications.view")) return <AccessDenied what="notifications" />;
  const sp = await searchParams;
  const unreadOnly = sp.view !== "all";
  await refreshNotifications(ctx);
  const result = await listNotifications(ctx, { unreadOnly, page: Number(sp.page) || 1 });
  const base = `${gymBase(ctx.gym.slug)}/notifications`;
  const canWrite = !ctx.supportSessionId; // marking read works in read-only gyms too

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Alerts for expiring memberships, overdue payments and your plan. Only you see your notifications."
        actions={canWrite && <MarkAllRead gymSlug={ctx.gym.slug} disabled={result.unread === 0} />}
      />
      <Segmented
        label="Notification views"
        active={unreadOnly ? "unread" : "all"}
        items={[
          { key: "unread", label: "Unread", href: base, count: result.unread },
          { key: "all", label: "All", href: `${base}?view=all` },
        ]}
      />
      <Panel body="flush" className="mt-5 max-w-3xl">
        {result.rows.length === 0 ? (
          <EmptyState icon={<BellOff />} title={unreadOnly ? "You're all caught up" : "No notifications yet"} description={ctx.supportSessionId ? "Support access doesn't show staff notifications." : undefined} />
        ) : (
          <ul className="divide-y" aria-label="Notifications">
            {result.rows.map((n, i) => {
              const Icon = ICON[n.type];
              const unread = !n.readAt;
              return (
                <li key={n.id} className="animate-row-in flex items-start gap-3 px-5 py-4 sm:px-6" style={{ "--i": i } as CSSProperties}>
                  <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl", unread ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")} aria-hidden>
                    <Icon className="size-4" />
                  </span>
                  <OpenNotification gymSlug={ctx.gym.slug} id={n.id} unread={unread && canWrite} hasTarget={!!n.entityType && canWrite}>
                    <span className="flex items-center gap-2 text-sm font-medium">
                      {n.title}
                      {unread && (
                        <StatusDot tone="info" className="font-normal">
                          New
                        </StatusDot>
                      )}
                    </span>
                    <span className="mt-0.5 block text-sm text-muted-foreground">{n.body}</span>
                    <span className="mt-1.5 block text-xs text-muted-foreground">{formatDateTime(n.createdAt, ctx.gym.timezone)}</span>
                  </OpenNotification>
                </li>
              );
            })}
          </ul>
        )}
        <Pagination page={result.page} pageCount={result.pageCount} total={result.total} noun="notifications" basePath={base} params={{ view: unreadOnly ? undefined : "all" }} />
      </Panel>
    </>
  );
}
