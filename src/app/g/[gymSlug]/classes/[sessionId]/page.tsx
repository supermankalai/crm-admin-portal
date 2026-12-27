import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import type { CSSProperties } from "react";
import { JoinCallButton, placeLabel } from "@/components/live/live-ui";
import { EmptyState } from "@/components/empty-state";
import { MemberAvatar } from "@/components/members/member-avatar";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { UpgradeNotice } from "@/components/upgrade-notice";
import { canMarkAttendance } from "@/domain/classes";
import { classFill } from "@/domain/classes-view";
import { localDate, localTime } from "@/domain/dates";
import { hasVideoRoom } from "@/domain/live";
import { formatMemberNumber } from "@/domain/member-search";
import type { RowTone } from "@/domain/member-list";
import { featureMessage } from "@/domain/plan-limits";
import { cn } from "@/lib/utils";
import { NotFoundError } from "@/server/errors";
import { hasFeature, planLimitsOf } from "@/server/plan/limits";
import { getSession } from "@/server/services/classes/sessions";
import { listClassSetup } from "@/server/services/classes/setup";
import { liveAttendance, presenceLabel } from "@/server/services/live/attendance";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { BookingRowActions, BookMember, CancelSession, EditSession } from "./session-actions";

export const metadata: Metadata = { title: "Class" };

const STATUS: Record<string, { label: string; tone: RowTone }> = {
  BOOKED: { label: "Booked", tone: "info" },
  ATTENDED: { label: "Attended", tone: "good" },
  NO_SHOW: { label: "No-show", tone: "bad" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
  WAITLISTED: { label: "Waitlist", tone: "warn" },
};

export default async function SessionPage({ params }: { params: Promise<{ gymSlug: string; sessionId: string }> }) {
  const { gymSlug, sessionId } = await params;
  const ctx = await requireGymAccess(gymSlug);
  if (!hasPermission(ctx, "classes.view")) return <AccessDenied what="classes" />;
  const session = await getSession(ctx, sessionId).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const tz = ctx.gym.timezone;
  const writable = ctx.access.writable && !ctx.supportSessionId;
  const isOwnClass = session.trainerId === ctx.staffId;
  const canManage = writable && (hasPermission(ctx, "classes.manage") || (hasPermission(ctx, "classes.manageOwn") && isOwnClass));
  const canBook = writable && (hasPermission(ctx, "classes.book") || hasPermission(ctx, "classes.manage")) && hasFeature(ctx, "classBookings");
  const upcoming = session.status === "SCHEDULED" && session.endsAt > new Date();
  const confirmed = session.bookings.filter((b) => b.status === "BOOKED" || b.status === "ATTENDED" || b.status === "NO_SHOW");
  const waitlist = session.bookings.filter((b) => b.status === "WAITLISTED");
  const cancelled = session.bookings.filter((b) => b.status === "CANCELLED");
  const attendanceOpen = canManage && session.status !== "CANCELLED" && canMarkAttendance(session);
  const setup = canManage && upcoming ? await listClassSetup(ctx) : null;
  const online = hasVideoRoom(session.deliveryMode);
  // Who joined the call, from LiveKit's webhook (online and hybrid classes).
  const presence = online ? (await liveAttendance(ctx, "class", [session.id])).get(session.id) : undefined;
  const cancelledClass = session.status === "CANCELLED";
  const fill = classFill(confirmed.length, session.capacity, cancelledClass);
  const date = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: tz }).format(session.startsAt);

  const row = (b: (typeof session.bookings)[number], i: number) => {
    const name = `${b.member.firstName} ${b.member.lastName}`;
    const joined = presence?.get(b.member.id);
    return (
      <li key={b.id} className="animate-row-in flex flex-wrap items-center gap-3 py-3" style={{ "--i": i } as CSSProperties}>
        {b.status === "WAITLISTED" && <span className="type-fig w-6 text-center text-sm text-muted-foreground">#{b.waitlistPosition}</span>}
        <MemberAvatar name={name} gymSlug={gymSlug} photoFileId={b.member.photoFileId} size="sm" />
        <div className="min-w-0 flex-1">
          <Link href={`${gymBase(gymSlug)}/members/${b.member.id}`} className="block truncate text-sm font-medium hover:underline">
            {name}
          </Link>
          <span className="block text-xs text-muted-foreground">
            {formatMemberNumber(b.member.memberNumber)}
            {joined && <>, {presenceLabel(joined)}</>}
          </span>
        </div>
        <StatusDot tone={STATUS[b.status].tone}>{STATUS[b.status].label}</StatusDot>
        <BookingRowActions gymSlug={gymSlug} sessionId={session.id} bookingId={b.id} name={name} status={b.status} canCancel={upcoming && (canBook || canManage)} canMark={attendanceOpen} />
      </li>
    );
  };

  return (
    <>
      <Link href={`${gymBase(gymSlug)}/classes?week=${localDate(session.startsAt, tz)}`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Timetable
      </Link>
      <section className="animate-panel-in relative mb-6 overflow-hidden rounded-[22px] border bg-card shadow-card">
        <span className="absolute inset-y-0 left-0 w-1.5" style={{ backgroundColor: session.classType.color }} aria-hidden />
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 py-6 pr-5 pl-7 sm:pr-7 sm:pl-9">
          <div className="min-w-0">
            <h1 className={cn("type-title", cancelledClass && "line-through decoration-2")}>{session.classType.name}</h1>
            <p className="mt-2 text-sm">
              {date}, {localTime(session.startsAt, tz)}–{localTime(session.endsAt, tz)}
            </p>
            <p className="text-sm text-muted-foreground">
              {session.room ? `${session.room.location.name}, ${placeLabel(session.deliveryMode, session.room.name)}` : "Online"}, with {session.trainer.user.name}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
              {cancelledClass ? (
                <StatusDot tone="bad">Cancelled</StatusDot>
              ) : (
                <StatusDot tone={fill.tone}>
                  {confirmed.length}/{session.capacity} booked
                </StatusDot>
              )}
              {waitlist.length > 0 && <StatusDot tone="warn">{waitlist.length} on waitlist</StatusDot>}
              {online && <StatusDot tone="info">{session.deliveryMode === "ONLINE" ? "Online class" : "Hybrid class"}</StatusDot>}
            </div>
            {fill.fraction !== null && (
              <div className="mt-3 h-1.5 w-56 max-w-full overflow-hidden rounded-full bg-muted" role="presentation">
                <div className={cn("animate-bar-reveal h-full rounded-full", fill.tone === "warn" ? "bg-warn" : "bg-foreground/55")} style={{ width: `${Math.round(fill.fraction * 100)}%` }} />
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {/* Only the class's trainer joins the call, as its host. */}
            {isOwnClass && online && session.status === "SCHEDULED" && <JoinCallButton gymSlug={gymSlug} kind="class" sessionId={session.id} startsAt={session.startsAt} endsAt={session.endsAt} timeZone={tz} size="default" />}
            {canManage && upcoming && setup && (
              <>
                <EditSession gymSlug={gymSlug} session={session} rooms={setup.rooms} trainers={setup.trainers} canChangeStaffing={hasPermission(ctx, "classes.manage")} />
                <CancelSession gymSlug={gymSlug} sessionId={session.id} booked={confirmed.length} />
              </>
            )}
          </div>
        </div>
      </section>

      {!hasFeature(ctx, "classBookings") && <div className="mb-4"><UpgradeNotice message={featureMessage(planLimitsOf(ctx), "classBookings")} canManageBilling={hasPermission(ctx, "billing.manage")} /></div>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <Panel
          className="lg:col-span-2"
          title={`Booked (${confirmed.length})`}
          description={attendanceOpen && confirmed.length > 0 ? "Mark attendance from 30 minutes before the class until a day after." : undefined}
        >
          {confirmed.length === 0 ? <EmptyState title="No bookings yet" /> : <ul className="-my-3 divide-y">{confirmed.map(row)}</ul>}
        </Panel>
        <div className="grid content-start gap-4">
          {canBook && upcoming && (
            <Panel>
              <BookMember gymSlug={gymSlug} sessionId={session.id} full={confirmed.length >= session.capacity} />
            </Panel>
          )}
          <Panel title={`Waitlist (${waitlist.length})`}>
            {waitlist.length === 0 ? <p className="text-sm text-muted-foreground">Nobody waiting.</p> : <ul className="-my-3 divide-y">{waitlist.map(row)}</ul>}
          </Panel>
          {cancelled.length > 0 && (
            <Panel title={`Cancelled (${cancelled.length})`}>
              <ul className="-my-3 divide-y">{cancelled.map(row)}</ul>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
