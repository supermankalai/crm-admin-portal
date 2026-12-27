import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { CalendarClock, Sparkles } from "lucide-react";
import { MemberAvatar } from "@/components/members/member-avatar";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/domain/dates";
import { gymBase } from "@/lib/gym-url";
import { membersOverview } from "@/server/services/members/overview";
import { hasPermission, requireGymAccess } from "@/server/tenant";

export const metadata: Metadata = { title: "Members" };

/** The right side of the members split view when no member is open. */
export default async function MembersPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "members.view")) return null; // the layout shows the access message
  const o = await membersOverview(ctx);
  const base = gymBase(ctx.gym.slug);
  const canSell = hasPermission(ctx, "payments.record") && ctx.access.writable && !ctx.supportSessionId;

  return (
    <div className="grid gap-6">
      <section aria-labelledby="renew-title" className="animate-rise-in rounded-[22px] border bg-card p-6 shadow-card sm:p-7" style={{ "--i": 0 } as CSSProperties}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="renew-title" className="type-section flex items-center gap-2">
              <CalendarClock className="size-[18px] text-muted-foreground" aria-hidden /> Renew this week
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">Memberships ending in the next 7 days with nothing booked after them.</p>
          </div>
          {o.ending.length > 0 && (
            <Link href={`${base}/members?status=ending`} className="text-sm font-semibold underline-offset-4 hover:underline">
              Show in the list
            </Link>
          )}
        </div>
        {o.ending.length === 0 ? (
          <p className="mt-6">
            <StatusDot tone="good" className="text-sm">
              No memberships end this week.
            </StatusDot>
          </p>
        ) : (
          <ul className="mt-4 grid gap-0.5">
            {o.ending.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 rounded-[14px] px-2 py-2.5 hover:bg-muted/50">
                <MemberAvatar name={m.name} gymSlug={ctx.gym.slug} photoFileId={m.photoFileId} shape="square" />
                <Link href={`${base}/members/${m.id}`} className="min-w-0 flex-1 rounded-sm focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
                  <span className="block truncate font-semibold">{m.name}</span>
                  <span className="block text-[12.5px] text-muted-foreground">
                    {m.planName}, ends {formatDate(m.endDate)}
                  </span>
                </Link>
                <StatusDot tone="warn">{m.daysLeft <= 1 ? "Last day" : `${m.daysLeft} days left`}</StatusDot>
                {canSell && (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`${base}/payments/sell?memberId=${m.id}`}>Renew</Link>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="joined-title" className="animate-rise-in rounded-[22px] border bg-card p-6 shadow-card sm:p-7" style={{ "--i": 1 } as CSSProperties}>
        <h2 id="joined-title" className="type-section flex items-center gap-2">
          <Sparkles className="size-[18px] text-muted-foreground" aria-hidden /> Joined recently
        </h2>
        {o.joined.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">New members show up here.</p>
        ) : (
          <ul className="mt-4 grid gap-0.5">
            {o.joined.map((m) => (
              <li key={m.id}>
                <Link href={`${base}/members/${m.id}`} className="flex items-center gap-3 rounded-[14px] px-2 py-2.5 hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
                  <MemberAvatar name={m.name} gymSlug={ctx.gym.slug} photoFileId={m.photoFileId} shape="square" />
                  <span className="min-w-0 flex-1 truncate font-semibold">{m.name}</span>
                  <span className="text-[12.5px] text-muted-foreground">Joined {formatDate(m.joinedAt, ctx.gym.timezone)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="px-1 text-sm text-muted-foreground">Pick someone in the list to open their profile.</p>
    </div>
  );
}
