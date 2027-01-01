import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { MemberAvatar } from "@/components/members/member-avatar";
import { Button } from "@/components/ui/button";
import { formatMoneyWhole } from "@/domain/money";
import type { Dashboard } from "@/server/services/dashboard";
import { DeskCard } from "./desk-card";

type Row = Dashboard["atTheDoor"][number];

function Dot({ className }: { className: string }) {
  return <span aria-hidden className={`size-[7px] shrink-0 rounded-full ${className}`} />;
}

function daysLeftText(d: number) {
  return d === 0 ? "last day" : d === 1 ? "1 day left" : `${d} days left`;
}

function endsText(d: number) {
  return d === 0 ? "Ends today" : d === 1 ? "Ends tomorrow" : `Ends in ${d} days`;
}

/** Today's latest arrivals, newest first, each with the one thing worth saying at the counter. */
export function DoorCard({
  rows,
  base,
  gymSlug,
  timeZone,
  currency,
  canSell,
  seeAll = null,
  index,
  className,
}: {
  rows: Row[];
  base: string;
  gymSlug: string;
  timeZone: string;
  currency: string;
  canSell: boolean;
  /** Opens the full Check-ins log; null for staff who can't see it. */
  seeAll?: { href: string; count: number } | null;
  index: number;
  className?: string;
}) {
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  const sell = (id: string) => `${base}/payments/sell?memberId=${id}`;
  const profile = (id: string) => `${base}/members/${id}`;

  return (
    <DeskCard
      id="desk-door"
      title="At the door"
      index={index}
      className={className}
      aside={
        <span className="inline-flex items-center gap-3">
          <span className="inline-flex items-center gap-2 text-[12.5px] text-muted-foreground">
            <Dot className="bg-good" />
            Newest first
          </span>
          {seeAll && (
            <Button asChild variant="secondary" size="sm">
              <Link href={seeAll.href}>
                See all{seeAll.count ? ` ${seeAll.count}` : ""}
                <ChevronRight aria-hidden />
              </Link>
            </Button>
          )}
        </span>
      }
    >
      {rows.length === 0 ? (
        <p className="my-auto px-5 pt-2 pb-6 text-sm text-muted-foreground sm:px-6">Nobody has checked in yet today. Arrivals from your attendance devices show up here as they happen.</p>
      ) : (
        <ul className="divide-y divide-border/70 px-5 pb-2 sm:px-6">
          {rows.map((r) => {
            const fraction = r.renewed ? 1 : r.daysLeft !== null && r.planDays ? Math.min(1, Math.max(0.03, r.daysLeft / r.planDays)) : null;
            return (
              <li key={r.memberId} className="flex gap-3.5 py-3.5">
                <MemberAvatar name={r.name} gymSlug={gymSlug} photoFileId={r.photoFileId} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <Link href={profile(r.memberId)} className="truncate text-[15px] font-semibold underline-offset-4 hover:underline">
                      {r.name}
                    </Link>
                    <time dateTime={r.at.toISOString()} className="shrink-0 text-[12.5px] text-muted-foreground tabular-nums">
                      {time.format(r.at)}
                    </time>
                  </div>

                  {r.flag === "trial" ? (
                    <p className="mt-1.5 text-[12.5px] text-muted-foreground">Trial visit</p>
                  ) : r.plan !== null && r.daysLeft !== null ? (
                    <div className="mt-2 flex items-center gap-2.5">
                      {fraction !== null && (
                        <div className="h-1 w-24 shrink-0 overflow-hidden rounded-full bg-secondary" aria-hidden>
                          <div className={`h-full rounded-full ${r.daysLeft <= 3 && !r.renewed ? "bg-warn" : "bg-good"}`} style={{ width: `${Math.round(fraction * 100)}%` }} />
                        </div>
                      )}
                      <span className="min-w-0 truncate text-[12.5px] text-muted-foreground">
                        {r.plan}, {r.renewed ? "renewed" : daysLeftText(r.daysLeft)}
                      </span>
                    </div>
                  ) : (
                    <p className="mt-1.5 text-[12.5px] text-muted-foreground">No paid plan today</p>
                  )}

                  {r.flag === "ending" && r.daysLeft !== null && (
                    <Flag dot="bg-warn" text={`${endsText(r.daysLeft)}, offer a renewal`}>
                      {canSell && (
                        <Button asChild size="sm">
                          <Link href={sell(r.memberId)}>Renew</Link>
                        </Button>
                      )}
                    </Flag>
                  )}
                  {r.flag === "overdue" && r.amountDue !== null && (
                    <Flag dot="bg-bad" text={`${formatMoneyWhole(r.amountDue, currency)} due on an unpaid invoice`}>
                      <Button asChild size="sm" variant="outline">
                        <Link href={profile(r.memberId)}>Collect</Link>
                      </Button>
                    </Flag>
                  )}
                  {r.flag === "trial" && (
                    <Flag dot="bg-ring" text="Not a member yet">
                      <Button asChild size="sm" variant="outline">
                        <Link href={profile(r.memberId)}>Open profile</Link>
                      </Button>
                    </Flag>
                  )}
                  {r.flag === null && r.plan === null && canSell && (
                    <Flag dot="bg-warn" text="Checked in without a paid plan">
                      <Button asChild size="sm" variant="outline">
                        <Link href={sell(r.memberId)}>Sell a plan</Link>
                      </Button>
                    </Flag>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </DeskCard>
  );
}

function Flag({ dot, text, children }: { dot: string; text: string; children?: ReactNode }) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
      <span className="inline-flex items-center gap-2 text-[13px] text-foreground/80">
        <Dot className={dot} />
        {text}
      </span>
      {children}
    </div>
  );
}
