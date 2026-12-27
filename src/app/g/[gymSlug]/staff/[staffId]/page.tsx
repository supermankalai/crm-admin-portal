import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { MemberAvatar } from "@/components/members/member-avatar";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { formatDateTime, localTime } from "@/domain/dates";
import { formatMemberNumber } from "@/domain/member-search";
import { assignableRoles, ROLE_LABELS } from "@/domain/permissions";
import { NotFoundError } from "@/server/errors";
import { listCheckInLocations } from "@/server/services/checkin";
import { todayFor } from "@/server/services/members/shared";
import { getStaffProfile } from "@/server/services/staff";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { ClientControls, DeleteShift, ProfileForm, RemoveStaffButton, RoleControl, ShiftForm, UnassignClient } from "./staff-actions";

export const metadata: Metadata = { title: "Staff member" };

export default async function StaffProfilePage({ params }: { params: Promise<{ gymSlug: string; staffId: string }> }) {
  const { gymSlug, staffId } = await params;
  const ctx = await requireGymAccess(gymSlug);
  if (!hasPermission(ctx, "staff.view") && staffId !== ctx.staffId) return <AccessDenied what="staff profiles" />;
  const profile = await getStaffProfile(ctx, staffId).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const { staff } = profile;
  const tz = ctx.gym.timezone;
  const writable = ctx.access.writable && !ctx.supportSessionId && staff.status === "ACTIVE";
  const isOwner = hasPermission(ctx, "staff.manage");
  const isManager = hasPermission(ctx, "staff.invite");
  const locations = isManager && writable ? await listCheckInLocations(ctx).catch(() => []) : [];
  const when = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: tz });
  const base = gymBase(gymSlug);

  return (
    <>
      {hasPermission(ctx, "staff.view") && (
        <Link href={`${base}/staff`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden /> Staff
        </Link>
      )}

      <section className="animate-rise-in mb-4 rounded-[22px] border bg-card p-5 shadow-card sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="flex min-w-0 items-start gap-4">
            <MemberAvatar name={staff.name} gymSlug={gymSlug} size="xl" shape="square" />
            <div className="min-w-0">
              <h1 className="type-title">{staff.name}</h1>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="font-medium">{ROLE_LABELS[staff.role]}</span>
                {staff.title && <span className="text-muted-foreground">{staff.title}</span>}
                {staff.status === "REMOVED" && <StatusDot tone="bad">Removed</StatusDot>}
              </p>
              <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
                <span className="break-all">{staff.email}</span>
                {staff.phone && <span>{staff.phone}</span>}
              </p>
              {staff.specialties.length > 0 && (
                <ul aria-label="Specialties" className="mt-3 flex flex-wrap gap-1.5">
                  {staff.specialties.map((sp) => (
                    <li key={sp} className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                      {sp}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          {writable && isOwner && !profile.isSelf && (
            <div className="flex flex-wrap items-end gap-3">
              <RoleControl gymSlug={gymSlug} staffId={staff.id} role={staff.role} roles={assignableRoles(ctx.role)} name={staff.name} />
              <RemoveStaffButton gymSlug={gymSlug} staffId={staff.id} name={staff.name} />
            </div>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <Panel title="Profile">
          {writable && (profile.isSelf || isManager) ? (
            <ProfileForm
              gymSlug={gymSlug}
              staffId={staff.id}
              canEditNotes={isManager}
              defaults={{ staffId: staff.id, title: staff.title ?? "", bio: staff.bio ?? "", specialties: staff.specialties.join(", "), phone: staff.phone ?? "", notes: staff.notes ?? "" }}
            />
          ) : (
            <p className={staff.bio ? "text-sm whitespace-pre-wrap" : "text-sm text-muted-foreground"}>{staff.bio ?? "No bio yet."}</p>
          )}
        </Panel>

        <div className="grid min-w-0 grid-cols-1 content-start gap-4">
          <Panel title="Upcoming classes">
            {profile.upcoming.length === 0 ? (
              <p className="text-sm text-muted-foreground">No upcoming classes.</p>
            ) : (
              <ul className="-my-3 divide-y">
                {profile.upcoming.map((c) => (
                  <li key={c.id}>
                    <Link href={`${base}/classes/${c.id}`} className="group flex items-center gap-3 py-3 text-sm">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: c.classType.color }} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium group-hover:underline">{c.classType.name}</span>
                        <span className="block text-[13px] text-muted-foreground">
                          {when.format(c.startsAt)}, {localTime(c.startsAt, tz)}
                        </span>
                      </span>
                      <span className="shrink-0 text-[13px] text-muted-foreground">{c.room?.name ?? "Online"}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {staff.role === "TRAINER" && (
            <div id="clients" className="scroll-mt-24">
            <Panel title={`Clients (${profile.clients.length})`}>
              <div className="grid gap-4">
                {profile.clients.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No clients assigned yet.</p>
                ) : (
                  <ul className="-my-3 divide-y">
                    {profile.clients.map((m) => (
                      <li key={m.id} className="flex items-center gap-3 py-2.5 text-sm">
                        <MemberAvatar name={`${m.firstName} ${m.lastName}`} gymSlug={gymSlug} size="sm" />
                        <Link href={`${base}/pt/clients/${m.id}`} className="min-w-0 flex-1 truncate font-medium underline-offset-4 hover:underline">
                          {m.firstName} {m.lastName} <span className="font-normal text-muted-foreground tabular-nums">{formatMemberNumber(m.memberNumber)}</span>
                        </Link>
                        {writable && isManager && <UnassignClient gymSlug={gymSlug} staffId={staff.id} memberId={m.id} name={`${m.firstName} ${m.lastName}`} />}
                      </li>
                    ))}
                  </ul>
                )}
                {writable && isManager && <ClientControls gymSlug={gymSlug} staffId={staff.id} />}
              </div>
            </Panel>
            </div>
          )}

          <Panel title="Shifts" description="The next four weeks.">
            <div className="grid gap-4">
              {profile.shifts.length === 0 ? (
                <p className="text-sm text-muted-foreground">No shifts scheduled.</p>
              ) : (
                <ul className="-my-3 divide-y">
                  {profile.shifts.map((s) => (
                    <li key={s.id} className="flex items-center gap-3 py-3 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">
                          {when.format(s.startsAt)}, {localTime(s.startsAt, tz)} to {localTime(s.endsAt, tz)}
                        </span>
                        <span className="block text-[13px] text-muted-foreground">{s.location.name}</span>
                      </span>
                      {writable && isManager && <DeleteShift gymSlug={gymSlug} staffId={staff.id} shiftId={s.id} />}
                    </li>
                  ))}
                </ul>
              )}
              {writable && isManager && locations.length > 0 && <ShiftForm gymSlug={gymSlug} staffId={staff.id} locations={locations} today={todayFor(ctx)} />}
            </div>
          </Panel>
          {staff.lastLoginAt && <p className="px-1 text-xs text-muted-foreground">Last signed in {formatDateTime(staff.lastLoginAt, tz)}.</p>}
        </div>
      </div>
    </>
  );
}
