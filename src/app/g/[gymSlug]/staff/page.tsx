import { gymBase } from "@/lib/gym-url";
import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { MemberAvatar } from "@/components/members/member-avatar";
import { Panel } from "@/components/panel";
import { formatDate, formatDateTime } from "@/domain/dates";
import { assignableRoles, ROLE_LABELS } from "@/domain/permissions";
import { listStaff } from "@/server/services/staff";
import { getUsage } from "@/server/plan/limits";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { InviteDialog } from "./invite-dialog";
import { RevokeInvitationButton } from "./revoke-button";

export const metadata: Metadata = { title: "Staff" };

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-[13px] font-medium tabular-nums">{children}</dd>
    </div>
  );
}

export default async function StaffPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "staff.view")) return <AccessDenied what="staff" />;
  const [{ staff, invitations }, usage] = await Promise.all([listStaff(ctx), getUsage(ctx)]);
  const writable = ctx.access.writable && !ctx.supportSessionId;
  const canInvite = writable && hasPermission(ctx, "staff.invite");
  const tz = ctx.gym.timezone;
  const base = gymBase(ctx.gym.slug);
  const waiting = invitations.length ? ` ${invitations.length} ${invitations.length === 1 ? "invitation" : "invitations"} waiting.` : "";

  return (
    <>
      <PageHeader
        title="Staff"
        description={`${usage.staff.used} of ${usage.staff.limit} staff accounts on your plan.${waiting}`}
        actions={canInvite && <InviteDialog gymSlug={ctx.gym.slug} roles={assignableRoles(ctx.role)} canManageBilling={hasPermission(ctx, "billing.manage")} />}
      />

      <ul aria-label="Staff" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {staff.map((s, i) => (
          <li key={s.id} className="animate-row-in" style={{ "--i": i } as CSSProperties}>
            <article className="lift relative flex h-full flex-col rounded-[22px] border bg-card p-5 shadow-card">
              <div className="flex items-start gap-3">
                <MemberAvatar name={s.user.name} gymSlug={ctx.gym.slug} shape="square" />
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-[15px] font-semibold">
                    <Link href={`${base}/staff/${s.id}`} className="underline-offset-4 after:absolute after:inset-0 after:rounded-[22px] hover:underline focus-visible:outline-none focus-visible:after:ring-[3px] focus-visible:after:ring-ring/50">
                      {s.user.name}
                    </Link>
                  </h2>
                  <p className="truncate text-[13px] text-muted-foreground">{s.title || ROLE_LABELS[s.role]}</p>
                </div>
                <span className={s.role === "OWNER" ? "shrink-0 rounded-full bg-foreground px-2.5 py-0.5 text-xs font-semibold text-background" : "shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground"}>
                  {ROLE_LABELS[s.role]}
                </span>
              </div>
              <p className="mt-3 grid gap-0.5 text-[13px] text-muted-foreground">
                <span className="truncate">{s.user.email}</span>
                {s.phone && <span className="truncate">{s.phone}</span>}
              </p>
              <div className="mt-auto pt-4">
              <dl className="grid grid-cols-[1fr_1fr_1.5fr] gap-3 border-t pt-4">
                <Fact label="Clients">
                  {s.role !== "TRAINER" ? (
                    <span className="font-normal text-muted-foreground">Not a trainer</span>
                  ) : canInvite ? (
                    <>
                      {s._count.clients}{" "}
                      <Link href={`${base}/staff/${s.id}#clients`} className="relative z-10 block font-medium underline-offset-4 hover:underline">
                        Assign clients
                      </Link>
                    </>
                  ) : (
                    s._count.clients
                  )}
                </Fact>
                <Fact label="Classes ahead">{s._count.classesTaught || <span className="font-normal text-muted-foreground">None</span>}</Fact>
                <Fact label="Last sign-in">{s.user.lastLoginAt ? formatDateTime(s.user.lastLoginAt, tz) : <span className="font-normal text-muted-foreground">Never</span>}</Fact>
              </dl>
              </div>
            </article>
          </li>
        ))}
      </ul>

      {invitations.length > 0 && (
        <Panel title="Invitations waiting" description="They join once they open the link in their email." className="mt-6">
          <ul className="-my-3 divide-y">
            {invitations.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{inv.email}</span>
                  <span className="block text-[13px] text-muted-foreground">
                    {ROLE_LABELS[inv.role]}, invited by {inv.invitedBy.user.name}. Expires {formatDate(inv.expiresAt, tz)}.
                  </span>
                </span>
                {canInvite && <RevokeInvitationButton gymSlug={ctx.gym.slug} invitationId={inv.id} email={inv.email} />}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}
